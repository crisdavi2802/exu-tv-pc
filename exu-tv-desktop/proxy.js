// Proxy local 127.0.0.1:2719
// La app (heredada de webOS/Tizen) espera en esta dirección un proxy propio:
//   GET  /health                          -> { ok, ffmpeg }
//   GET  /stream-proxy?url=...            -> reenvía el stream con cabeceras
//   POST /fetch  {url,method,headers,...} -> reenvía una petición y devuelve texto
//   GET  /session/fallback                -> reservado (la app lo intenta y sigue)
// Además, cuando Electron lo usa como proxy de sesión (session.setProxy),
// recibe peticiones con URL absoluta (ej. https://cdn.com/stream.m3u8) y las
// reenvía como proxy HTTP genérico, añadiendo CORS y remuxando .ts a MP4.
// CONNECT (tunel TCP) para HTTPS por session.setProxy.
//
// Resuelve tres cosas que en el televisor hace el sistema:
//  1. CORS: los CDN no mandan Access-Control-Allow-Origin.
//  2. Cabeceras de autorización (Content-Auth / Content-License / X-Pulsera...).
//  3. MPEG-TS progresivo (.ts de VOD, que Chromium no decodifica): se remuxa a
//     MP4 fragmentado con ffmpeg al vuelo.
const http = require('http');
const https = require('https');
const net = require('net');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { URL } = require('url');

const PORT = 2719;
const HOST = '127.0.0.1';
const MAX_REDIRECTS = 8;

const DEFAULT_UA =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// --- Log opcional a archivo (EXU_LOG=ruta) ---
const LOGFILE = process.env.EXU_LOG || '';
function log() {
  const line = new Date().toISOString().slice(11, 23) + ' [proxy] ' +
    Array.prototype.map.call(arguments, (v) => (typeof v === 'string' ? v : String(v))).join(' ');
  if (LOGFILE) { try { fs.appendFileSync(LOGFILE, line + '\r\n'); } catch (_) {} }
  console.log(line);
}

// --- ffmpeg (remux de TS). Opcional: sin él, la TV en vivo sigue funcionando ---
function findFfmpeg() {
  if (process.env.EXU_FFMPEG && fs.existsSync(process.env.EXU_FFMPEG)) return process.env.EXU_FFMPEG;
  try {
    const p = require('ffmpeg-static');
    if (p) {
      const unpacked = String(p).replace('app.asar', 'app.asar.unpacked');
      if (fs.existsSync(unpacked)) return unpacked;
      if (fs.existsSync(p)) return p;
    }
  } catch (_) { /* no instalado */ }
  const guesses = [
    path.join(__dirname, 'bin', 'ffmpeg.exe'),
    path.join(__dirname, 'bin', 'ffmpeg'),
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
    'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
  ];
  for (const g of guesses) if (fs.existsSync(g)) return g;
  return 'ffmpeg'; // que lo busque en PATH
}
const FFMPEG = findFfmpeg();
let ffmpegOk = null;

function checkFfmpeg() {
  if (ffmpegOk !== null) return Promise.resolve(ffmpegOk);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; ffmpegOk = v; resolve(v); } };
    let p;
    try {
      p = spawn(FFMPEG, ['-version'], { windowsHide: true });
    } catch (_) { return finish(false); }
    p.on('error', () => finish(false));
    p.on('exit', (code) => finish(code === 0));
    setTimeout(() => { try { p.kill(); } catch (_) {} finish(false); }, 4000);
  });
}

// --- utilidades HTTP ---
function applyCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', '*');
}

function upstreamHeaders(sp, extra) {
  const h = Object.assign({
    'User-Agent': sp.get('ua') || DEFAULT_UA,
    Accept: '*/*',
    'Accept-Encoding': 'identity',
  }, extra || {});
  const map = {
    auth: 'Content-Auth',
    license: 'Content-License',
    referer: 'Referer',
    origin: 'Origin',
    pulsera: 'X-Pulsera',
    aparato: 'X-Aparato',
    cookie: 'Cookie',
    app: 'App',
    appver: 'App-Version',
  };
  for (const key of Object.keys(map)) {
    const v = sp.get(key);
    if (v) h[map[key]] = v;
  }
  return h;
}

// Petición HTTP genérica con seguimiento de redirecciones.
// Devuelve { status, headers, stream, finalUrl }.
function fetchStream(target, headers, redirects = 0) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(target); } catch (e) { return reject(e); }
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: 'GET',
      headers,
      rejectUnauthorized: false,
      timeout: 30000,
    }, (res) => {
      const code = res.statusCode || 0;
      if (code >= 300 && code < 400 && res.headers.location && redirects < MAX_REDIRECTS) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return resolve(fetchStream(next, headers, redirects + 1));
      }
      resolve({ status: code, headers: res.headers, stream: res, finalUrl: url.toString() });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function proxyLink(absUrl, sp) {
  const q = new URLSearchParams();
  q.set('url', absUrl);
  for (const k of ['auth', 'license', 'referer', 'origin', 'ua', 'pulsera', 'aparato', 'app', 'appver']) {
    const v = sp.get(k);
    if (v) q.set(k, v);
  }
  return `http://${HOST}:${PORT}/stream-proxy?${q.toString()}`;
}

// Reescribe un playlist HLS para que todas sus URLs pasen por el proxy.
function rewritePlaylist(body, baseUrl, sp) {
  const abs = (u) => {
    try { return new URL(u, baseUrl).toString(); } catch (_) { return u; }
  };
  const out = body.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/gi, (_m, u) => `URI="${proxyLink(abs(u), sp)}"`);
    }
    return proxyLink(abs(t), sp);
  });
  return out.join('\n');
}

function isPlaylist(contentType, url) {
  const ct = String(contentType || '').toLowerCase();
  return ct.includes('mpegurl') || ct.includes('x-mpegurl') ||
    /\.m3u8?(?=([?#]|$))/i.test(String(url || ''));
}

function isTransportStream(contentType, url) {
  const ct = String(contentType || '').toLowerCase();
  return ct.includes('mp2t') || /\.ts(?=([?#]|$))/i.test(String(url || ''));
}

// Remux MPEG-TS -> fMP4 fragmentado en streaming (Chromium no decodifica TS).
function remuxToMp4(req, res, target, headers, startSec) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  const start = Number(startSec);
  if (Number.isFinite(start) && start > 0) args.push('-ss', String(start));
  const extra = Object.entries(headers)
    .filter(([k]) => !/^(accept|accept-encoding|host|connection|proxy-connection|keep-alive|range)$/i.test(k))
    .map(([k, v]) => `${k}: ${v}`)
    .join('\r\n');
  if (extra) args.push('-headers', extra + '\r\n');
  args.push(
    '-i', target,
    '-map', '0:v:0?', '-map', '0:a:0?',
    '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '192k', // Chromium no reproduce AC3; ffmpeg 6 no arregla ADTS solo
    '-sn', '-dn',
    '-avoid_negative_ts', 'make_zero',
    '-f', 'mp4',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1'
  );

  let proc;
  try {
    proc = spawn(FFMPEG, args, { windowsHide: true });
  } catch (err) {
    res.writeHead(502); res.end('ffmpeg no disponible');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'video/mp4',
    'Cache-Control': 'no-store',
    Connection: 'close',
  });
  proc.stdout.pipe(res);
  let errBuf = '';
  proc.stderr.on('data', (d) => { errBuf = (errBuf + d).slice(-2000); });
  proc.on('error', () => { try { res.end(); } catch (_) {} });
  proc.on('exit', (code) => {
    if (code && errBuf) console.warn('[proxy] ffmpeg:', errBuf.split('\n').slice(-3).join(' '));
    try { res.end(); } catch (_) {}
  });
  const kill = () => { try { proc.kill('SIGKILL'); } catch (_) {} };
  req.on('close', kill);
  res.on('close', kill);
}

// --- /stream-proxy (y proxy HTTP genérico cuando session.setProxy lo usa) ---
async function handleStreamProxy(req, res, sp) {
  // Cuando session.setProxy está activo, req.url puede ser una URL absoluta
  // (ej. https://cdn.com/stream.m3u8). Si no hay parámetro 'url', actuar como
  // proxy HTTP genérico reenviando a ese destino.
  let target = sp.get('url');
  const isAbsUrl = /^https?:\/\//i.test(String(req.url || ''));
  if (!target && isAbsUrl) {
    try { target = new URL(req.url).toString(); } catch (_) { target = null; }
  }
  if (!target) { res.writeHead(400); res.end('falta url'); return; }

  const wantsRemux = sp.get('remux') === '1';
  // Cuando es proxy genérico, las cabeceras vienen de req.headers del cliente.
  const clientHeaders = {};
  for (const k of Object.keys(req.headers || {})) {
    clientHeaders[k] = req.headers[k];
  }
  const headers = upstreamHeaders(sp, req.headers.range ? { Range: req.headers.range } : null);
  // Fusionar cabeceras del cliente (User-Agent, etc.) sin sobrescribir las del
  // proxy. Hay que descartar las hop-by-hop y, sobre todo, Host: en una
  // petición a /stream-proxy el cliente manda Host: 127.0.0.1:2719 y reenviarlo
  // al CDN hacía que respondiera con reset/403. Node pone el Host correcto.
  const SKIP_CLIENT_HEADERS = new Set([
    'host', 'connection', 'proxy-connection', 'keep-alive',
    'transfer-encoding', 'te', 'trailer', 'upgrade',
    'content-length', 'accept-encoding',
  ]);
  for (const k of Object.keys(clientHeaders || {})) {
    const lk = String(k).toLowerCase();
    if (SKIP_CLIENT_HEADERS.has(lk)) continue;
    const exists = Object.keys(headers).some((h) => h.toLowerCase() === lk);
    if (!exists) headers[lk] = clientHeaders[k];
  }

  if (wantsRemux) {
    if (!(await checkFfmpeg())) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ffmpeg no instalado: no se puede convertir este .ts');
      return;
    }
    return remuxToMp4(req, res, target, headers, sp.get('start'));
  }

  let up;
  try {
    up = await fetchStream(target, headers);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('error de red: ' + (err && err.message));
    return;
  }

  const ct = up.headers['content-type'] || '';
  const len = up.headers['content-length'];

  // Playlist HLS: reescribir y devolver como texto.
  if (isPlaylist(ct, up.finalUrl) && up.status >= 200 && up.status < 400) {
    const chunks = [];
    up.stream.on('data', (c) => chunks.push(c));
    up.stream.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const out = rewritePlaylist(body, up.finalUrl, sp);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Content-Length': Buffer.byteLength(out),
        'Cache-Control': 'no-store',
      });
      res.end(out);
    });
    up.stream.on('error', () => { try { res.end(); } catch (_) {} });
    return;
  }

  // TS progresivo sin remux explícito: remuxar igualmente.
  if (isTransportStream(ct, up.finalUrl) && up.status >= 200 && up.status < 400 && !len) {
    up.stream.destroy();
    if (await checkFfmpeg()) return remuxToMp4(req, res, target, headers, sp.get('start'));
  }

  // Resto (MP4, imágenes, subtítulos, segmentos...): copiar tal cual.
  const outHeaders = {
    'Content-Type': ct || 'application/octet-stream',
    'Cache-Control': 'no-store',
  };
  if (len) outHeaders['Content-Length'] = len;
  if (up.headers['accept-ranges']) outHeaders['Accept-Ranges'] = up.headers['accept-ranges'];
  if (up.headers['content-range']) outHeaders['Content-Range'] = up.headers['content-range'];
  res.writeHead(up.status, outHeaders);
  up.stream.pipe(res);
  up.stream.on('error', () => { try { res.end(); } catch (_) {} });
}

// --- /fetch (JSON) ---
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function handleFetch(req, res) {
  let payload = {};
  try { payload = JSON.parse(await readBody(req) || '{}'); } catch (_) {}
  const target = payload.url;
  if (!target) { res.writeHead(400); res.end('falta url'); return; }
  const headers = Object.assign(payload.headers || {}, { 'Accept-Encoding': 'identity' });
  if (!headers['User-Agent']) headers['User-Agent'] = DEFAULT_UA;
  let up;
  try {
    up = await fetchStream(target, headers);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('error de red');
    return;
  }
  const chunks = [];
  up.stream.on('data', (c) => chunks.push(c));
  up.stream.on('end', () => {
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Proxy-Status': String(up.status),
    });
    res.end(Buffer.concat(chunks).toString('utf8'));
  });
  up.stream.on('error', () => { try { res.end(); } catch (_) {} });
}

// --- servidor ---
let server = null;

function startProxy() {
  return new Promise((resolve, reject) => {
    if (server) return resolve(server);
    server = http.createServer(async (req, res) => {
      log('[req]', req.method, req.url.slice(0, 160));
      applyCors(res);
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

      let u;
      try { u = new URL(req.url, `http://${HOST}:${PORT}`); } catch (_) {
        res.writeHead(400); res.end(); return;
      }

      try {
        if (u.pathname === '/health') {
          log('[health] comprobando ffmpeg');
          const ok = await checkFfmpeg();
          log('[health] ffmpeg=', ok);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, ffmpeg: ok, version: '1.0.0' }));
          return;
        }
        if (u.pathname === '/stream-proxy' || u.pathname === '/vod-proxy') {
          return await handleStreamProxy(req, res, u.searchParams);
        }
        if (u.pathname === '/fetch' && req.method === 'POST') {
          return await handleFetch(req, res);
        }
        // Proxy HTTP genérico (session.setProxy): reenvía la URL absoluta.
        // Ojo: aquí u es un URL, no URLSearchParams; pasar los parámetros de
        // la propia URL de destino como si fueran opciones del proxy rompía
        // sp.get() ("sp.get is not a function") y todos los http fallaban.
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          return await handleStreamProxy(req, res, new URLSearchParams());
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('no encontrado');
      } catch (err) {
        log('[error]', err && err.message);
        try { res.writeHead(500); res.end('error proxy'); } catch (_) {}
      }
    });

    // CONNECT: túnel para HTTPS cuando Electron usa este proxy de sesión.
    // Sin esto, session.setProxy hace que TODO el HTTPS del renderer falle
    // con "Proxy CONNECT aborted" (el diagnóstico de la app lo etiqueta
    // como bloqueo DNS / servidor inaccesible, aunque el DNS esté bien).
    server.on('connect', (req, clientSocket, head) => {
      let host = '';
      let port = 443;
      try {
        const m = /^([^:]+):(\d+)$/.exec(String(req.url || ''));
        if (m) { host = m[1]; port = Number(m[2]); }
      } catch (_) { /* petición mal formada */ }
      if (!host) { try { clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch (_) {} return; }

      log('[connect]', host + ':' + port);
      const upstream = net.connect(port, host, () => {
        try { clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n'); } catch (_) {}
        if (head && head.length) upstream.write(head);
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
      });
      upstream.setTimeout(45000, () => upstream.destroy());
      upstream.on('error', (err) => {
        log('[connect error]', host, err && err.code ? err.code : String(err));
        try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch (_) {}
      });
      clientSocket.on('error', () => { try { upstream.destroy(); } catch (_) {} });
      clientSocket.on('close', () => { try { upstream.destroy(); } catch (_) {} });
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        log('[proxy] puerto 2719 ocupado: se usa el que ya está escuchando');
        return resolve(null);
      }
      reject(err);
    });

    server.listen(PORT, HOST, () => {
      log(`[proxy] escuchando en http://${HOST}:${PORT} (ffmpeg: ${FFMPEG})`);
      checkFfmpeg().then((ok) => log('[proxy] ffmpeg disponible:', ok));
      resolve(server);
    });
  });
}

module.exports = { startProxy, PORT };
