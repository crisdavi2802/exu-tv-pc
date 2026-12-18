// Reproduccion en escritorio (Chromium) para el reproductor VOD de la app.
//
// En el televisor, el VOD lo pinta AVPlay (motor nativo). En Electron no existe,
// asi que se reemplazan solo los metodos de window.XuperAVPlay que dependen de
// AVPlay por una implementacion sobre <video> + hls.js + el proxy local
// (que aporta cabeceras Content-Auth/Content-License y remuxa .ts a MP4).
//
// La TV en vivo NO pasa por aqui: sigue usando hls.js por la ruta normal.
(function () {
  'use strict';

  var PROXY = 'http://127.0.0.1:2719';
  var proxyReady = false;
  var hasFfmpeg = false;
  var healthDone = false;

  function health() {
    if (healthDone) return;
    healthDone = true;
    try {
      fetch(PROXY + '/health', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          proxyReady = !!(j && j.ok);
          hasFfmpeg = !!(j && j.ffmpeg);
          console.log('[DesktopPlayback] proxy=' + proxyReady + ' ffmpeg=' + hasFfmpeg);
        })
        .catch(function () {
          proxyReady = false;
          console.warn('[DesktopPlayback] proxy local no disponible');
        });
    } catch (e) { proxyReady = false; }
  }

  var HEADER_MAP = {
    'Content-Auth': 'auth',
    'Content-License': 'license',
    'User-Agent': 'ua',
    'X-Pulsera': 'pulsera',
    'Referer': 'referer',
    'Origin': 'origin',
    'Cookie': 'cookie',
    'App': 'app',
    'App-Version': 'appver'
  };

  function headerParams(headers) {
    var q = new URLSearchParams();
    var h = headers || {};
    Object.keys(HEADER_MAP).forEach(function (key) {
      var v = h[key] || h[key.toLowerCase()];
      if (v) q.set(HEADER_MAP[key], String(v));
    });
    return q;
  }

  function isTs(url) { return /\.ts(?=([?#]|$))/i.test(String(url || '')); }
  function isM3u8(url) { return /\.m3u8(?=([?#]|$))/i.test(String(url || '')); }

  function patch() {
    var AV = window.XuperAVPlay;
    if (!AV || AV.__desktopPatched) return false;
    AV.__desktopPatched = true;
    AV._hasAvPlay = false;

    var st = { hls: null, offset: 0, backupIdx: 0, wired: null };

    function clearHls() {
      if (st.hls) {
        try { st.hls.stopLoad(); st.hls.detachMedia(); st.hls.destroy(); } catch (e) {}
        st.hls = null;
      }
    }

    function buildUrl(url, headers, startSec) {
      if (!proxyReady) return url;
      var q = headerParams(headers);
      q.set('url', url);
      if (isTs(url) && hasFfmpeg) {
        q.set('remux', '1');
        if (startSec > 0) q.set('start', String(Math.floor(startSec)));
      }
      return PROXY + '/stream-proxy?' + q.toString();
    }

    // La app deja sus manejadores en el propio elemento (<video>). No se
    // sustituyen: se llaman, igual que hace AVPlay en el televisor.
    function wire(v) {
      if (!v || st.wired === v) return;
      st.wired = v;

      v.addEventListener('loadedmetadata', function () {
        var d = v.duration;
        // Un .ts remuxado llega como MP4 fragmentado y el navegador sólo
        // conoce lo que lleva descargado: su duración es falsa. Se deja
        // durationSec en 0 para que la app use la que trae el catálogo.
        var remuxed = !!(AV._lastUrl && isTs(AV._lastUrl) && hasFfmpeg);
        if (!remuxed && isFinite(d) && d > 0) {
          AV.durationSec = d + st.offset;
          v._avDuration = AV.durationSec;
        }
        if (typeof v.onloadedmetadata === 'function') v.onloadedmetadata();
      });
      v.addEventListener('canplay', function () {
        AV.isActive = true;
        if (typeof v.oncanplay === 'function') v.oncanplay();
      });
      v.addEventListener('playing', function () {
        AV.isActive = true;
        AV.isPaused = false;
        if (typeof v.onplaying === 'function') v.onplaying();
      });
      v.addEventListener('timeupdate', function () {
        AV.currentTimeSec = st.offset + (v.currentTime || 0);
        v._avCurrentTime = AV.currentTimeSec;
        if (typeof v.ontimeupdate === 'function') v.ontimeupdate();
      });
      v.addEventListener('progress', function () {
        if (v.buffered && v.buffered.length && isFinite(v.duration) && v.duration > 0) {
          var end = v.buffered.end(v.buffered.length - 1);
          v._avBufferPercent = Math.min(100, Math.round((end / v.duration) * 100));
          if (typeof v.onprogress === 'function') v.onprogress({ loaded: v._avBufferPercent, total: 100 });
        }
      });
      v.addEventListener('waiting', function () {
        if (typeof v.onwaiting === 'function') v.onwaiting();
      });
      v.addEventListener('ended', function () {
        AV.isActive = false;
        if (typeof v.onended === 'function') v.onended();
      });
      v.addEventListener('error', function () {
        if (tryBackup(v)) return;
        AV.isActive = false;
        if (typeof v.onerror === 'function') v.onerror();
      });
    }

    function tryBackup(v) {
      var meta = window.__xuperCurrentStreamMeta || {};
      var list = meta.backupUrls || [];
      while (st.backupIdx < list.length) {
        var item = list[st.backupIdx++];
        var url = typeof item === 'string' ? item : item && item.url;
        if (!url) continue;
        var headers = (item && item.headers) || meta.headers;
        console.log('[DesktopPlayback] reintentando CDN de respaldo:', url);
        if (typeof v.onrecovering === 'function') v.onrecovering('Cambiando de servidor...');
        start(v, url, headers, AV.currentTimeSec || 0, true);
        return true;
      }
      return false;
    }

    function start(v, url, headers, startSec, isRetry) {
      clearHls();
      if (!isRetry) st.backupIdx = 0;
      var from = Math.max(0, Number(startSec) || 0);
      // Con un .ts remuxado el salto lo hace ffmpeg (start=), y el vídeo
      // empieza en 0: el desplazamiento se lleva aparte. Con MP4/HLS se salta
      // en el propio elemento, así que el desplazamiento es 0.
      var remux = isTs(url) && hasFfmpeg && proxyReady;
      st.offset = remux ? from : 0;
      AV.videoEl = v;
      AV.isActive = true;
      AV.isPaused = false;
      AV.currentTimeSec = from;
      AV._lastUrl = url;
      AV._lastHeaders = headers || null;

      var src = buildUrl(url, headers, from);

      // Reanudar donde se dejó (el .ts remuxado ya viene desde ese segundo).
      if (!remux && from > 0) {
        var seekOnce = function () {
          v.removeEventListener('loadedmetadata', seekOnce);
          try { v.currentTime = from; } catch (e) {}
        };
        v.addEventListener('loadedmetadata', seekOnce);
      }

      if (isM3u8(url) && window.Hls && window.Hls.isSupported()) {
        var hp = headerParams(headers);
        var hls = new window.Hls({
          enableWorker: false,
          lowLatencyMode: false,
          backBufferLength: 30,
          maxBufferLength: 30,
          xhrSetup: function (xhr) {
            var auth = hp.get('auth');
            var lic = hp.get('license');
            var pul = hp.get('pulsera');
            try { if (auth) xhr.setRequestHeader('Content-Auth', auth); } catch (e) {}
            try { if (lic) xhr.setRequestHeader('Content-License', lic); } catch (e) {}
            try { if (pul) xhr.setRequestHeader('X-Pulsera', pul); } catch (e) {}
          }
        });
        st.hls = hls;
        hls.on(window.Hls.Events.ERROR, function (_e, data) {
          if (data && data.fatal) {
            console.warn('[DesktopPlayback] HLS fatal:', data.type, data.details);
            if (!tryBackup(v) && typeof v.onerror === 'function') v.onerror();
          }
        });
        hls.loadSource(src);
        hls.attachMedia(v);
        hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
          var p = v.play();
          if (p && p.catch) p.catch(function () {});
        });
        return;
      }

      v.src = src;
      var p2 = v.play();
      if (p2 && p2.catch) p2.catch(function () {});
    }

    AV.playStream = function (url, headers, videoEl, startSec) {
      if (!url || !videoEl) return false;
      health();
      wire(videoEl);
      AV.kind = AV._nextKind || 'vod';
      AV._nextKind = null;
      AV.isPreviewActive = false;
      AV.durationSec = 0;
      start(videoEl, url, headers, startSec || 0, false);
      console.log('[DesktopPlayback] playStream ->', AV.kind, url);
      return true;
    };

    AV.playDash = function () { return false; };

    AV.pause = function () {
      if (!AV.isActive) return;
      try { if (AV.videoEl) AV.videoEl.pause(); } catch (e) {}
      AV.isPaused = true;
    };

    AV.play = function () {
      if (!AV.isActive) return;
      try { if (AV.videoEl) AV.videoEl.play(); } catch (e) {}
      AV.isPaused = false;
    };

    AV.seekTo = function (sec, ok, fail) {
      var v = AV.videoEl;
      if (!v) { if (fail) fail(new Error('sin video')); return; }
      var target = Math.max(0, Number(sec) || 0);
      var url = AV._lastUrl;
      if (url && isTs(url) && hasFfmpeg && proxyReady) {
        // TS remuxado: el proxy no permite saltar dentro del flujo; se
        // reinicia la conversion a partir del segundo pedido.
        start(v, url, AV._lastHeaders, target, true);
        if (ok) setTimeout(ok, 250);
        return;
      }
      try {
        v.currentTime = target;
        if (ok) ok();
      } catch (e) {
        if (fail) fail(e);
      }
    };

    AV.stop = function () {
      AV.isActive = false;
      AV.isPaused = true;
      AV.currentTimeSec = 0;
      clearHls();
      var v = AV.videoEl;
      if (v) {
        try { v.pause(); } catch (e) {}
        try { v.removeAttribute('src'); v.load(); } catch (e) {}
      }
      AV.videoEl = null;
      st.wired = null;
      st.offset = 0;
      st.backupIdx = 0;
    };

    AV.stopLive = function () {
      AV.isActive = false;
      AV.isPreviewActive = false;
      clearHls();
      var home = document.getElementById('screen-home');
      if (home) { home.classList.remove('is-avplay-preview'); home.style.backgroundColor = ''; }
    };
    AV.stopPreview = AV.stopLive;

    AV.syncDisplayRect = function () {};
    AV.switchToFullscreen = function () { AV.isPreviewActive = false; };
    AV.switchToPreview = function () { AV.isPreviewActive = false; };
    AV.playPreview = function () { return false; };
    AV.getCurrentStreamQuality = function () { return null; };
    AV.getAudioTracks = function () { return []; };
    AV.selectAudioTrack = function () { return false; };
    AV.getSubtitleTracks = function () { return []; };
    AV.selectSubtitleTrack = function () { return false; };

    console.log('[DesktopPlayback] XuperAVPlay adaptado a <video> (AVPlay desactivado)');
    return true;
  }

  // tizen-bridge.js se carga de forma dinamica desde boot.js: esperar a que exista.
  var tries = 0;
  var timer = setInterval(function () {
    health();
    if (patch() || ++tries > 400) clearInterval(timer);
  }, 50);
})();
