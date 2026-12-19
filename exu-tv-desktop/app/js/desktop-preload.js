// Precarga en escritorio: al abrir la ficha de una pelicula o serie se resuelve
// la URL de reproduccion (token SLB + CDN) y se descargan los primeros KB del
// video por el proxy local. Al pulsar Reproducir, MagisClient.resolve ya tiene
// la respuesta en cache (dura 60 s) y el <video> arranca sin esperas.
//
// Se engancha MagisClient.detail (la ficha lo llama al abrirse) y se replica la
// eleccion del boton principal (dG del bundle) para precalentar exactamente la
// misma clave que usara el reproductor: contentId:seasonId:episodeNumber:perfil.
(function () {
  'use strict';

  if (window.__desktopPreload) return;
  window.__desktopPreload = true;

  var PROXY = 'http://127.0.0.1:2719';
  var PREFETCH_BYTES = 512 * 1024;
  var WARM_TTL = 45 * 1000; // resolve cachea 60 s
  var PROFILE_STORE = 'xuper_local_profile_v1';

  var proxyReady = false;
  var healthDone = false;
  var warmAt = {};
  var lastDetail = null;
  var debounceTimer = null;
  var prefetchCtrl = null;

  function health() {
    if (healthDone) return;
    healthDone = true;
    try {
      fetch(PROXY + '/health', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (j) { proxyReady = !!(j && j.ok); })
        .catch(function () { proxyReady = false; });
    } catch (e) { proxyReady = false; }
  }

  // Mismo orden y nombres que browser-playback.js para que la URL del proxy sea
  // identica a la que usara el reproductor (y el cache HTTP se reutilice).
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

  function profileEntry(id) {
    try {
      var key = typeof window.__xuperProfileKey === 'function'
        ? window.__xuperProfileKey(PROFILE_STORE) : PROFILE_STORE;
      var raw = localStorage.getItem(key);
      if (!raw) return null;
      var profile = JSON.parse(raw);
      var history = profile && Array.isArray(profile.history) ? profile.history : [];
      var privateIds = [];
      try { privateIds = JSON.parse(localStorage.getItem('xuper_private_ids_v1') || '[]') || []; } catch (e) {}
      for (var i = 0; i < history.length; i++) {
        var h = history[i];
        if (!h || String(h.id) !== String(id)) continue;
        if (privateIds.indexOf(String(h.id)) !== -1) return null;
        return h;
      }
    } catch (e) {}
    return null;
  }

  function dL(ep, idx) {
    var n = ep && ep.number != null ? ep.number : ep && ep.seriesNumber;
    return parseInt(String(n == null ? '' : n), 10) || idx + 1;
  }

  function finished(position, duration) {
    return duration > 0 && (position / duration >= 0.95 || duration - position <= 120);
  }

  function episodeNumber(ep) {
    var n = ep && ep.number != null ? ep.number : ep && ep.seriesNumber;
    return n == null ? undefined : n;
  }

  // Misma decision que dG(item, episodes, entry, seasonNumber): que capitulo
  // abrira el boton principal.
  function pickEpisode(item, episodes, entry, seasonNumber) {
    var isSeries = !!(item.isSeries || item.kind === 'serie' ||
      (item.kind !== 'película' && item.kind !== 'pelicula' && episodes.length > 0));
    if (entry && String(entry.id) === String(item.id)) {
      var sameSeason = entry.seasonNumber === undefined || seasonNumber === undefined ||
        parseInt(String(entry.seasonNumber), 10) === parseInt(String(seasonNumber), 10);
      if (episodes.length > 0 && sameSeason) {
        var idx = -1, i;
        if (entry.episodeId) {
          for (i = 0; i < episodes.length; i++) {
            if (String(episodes[i].id) === String(entry.episodeId)) { idx = i; break; }
          }
        }
        if (idx === -1 && entry.episodeNumber !== undefined) {
          for (i = 0; i < episodes.length; i++) {
            if (dL(episodes[i], i) === parseInt(String(entry.episodeNumber), 10)) { idx = i; break; }
          }
        }
        if (idx !== -1) {
          if (!finished(entry.position, entry.duration)) return episodes[idx];
          if (idx + 1 < episodes.length) return episodes[idx + 1];
        }
      }
    }
    return episodes.length ? episodes[0] : null;
  }

  function prefetch(url, headers) {
    if (!proxyReady || !url || isTs(url)) return; // .ts remux: no gastar CPU
    if (prefetchCtrl) { try { prefetchCtrl.abort(); } catch (e) {} }
    prefetchCtrl = typeof window.AbortController === 'function' ? new AbortController() : null;
    var q = headerParams(headers);
    q.set('url', url);
    var full = PROXY + '/stream-proxy?' + q.toString();
    var opts = { headers: { Range: 'bytes=0-' + (PREFETCH_BYTES - 1) } };
    if (prefetchCtrl) opts.signal = prefetchCtrl.signal;
    fetch(full, opts).then(function (res) {
      if (!res || (!res.ok && res.status !== 206) || !res.body || !res.body.getReader) return;
      var reader = res.body.getReader();
      var got = 0;
      var pump = function () {
        reader.read().then(function (r) {
          if (r.done || got >= PREFETCH_BYTES) {
            try { reader.cancel(); } catch (e) {}
            return;
          }
          got += r.value ? r.value.length : 0;
          pump();
        }).catch(function () {});
      };
      pump();
    }).catch(function () {});
  }

  function warm(id, data, force) {
    if (!data || !data.item) return;
    if (document.hidden) return;
    if (window.XuperAVPlay && window.XuperAVPlay.isActive) return;
    // Solo en la ficha: evita precargar durante la reproduccion.
    if (!document.querySelector('.vod-detail-screen')) return;

    var item = data.item;
    var episodes = Array.isArray(data.episodes) ? data.episodes : [];
    var seasons = Array.isArray(data.seasons) ? data.seasons : [];
    var entry = profileEntry(item.id);
    var seasonId = String(id);
    var seasonNumber, i;

    for (i = 0; i < seasons.length; i++) {
      if (seasons[i] && String(seasons[i].id) === seasonId) { seasonNumber = seasons[i].number; break; }
    }
    if (seasonNumber === undefined && entry && entry.seasonNumber !== undefined) seasonNumber = entry.seasonNumber;
    if (seasonNumber === undefined && seasons.length) seasonNumber = seasons[0].number;

    var ep = pickEpisode(item, episodes, entry, seasonNumber);
    var contentId = ep ? String(ep.id) : String(item.id);
    var seriesId = ep ? seasonId : null;
    var epNum = ep ? episodeNumber(ep) : undefined;
    var key = contentId + ':' + (seriesId || '') + ':' + (epNum == null ? '' : epNum) + ':masmobile';

    var now = Date.now();
    if (!force && warmAt[key] && now - warmAt[key] < WARM_TTL) return;
    warmAt[key] = now;

    var started = now;
    try {
      window.MagisClient.resolve(contentId, seriesId, { trackIndex: 0, episodeNumber: epNum }, function (err, res) {
        if (err || !res || !res.url) return;
        console.log('[DesktopPreload] stream listo en ' + (Date.now() - started) + ' ms (' + key + ')');
        prefetch(res.url, res.headers);
      });
    } catch (e) {}
  }

  function patch() {
    var MC = window.MagisClient;
    if (!MC || typeof MC.detail !== 'function' || MC.__desktopPreloadPatched) return false;
    MC.__desktopPreloadPatched = true;
    var orig = MC.detail;
    MC.detail = function (id, cb) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof cb === 'function') {
        args[1] = function (err, data) {
          try {
            if (!err && data && data.item) {
              lastDetail = { id: String(id), data: data };
              clearTimeout(debounceTimer);
              debounceTimer = setTimeout(function () { warm(lastDetail.id, lastDetail.data); }, 350);
            }
          } catch (e) {}
          return cb.apply(this, arguments);
        };
      }
      return orig.apply(this, args);
    };
    return true;
  }

  // Si el usuario se queda en la ficha mas de 60 s, el cache de resolve caduca:
  // al enfocar Reproducir se renueva antes del clic.
  try {
    new MutationObserver(function (muts) {
      if (!lastDetail) return;
      for (var i = 0; i < muts.length; i++) {
        var t = muts[i].target;
        if (t && t.nodeType === 1 && t.classList &&
            t.classList.contains('vod-main-btn') && t.classList.contains('is-focused')) {
          warm(lastDetail.id, lastDetail.data, true);
          return;
        }
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  } catch (e) {}

  // MagisClient se carga dinamicamente desde boot.js: esperar a que exista.
  health();
  var tries = 0;
  var timer = setInterval(function () {
    if (patch() || ++tries > 400) clearInterval(timer);
  }, 50);
})();
