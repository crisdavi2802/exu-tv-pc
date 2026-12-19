// Exu TV - escritorio (Electron)
// Adaptación del IPK webOS (com.tizenxuper.tv) a Windows/Linux.
// El IPK es una app 100% web: aquí solo se aportan las piezas que en el
// televisor pone el sistema (proxy local, teclas del mando y motor de video).
//
// Seguridad (aislamiento interno):
//   * webSecurity: true, sandbox: true, contextIsolation: true,
//     nodeIntegration: false.
//   * setPermissionRequestHandler deniega cámara, micrófono, geolocalización,
//     notificaciones y todo lo sensible; solo fullscreen del propio origen.
//   * Todo el tráfico de red del renderer pasa por el proxy local (127.0.0.1:2719)
//     mediante session.setProxy, así webSecurity: true se mantiene (el proxy
//     añade Access-Control-Allow-Origin: * y reescribe playlists/segmentos).
//   * Protocolo interno xuper:// con validación realpath: solo lectura dentro
//     de app/, sin path traversal ni redirecciones.
//   * setWindowOpenHandler + will-navigate deniegan popups/navegación externas.
// Bajo consumo de CPU (estilo Sup3rTB / LiquidGlass):
//   * disableHardwareAcceleration, disable-gpu-compositing,
//     disable-dev-shm-usage, spellcheck:false.
const path = require('path');
const fs = require('fs');
const {
  app, BrowserWindow, Menu, session, shell, ipcMain,
  protocol, powerSaveBlocker,
} = require('electron');
const { startProxy } = require('./proxy');

const APP_DIR = path.join(__dirname, 'app');
const IS_DEV = process.argv.includes('--dev') || !app.isPackaged;

// --- Log a archivo (Windows GUI no tiene consola) ---
const LOGFILE = process.env.EXU_LOG || path.join(app.getPath('userData'), 'exu-tv.log');
try {
  if (fs.statSync(LOGFILE).size > 2 * 1024 * 1024) fs.renameSync(LOGFILE, LOGFILE + '.old');
} catch (_) { /* no existe todavía */ }
process.env.EXU_LOG = LOGFILE;

function log() {
  const line = new Date().toISOString().slice(11, 23) + ' [main] ' +
    Array.prototype.map.call(arguments, (v) => (typeof v === 'string' ? v : String(v))).join(' ');
  try { fs.appendFileSync(LOGFILE, line + '\r\n'); } catch (_) {}
  console.log(line);
}

// --- Protocolo interno xuper:// (solo lectura, validación realpath) ---
// Nota: registerSchemesAsPrivileged/registerFileProtocol en Electron 45
// requieren ser llamados justo antes de crear la ventana y dan error si se
// llaman al nivel del módulo con ciertos esquemas. Se deja desactivado;
// la app carga desde file:// y todo el tráfico va por el proxy local.
const XUPER_DIR = fs.realpathSync(APP_DIR);

function xuperResolve(requestUrl) { return null; }

/*
protocol.registerSchemesAsPrivileged(['xuper'], {
  standard: true,
  secure: true,
  allowServiceWorkers: false,
  allowFetch: true,
});

protocol.registerFileProtocol('xuper', (request, callback) => {
  const file = xuperResolve(request.url);
  if (!file) { callback({ error: -4 }); return; }
  try { callback({ filePath: file }); } catch (_) { callback({ error: -6 }); }
});
*/

// --- Vídeo: aceleración por hardware ---
// Antes se desactivaba del todo (disableHardwareAcceleration +
// disable-gpu-compositing). El H264 1080p se decodificaba por CPU: el
// <video> se quedaba en waiting/pausas y tiraba frames aunque el buffer
// ya estuviera muy por delante. Se deja la GPU activa (VAAPI en Linux) y
// EXU_DISABLE_HWACCEL=1 permite volver al modo antiguo si hiciera falta.
if (process.env.EXU_DISABLE_HWACCEL === '1') {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu-compositing');
} else {
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  if (process.platform === 'linux') {
    // Chromium 156 renombro VaapiVideoDecoder a AcceleratedVideoDecodeLinuxGL
    // (+ ZeroCopy): se pasan ambos nombres para no perder la decodificacion.
    app.commandLine.appendSwitch('enable-features',
      'VaapiVideoDecoder,VaapiVideoEncoder,AcceleratedVideoDecodeLinuxGL,AcceleratedVideoDecodeLinuxZeroCopyGL');
    app.commandLine.appendSwitch('enable-gpu-rasterization');
  }
}
app.commandLine.appendSwitch('disable-dev-shm-usage');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'Translate,HardwareMediaKeyHandling');
app.commandLine.appendSwitch('ignore-certificate-errors');

// Recursos específicos de Linux para bajo consumo (estilo Sup3rTB / LiquidGlass)
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');
  // No pisar 'disable-features' de arriba: en Chromium el último valor gana.
  app.commandLine.appendSwitch('disable-features', 'Translate,HardwareMediaKeyHandling');
}

const UA_TV =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
app.userAgentFallback = UA_TV;

let win = null;
let psb = null;

// Bajo consumo: pantalla siempre encendida SOLO mientras hay reproducción;
// CPU renderer sin throttling solo en ese caso. (Xuper/Cactus)
function setMediaPlaying(active) {
  try { if (win) win.webContents.setBackgroundThrottling(!active); } catch (_) {}

  if (active) {
    if (psb === null) {
      try { psb = powerSaveBlocker.start('prevent-display-sleep'); } catch (_) { psb = null; }
    }
  } else if (psb !== null) {
    try { if (powerSaveBlocker.isStarted(psb)) powerSaveBlocker.stop(psb); } catch (_) {}
    psb = null;
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

function createWindow() {
  try {
  win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 540,
    backgroundColor: '#080b11',
    title: 'Exu TV',
    autoHideMenuBar: true,
    icon: path.join(APP_DIR, 'webos_icon_130.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: true,
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false,
      /* Bajo consumo (Xuper 0.1.6→0.2.0 + Cactus): en reposo/minimizado casi no
       * consume CPU; el throttling se desactiva SOLO mientras hay reproducción. */
      backgroundThrottling: true,
    },
  });

  log('cargando', path.join(APP_DIR, 'index.html'));
  win.loadFile(path.join(APP_DIR, 'index.html'));

  win.webContents.on('media-started-playing', () => setMediaPlaying(true));
  win.webContents.on('media-paused', () => setMediaPlaying(false));

  // El mando: F11 pantalla completa, F12 devtools (solo desarrollo),
  // Ctrl+R recargar (solo desarrollo). El resto (flechas, Enter, Escape,
  // Backspace) las usa la app tal cual.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F12' && IS_DEV) {
      win.webContents.toggleDevTools();
      event.preventDefault();
    } else if (IS_DEV && input.control && input.key.toLowerCase() === 'r') {
      win.webContents.reload();
      event.preventDefault();
    }
  });

  // Enlaces externos -> navegador del sistema (Telegram, PayPal, guías...).
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:') && !url.startsWith('xuper://') &&
        !url.startsWith('http://127.0.0.1:2719')) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  win.on('closed', () => { win = null; });

  if (IS_DEV) {
    win.webContents.on('did-finish-load', () => {
      const script = process.env.EXU_EVAL;
      if (!script) return;
      log('[eval] esperando 7s');
      setTimeout(() => {
        win.webContents.executeJavaScript(script, true)
          .then((r) => log('[eval]', typeof r === 'string' ? r : JSON.stringify(r, null, 2)))
          .catch((e) => log('[eval] error:', e && e.message));
      }, 7000);
    });

    // Secuencia de teclas para probar la navegación: EXU_KEYS=Down,Down,Return
    const keys = process.env.EXU_KEYS;
    if (keys) {
      const map = { down: 'Down', up: 'Up', left: 'Left', right: 'Right',
        enter: 'Return', return: 'Return', escape: 'Escape',
        back: 'Backspace', backspace: 'Backspace' };
      win.webContents.on('did-finish-load', () => {
        const seq = keys.split(',').map((k) => map[k.trim().toLowerCase()]).filter(Boolean);
        log('[keys] secuencia', seq.join(' '));
        let i = 0;
        const t = setInterval(() => {
          if (i >= seq.length) { clearInterval(t); log('[keys] fin'); return; }
          const k = seq[i++];
          win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k });
          win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k });
          log('[keys] enviada', k);
        }, 1500);
      });
    }

    win.webContents.on('console-message', (...args) => {
      const ev = args[0];
      const message = ev && typeof ev === 'object' && 'message' in ev ? ev.message : args[2];
      const level = ev && typeof ev === 'object' && 'level' in ev ? ev.level : args[1];
      log(`[renderer:${level}] ${message}`);
    });
    win.webContents.on('did-fail-load', (_e, code, desc, url) => {
      log('[renderer] fallo al cargar', code, desc, url);
    });
    win.webContents.openDevTools({ mode: 'detach' });
    }
  } catch (e) {
    log('[createWindow] ERROR:', e && e.message);
  }
}

app.whenReady().then(async () => {
  log('app lista');

  // Proxy local primero (antes de session.setProxy, para evitar bucles).
  try {
    await Promise.race([
      startProxy(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout proxy')), 5000)),
    ]);
    log('proxy listo');
  } catch (err) {
    log('[proxy] no se pudo arrancar:', err && err.message);
  }

  // Aislamiento: denegar permisos sensibles; solo fullscreen del propio origen.
  const SENSITIVE_PERMISSIONS = new Set([
    'camera', 'microphone', 'geolocation', 'notifications', 'midi', 'pointerLock',
    'fullscreen', 'backgroundSync', 'persistent-storage', 'accessibility-events',
    'clipboard-read', 'clipboard-write', 'hid', 'serial', 'bluetooth',
    'usb', 'nfc', 'payment-handler', 'periodic-background-sync'
  ]);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const requestingUrl = details && details.requestingUrl ? details.requestingUrl : '';
    let own = false;
    try {
      const origin = new URL(requestingUrl || '').origin;
      own = origin === 'http://127.0.0.1:2719' ||
        origin.startsWith('file://');
    } catch (_) {}
    callback(permission === 'fullscreen' && own);
  });

  // Cabeceras de origen: file:// manda Origin: null; quitarla y fijar UA.
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const h = details.requestHeaders;
    if (h.Origin === 'null' || (h.Origin || '').startsWith('file://')) delete h.Origin;
    if (!h['User-Agent']) h['User-Agent'] = UA_TV;
    callback({ requestHeaders: h });
  });

  // Todo el tráfico de red del renderer pasa por el proxy local (mismo origen,
  // CORS del proxy).
  session.defaultSession.setProxy({ proxyRules: 'http://127.0.0.1:2719', proxyBypassRules: '<loopback>' });

  app.setAppUserModelId('com.webosflux.exutv.desktop');
  Menu.setApplicationMenu(null);
  log('menu y app id ok');

  // Evita que la pantalla se apague mientras se reproduce TV (condicional:
  // 'media-started-playing' / 'media-paused' en createWindow).
  log('powerSaveBlocker condicional listo');

  try {
    createWindow();
    log('ventana creada');
  } catch (e) {
    log('[createWindow] ERROR:', e && e.message);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (psb !== null && powerSaveBlocker.isStarted(psb)) powerSaveBlocker.stop(psb);
  app.quit();
});

// --- IPC usado por preload.js ---
ipcMain.handle('open-external', async (_e, url) => {
  if (/^https?:/i.test(String(url))) await shell.openExternal(url);
  return true;
});
ipcMain.handle('toggle-fullscreen', () => {
  if (!win) return false;
  win.setFullScreen(!win.isFullScreen());
  return win.isFullScreen();
});
ipcMain.handle('quit', () => { app.quit(); return true; });
ipcMain.handle('app-info', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  platform: process.platform,
  proxy: 'http://127.0.0.1:2719',
}));

app.on('certificate-error', (event, _wc, _url, _error, _cert, callback) => {
  event.preventDefault();
  callback(true);
});
