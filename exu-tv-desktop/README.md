# Exu TV para escritorio (Windows / Linux)

Adaptación a PC de la aplicación webOS **Exu TV** (`WebOSExuTV.ipk`, paquete
`com.tizenxuper.tv`, versión 1.24.4) usando **Electron**.

El IPK no tiene código nativo: es un `data.tar.gz` con HTML, JS y CSS. Todo el
trabajo de este proyecto es aportar las piezas que en el televisor pone el
sistema operativo:

| En el televisor (webOS/Tizen)        | En el escritorio (Electron)                              |
| ------------------------------------ | -------------------------------------------------------- |
| Motor de vídeo `AVPlay` (nativo)     | `<video>` + `hls.js` + ffmpeg (`app/js/browser-playback.js`) |
| Servicio proxy local en `:2719`      | `proxy.js` (CONNECT, cabeceras, CORS, remux TS→MP4)      |
| Mando a distancia                    | Teclado (flechas, Enter, Escape/Backspace)               |
| User-Agent de TV                     | UA `Web0S` para que la app elija la interfaz de salón    |

## Requisitos

- Node.js 18 o superior (probado con Node 26).
- Windows 10/11 (probado) o Linux x64.

## Seguridad y aislamiento interno

La app ejecuta la interfaz web en un entorno isolado, al estilo de
Sup3rTB / LiquidGlass IPTV:

| Medida | Efecto |
| ------ | ------ |
| `sandbox: true` | Renderer sin acceso al sistema de archivos ni a Node |
| `contextIsolation: true` | El mundo web y el preload están separados |
| `nodeIntegration: false` | No hay `require` ni APIs de Node en el renderer |
| `webSecurity: true` | CORS y políticas de origen respetadas (todo el tráfico va por el proxy local) |
| `setPermissionRequestHandler` | Deniega cámara, micrófono, geolocalización, notificaciones, bluetooth, usb, serial, hid, nfc, paginapresentación, etc. Solo se permite `fullscreen` del propio origen |
| `session.setProxy` | Todo el tráfico HTTP/HTTPS del renderer pasa por `127.0.0.1:2719` (CORS del proxy) |
| `setWindowOpenHandler` / `will-navigate` | Popups y navegación externa denegadas (salvo abrir en navegador del sistema) |
| `ignore-certificate-errors` | Solo para CDN con certificados caducados/autofirmados (IPTV) |

Todo lo que ocurre se registra en `%APPDATA%\Exu TV\exu-tv.log` (ruta
cambiable con `EXU_LOG`).

## Bajo consumo de CPU

Seguiendo el patrón de Sup3rTB / LiquidGlass:

- `app.disableHardwareAcceleration()`
- `disable-gpu-compositing`
- `disable-dev-shm-usage`
- `spellcheck: false`
- `autoplay-policy: no-user-gesture-required`
- `backgroundThrottling: true`; `setBackgroundThrottling(false)` **solo mientras
  hay reproducción**, `setBackgroundThrottling(true)` al pausar (Xuper/Cactus)
- `powerSaveBlocker('prevent-display-sleep')` **solo mientras hay reproducción**;
  se libera al pausar o cerrar
- `disable-features=Translate,HardwareMediaKeyHandling`
- **Linux adicional**: `no-sandbox`, `disable-dev-shm-usage` (el
  `disable-features` global no se pisa)

## Ejecutar

```bash
npm install
npm start          # abre la app
npm run start:dev  # abre la app + DevTools y la consola en la terminal
```

> Nota: si tu npm bloquea los scripts de instalación (aviso
> `install-scripts`), hay que ejecutar una vez:
> `node node_modules/electron/install.js`
> para descargar el binario de Electron. `ffmpeg-static` trae su
> `ffmpeg.exe` en `node_modules/ffmpeg-static/`.

## Generar el ejecutable

### Windows (instalador NSIS + portable)

```bash
npm run build           # instalador NSIS + portable .exe
npm run build:win       # sólo instalador NSIS
npm run build:portable  # sólo .exe portable
```

Artefactos en `dist/`:
- `Exu TV Setup 1.24.4.exe` — instalador NSIS (141 MB)
- `Exu TV 1.24.4.exe` — portable (129 MB)

### Linux (AppImage + deb + rpm + pacman)

Requiere ejecutarse en Linux (WSL2, Docker o PC nativo):

```bash
npm run build:linux     # AppImage + deb + rpm + pacman
```

Artefactos en `dist/`:
- `Exu TV-1.24.4.AppImage` — AppImage portable (153 MB)
- `exu-tv-desktop_1.24.4_amd64.deb` — paquete Debian/Ubuntu (123 MB)
- `exu-tv-desktop-1.24.4.x86_64.rpm` — paquete RPM (153 MB)
- `exu-tv-desktop-1.24.4.pacman` — paquete Pacman/Arch (114 MB)

**pacman** (`.pacman`, no `.pkg.tar.zst`) requiere `bsdtar`, `xz` y `file`.
**rpm** (`.rpm`) requiere `rpmbuild`. No hacen falta privilegios de root para
*compilar*; sí para *instalar* los paquetes con el gestor de paquetes.

### Flathub

El manifiesto está en `flathub/manifest.yml`. Requiere `flatpak-builder`
en Linux para compilar y publicar en Flathub.

Los artefactos quedan en `dist/`. El `ffmpeg` va fuera del `asar`
(`asarUnpack`), porque un ejecutable no se puede lanzar desde dentro del
archivo empaquetado.

## Controles

| Tecla            | Acción                       |
| ---------------- | ---------------------------- |
| Flechas          | Navegar                      |
| Enter            | Seleccionar                  |
| Escape / Backspace | Volver                     |
| F11              | Pantalla completa            |
| F12              | DevTools (sólo en desarrollo)|
| Ctrl+R           | Recargar (sólo en desarrollo)|

## Primer arranque: iniciar sesión

La app pide vincular la TV con una cuenta de Telegram, igual que en el
televisor: muestra un QR y un código (por ejemplo `XXXX-XXXX`) que también se
puede enviar a `@TizenXuperSupportBot`. La sesión queda guardada en
`%APPDATA%\Exu TV`, así que sólo se hace una vez.

En esa pantalla aparece el aviso *"Estás abriendo la app desde el navegador del
televisor. Para que la vinculación se guarde, instálala como aplicación"*: es
texto informativo que la app muestra cuando no ve el runtime de webOS. La
sesión se guarda igualmente; no impide nada.

## Cómo funciona la reproducción

**TV en vivo**: la propia app ya usa `hls.js` cuando detecta que no hay
`AVPlay` (modo webOS). No se toca nada: se carga el `.m3u8` original, con las
cabeceras de autenticación que añade `__xuperCreateHls`.

**VOD / películas**: la app pide `XuperAVPlay.playStream(...)`, que en el
televisor pinta con AVPlay y en un navegador devuelve `false` ("No se pudo
iniciar el reproductor de la TV"). `app/js/browser-playback.js` sustituye sólo
esos métodos por una implementación sobre `<video>`:

- respeta los manejadores que la app pone en el propio elemento
  (`onplaying`, `ontimeupdate`, `onerror`…), así que la barra de progreso, el
  "reanudar" y el cambio de pista siguen funcionando;
- pasa las URLs por el proxy local para poder enviar `Content-Auth`,
  `Content-License`, `X-Pulsera`, `Referer`…, que un `<video>` no puede poner;
- si el contenido es MPEG-TS progresivo (`/vod/xxx_media.ts`, que Chromium no
  decodifica) lo remuxa a MP4 fragmentado con ffmpeg al vuelo: el vídeo se
  copia sin recodificar y el audio se pasa a AAC (Chromium no reproduce AC3 y
  ffmpeg 6 ya no arregla el ADTS por su cuenta);
- al buscar dentro de un `.ts` reinicia el remux en el segundo pedido, y si un
  CDN falla prueba las `backupUrls` que devuelve el resolutor.

El proxy local también atiende las peticiones HTTP genéricas que Electron le
manda con `session.setProxy`. Correcciones importantes para que el VOD no dé
*«No se pudo reproducir este contenido.»*: no confundir el objeto `URL` de la
petición con `URLSearchParams` (`sp.get is not a function`) y no reenviar al CDN
el `Host: 127.0.0.1:2719` ni cabeceras hop-by-hop del cliente.

El proxy escucha en `http://127.0.0.1:2719` y expone:

| Ruta                             | Uso                                          |
| -------------------------------- | -------------------------------------------- |
| `GET /health`                    | `{ ok, ffmpeg, version }`                    |
| `GET /stream-proxy?url=…`        | Reenvía el stream con cabeceras (y reescribe playlists HLS) |
| `POST /fetch`                    | Reenvía una petición y devuelve el cuerpo    |
| `GET /session/fallback`          | Reservado (la app lo intenta y continúa)     |

## Limitaciones conocidas

- **No hay DRM Widevine**: si algún catálogo sirve contenido cifrado, no se
  reproducirá.
- **VOD en MPEG-TS** depende de ffmpeg. Si falta, la TV en vivo sigue
  funcionando pero esos VOD darán error. Se puede indicar otro binario con la
  variable `EXU_FFMPEG`.
- **Vídeo en HEVC/H.265**: el remux copia el vídeo tal cual; si el equipo no
  lo decodifica por hardware, ese título no se verá.
- El **autoactualizador** de la app (`boot.js`) está pensado para webOS; aquí
  siempre arranca la versión incluida en el paquete.
- `webSecurity: true` y `sandbox: true`: todo el tráfico va por el proxy
  local `:2719` que añade CORS. Se aceptan certificados inválidos solo para
  CDN de IPTV con certificados caducados/autofirmados. La página no tiene
  acceso a Node, así que el riesgo queda limitado a la propia app.
- No se incluye contenido ni cuentas: la app pide el código de activación del
  proveedor, igual que en el televisor.

## Si algo falla

Todo lo que pasa en la app (peticiones al proxy, errores, consola) se escribe
en `%APPDATA%\Exu TV\exu-tv.log`. La ruta se puede cambiar con la variable de
entorno `EXU_LOG`.

| Síntoma | Causa probable |
| ------- | -------------- |
| "No se pudo iniciar el reproductor de la TV" en una película | el proxy no arrancó (puerto 2719 ocupado o antivirus) — mirar el log |
| El VOD se queda cargando | ffmpeg no disponible (`/health` dirá `"ffmpeg": false`) |
| La TV en vivo no conecta | el canal no responde o la cuenta no tiene ese canal |
| Aparece la pantalla de Telegram en cada arranque | no se completó la vinculación |

Para comprobar el proxy: abrir <http://127.0.0.1:2719/health> en un navegador
mientras la app está abierta.

## Estructura

```
main.js                 proceso principal de Electron (ventana, UA, teclas, IPC)
preload.js              expone window.ExuDesktop al mundo web
proxy.js                proxy local :2719 + remux con ffmpeg
app/                    la aplicación original, sin cambios salvo index.html
  index.html            se quitó el <script> de $WEBAPIS y se añadió browser-playback.js
  js/browser-playback.js  adaptación del reproductor VOD
  js/tizen-bridge.js    puente webOS/Tizen original (sin modificar)
  js/hls.min.js         reproductor HLS
  assets/               bundle de React compilado
```

## Aviso

Este proyecto no distribuye ni aloja contenido audiovisual. Es una adaptación
técnica de un cliente que el usuario ya posee; el uso del servicio y de las
listas es responsabilidad de quien lo ejecuta.
