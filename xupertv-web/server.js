#!/usr/bin/env node
/**
 * XuperTV Web - servidor para acceso por navegador (LAN/VPS/IP pública).
 * Base: servicio XuperTV webOS/Desktop 2.6.1 + UI web.
 * Idea de despliegue "mejor de Sup3rTB--Linux": un solo comando, puerto configurable,
 * escucha en 0.0.0.0 y sirve UI + API por HTTP.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const ROOT = __dirname;
const UI_DIR = path.join(ROOT, 'ui');
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 8080);
const SERVICE_PORT = Number(process.env.XUPER_SERVICE_PORT || 8915);
const RELAY_PORT = Number(process.env.XUPER_RELAY_PORT || 8795);
const DATA_DIR = process.env.XUPER_DATA_DIR || path.join(ROOT, 'data-runtime');
const SERVICE_TOKEN = process.env.XUPER_API_TOKEN || process.env.XUPER_SERVICE_TOKEN || crypto.randomBytes(24).toString('hex');

process.env.XUPER_SERVICE_PORT = String(SERVICE_PORT);
process.env.XUPER_RELAY_PORT = String(RELAY_PORT);
process.env.XUPER_DATA_DIR = DATA_DIR;
process.env.XUPER_USERDATA_DIR = DATA_DIR;
// El servicio XuperTV (index.js) valida este nombre:
process.env.XUPER_API_TOKEN = SERVICE_TOKEN;
process.env.XUPER_SERVICE_TOKEN = SERVICE_TOKEN;

// ffmpeg opcional (relay/transcode). Busca uno local, luego rutas típicas por sistema.
if (!process.env.XUPER_FFMPEG_PATH) {
  const candidates = [
    path.join(ROOT, 'ffmpeg'),
    path.join(ROOT, 'ffmpeg.exe'),
    path.join(ROOT, 'bin', 'ffmpeg'),
    path.join(ROOT, 'bin', 'ffmpeg.exe'),
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/opt/homebrew/bin/ffmpeg',
    'C:\\\\Users\\\\Cristian\\\\Downloads\\\\XuperTV-PC-v2.6.0-win64\\\\data\\\\resources\\\\app\\\\node_modules\\\\ffmpeg-static\\\\ffmpeg.exe',
  ];
  for (const c of candidates) {
    try { if (fs.existsSync(c)) { process.env.XUPER_FFMPEG_PATH = c; break; } } catch {}
  }
}
// En Linux/macOS, si no se encontró un binario, deja que ffmpeg se resuelva por PATH.
if (!process.env.XUPER_FFMPEG_PATH && process.platform !== 'win32') {
  process.env.XUPER_FFMPEG_PATH = 'ffmpeg';
}
// En navegador web forzamos H264/AAC para máxima compatibilidad (HEVC suele no reproducir).
if (!process.env.XUPER_WEB_FORCE_H264) process.env.XUPER_WEB_FORCE_H264 = '1';

fs.mkdirSync(DATA_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.txt': 'text/plain; charset=utf-8',
};

function log(msg) { console.log(`[xupertv-web] ${msg}`); }

function send(res, status, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(status, { 'Content-Length': buf.length, ...headers });
  res.end(buf);
}

function safeJoin(base, reqPath) {
  const clean = decodeURIComponent(reqPath.split('?')[0]).replace(/\\/g, '/');
  const rel = clean.replace(/^\/+/, '');
  const full = path.normalize(path.join(base, rel));
  if (!full.startsWith(path.normalize(base))) return null;
  return full;
}

function publicOrigin(req) {
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${PORT}`;
  return `${proto}://${host}`;
}

function injectBootstrap(html, req) {
  const origin = publicOrigin(req);
  const serviceUrl = `${origin}/_svc/${SERVICE_TOKEN}`;
  const inject = `<script>
window.xuperDesktopInfo = Object.assign({}, window.xuperDesktopInfo || {}, {
  platform: 'web',
  serviceUrl: ${JSON.stringify(serviceUrl)},
  appVersion: '2.6.1-web'
});
window.XUPERTV_WEB = { serviceUrl: ${JSON.stringify(serviceUrl)} };
</script>`;
  if (html.includes('</head>')) return html.replace('</head>', inject + '\n</head>');
  return inject + html;
}

function proxyHttp(req, res, targetPort, targetPath, rewriteOrigin) {
  const opts = {
    hostname: '127.0.0.1',
    port: targetPort,
    path: targetPath,
    method: req.method,
    headers: { ...req.headers, host: `127.0.0.1:${targetPort}` },
  };
  // avoid compressed upstream confusion when rewriting
  delete opts.headers['accept-encoding'];

  const up = http.request(opts, (upRes) => {
    const headers = { ...upRes.headers };
    delete headers['transfer-encoding'];
    headers['access-control-allow-origin'] = '*';
    headers['access-control-allow-methods'] = 'GET,POST,OPTIONS';
    headers['access-control-allow-headers'] = 'Content-Type, Range, Accept, Origin';

    const ct = String(headers['content-type'] || '');
    const shouldRewrite = rewriteOrigin && (ct.includes('json') || ct.includes('text') || ct.includes('javascript') || ct.includes('mpegurl'));

    if (!shouldRewrite) {
      res.writeHead(upRes.statusCode || 502, headers);
      upRes.pipe(res);
      return;
    }

    const chunks = [];
    upRes.on('data', (c) => chunks.push(c));
    upRes.on('end', () => {
      let body = Buffer.concat(chunks).toString('utf8');
      const origin = rewriteOrigin;
      const host = (() => { try { return new URL(origin).hostname.toLowerCase(); } catch { return ''; } })();
      const isLocalClient = host === '127.0.0.1' || host === 'localhost' || host === '::1';
      // service URLs (keep token path)
      body = body.split(`http://127.0.0.1:${SERVICE_PORT}/${SERVICE_TOKEN}`).join(`${origin}/_svc/${SERVICE_TOKEN}`);
      body = body.split(`http://127.0.0.1:${SERVICE_PORT}`).join(`${origin}/_svc/${SERVICE_TOKEN}`);
      // relay URLs: keep 127.0.0.1:8795 for local browser (original desktop-controls.js expects it); rewrite for remote/LAN
      if (!isLocalClient) {
        body = body.split(`http://127.0.0.1:${RELAY_PORT}`).join(`${origin}/_relay`);
        body = body.replace(/http:\/\/127\.0\.0\.1:8795/g, `${origin}/_relay`);
      }
      body = body.replace(/http:\/\/127\.0\.0\.1:8915/g, `${origin}/_svc/${SERVICE_TOKEN}`);
      headers['content-length'] = Buffer.byteLength(body);
      delete headers['content-encoding'];
      res.writeHead(upRes.statusCode || 200, headers);
      res.end(body);
    });
  });

  up.on('error', (err) => {
    if (!res.headersSent) send(res, 502, JSON.stringify({ ok: false, error: 'upstream_error', detail: err.message }), { 'Content-Type': 'application/json; charset=utf-8' });
  });

  req.pipe(up);
}

function serveStatic(req, res) {
  const u = new URL(req.url, 'http://local');
  let pathname = u.pathname;
  if (pathname === '/') pathname = '/index.html';
  let file = safeJoin(UI_DIR, pathname);
  if (!file) return send(res, 403, 'Forbidden');

  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) file = path.join(file, 'index.html');
    fs.readFile(file, (err2, buf) => {
      if (err2) {
        // SPA-ish fallback to index.html
        fs.readFile(path.join(UI_DIR, 'index.html'), (err3, idx) => {
          if (err3) return send(res, 404, 'Not found');
          const html = injectBootstrap(idx.toString('utf8'), req);
          send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        });
        return;
      }
      const ext = path.extname(file).toLowerCase();
      const type = MIME[ext] || 'application/octet-stream';
      if (ext === '.html') {
        const html = injectBootstrap(buf.toString('utf8'), req);
        return send(res, 200, html, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      }
      send(res, 200, buf, { 'Content-Type': type, 'Cache-Control': (ext === '.html' || ext === '.js' || ext === '.css') ? 'no-store' : 'public, max-age=300' });
    });
  });
}

async function waitForService(timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const ok = await new Promise((resolve) => {
      const r = http.get(`http://127.0.0.1:${SERVICE_PORT}/${SERVICE_TOKEN}/ping?q=%7B%7D`, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      });
      r.on('error', () => resolve(false));
      r.setTimeout(1500, () => { try { r.destroy(); } catch {} resolve(false); });
    });
    if (ok) return true;
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

async function main() {
  log(`iniciando servicio XuperTV (base 2.6.1) en 127.0.0.1:${SERVICE_PORT} ...`);
  // El servicio arranca al hacer require (según build original)
  require('./service/index.js');

  const ready = await waitForService(20000);
  if (!ready) {
    log('ADVERTENCIA: el servicio interno no respondió /ping a tiempo; el servidor web igual iniciará (puede tardar).');
  } else {
    log('servicio interno listo.');
  }

  const server = http.createServer((req, res) => {
    try {
      const origin = publicOrigin(req);
      const u = new URL(req.url, 'http://local');
      const pathname = u.pathname;

      // CORS básico para acceso browser/remoto
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Accept, Origin');
      if (req.method === 'OPTIONS') return send(res, 204, '');

      // Proxy al servicio interno: /_svc/<token>/... -> /<SERVICE_TOKEN>/...
      // Acepta cualquier token hex del cliente y lo reescribe al token real del servicio,
      // así un refresh viejo del navegador no rompe la sesión tras reiniciar el server.
      if (pathname === '/_svc' || pathname.startsWith('/_svc/')) {
        const m = pathname.match(/^\/_svc\/([a-f0-9]{16,})(\/.*)?$/i);
        if (!m) return send(res, 403, 'Forbidden');
        const restPath = m[2] || '/ping';
        const fixedTarget = `/${SERVICE_TOKEN}${restPath}` + (u.search || '');
        console.log('[xupertv-web] svc', req.method, fixedTarget);
        return proxyHttp(req, res, SERVICE_PORT, fixedTarget, origin);
      }

      // Proxy relay de media: /_relay/...
      if (pathname.startsWith('/_relay/')) {
        const targetPath = pathname.slice('/_relay'.length) + (u.search || '');
        console.log('[xupertv-web] relay ' + req.method + ' ' + targetPath);
        return proxyHttp(req, res, RELAY_PORT, targetPath, origin);
      }

      // health
      if (pathname === '/health') {
        return send(res, 200, JSON.stringify({ ok: true, servicePort: SERVICE_PORT, relayPort: RELAY_PORT, tokenized: true }), { 'Content-Type': 'application/json; charset=utf-8' });
      }

      // Diagnóstico del reproductor en el navegador (se escribe en diag.log)
      if (pathname === '/_diag') {
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (c) => { body += c; if (body.length > 20000) body = body.slice(0, 20000); });
          req.on('end', () => {
            const line = `${new Date().toISOString()} ${req.socket.remoteAddress || ''} ${body}`.replace(/[\r\n]+/g, ' ');
            try { console.log('[diag] ' + line); } catch {}
            try { fs.appendFileSync(path.join(DATA_DIR, 'diag.log'), line + '\n'); } catch {}
            send(res, 200, '{"ok":true}', { 'Content-Type': 'application/json; charset=utf-8' });
          });
          return;
        }
        let out = '';
        try { out = fs.readFileSync(path.join(DATA_DIR, 'diag.log'), 'utf8'); } catch {}
        return send(res, 200, out, { 'Content-Type': 'text/plain; charset=utf-8' });
      }

      return serveStatic(req, res);
    } catch (err) {
      return send(res, 500, JSON.stringify({ ok: false, error: err.message }), { 'Content-Type': 'application/json; charset=utf-8' });
    }
  });

  server.listen(PORT, HOST, () => {
    log(`UI web disponible en http://${HOST === '0.0.0.0' ? '<IP-DEL-SERVIDOR>' : HOST}:${PORT}`);
    log(`Local: http://127.0.0.1:${PORT}`);
    log(`Servicio interno: 127.0.0.1:${SERVICE_PORT} (tokenizado)`);
    log(`Relay interno: 127.0.0.1:${RELAY_PORT}`);
    log('Para exponer en VPS: abre el puerto PORT en firewall/security group.');
  });
}

main().catch((e) => {
  console.error('[xupertv-web] error fatal:', e);
  process.exit(1);
});
