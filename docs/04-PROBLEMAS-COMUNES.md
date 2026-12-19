# 04 — Problemas comunes y soluciones

## No hay video / "no suena" (audio)

Síntomas: el video se muestra o carga, pero sin audio; o el video no se reproduce.

Causas habituales:

1. **El browser no puede decodificar el codec del stream** (HEVC/AC3). En navegadores
   solo sirven H264 + AAC. El servidor fuerza `XUPER_WEB_FORCE_H264=1`, o sea
   transcode del relay a H264/AAC. Verifica en el log del servidor:

   ```
   [relay] ffmpeg plan 1/4 (proxy copia bsf)
   ```
   (si aparece `h264`/`aac` en el comando, el transcode está activo).

2. **El `<video>` quedó en mute** porque `waiting`/`stalled` lo silenció. Ahora
   `ui/js/desktop-controls.js` solo silencia en un seek real y fuerza
   `muted:false, volume=1` al iniciar VOD/IPTV. Comprueba en la telemetría:

   ```
   {"k":"tick",...,"muted":false,"vol":1,...}
   ```

3. **Falta ffmpeg en Linux** (`spawn ffmpeg ENOENT`). Arregla:

   ```bash
   sudo apt install ffmpeg        # Debian/Ubuntu
   # o indica la ruta:
   # HOST=0.0.0.0 PORT=8080 XUPER_FFMPEG_PATH=/usr/bin/ffmpeg node server.js
   ```

4. **El stream es un fMP4 fragmentado (sin byte-range)**: el navegador puede quedarse
   "waiting" aunque el audio esté en el contenedor. Si persiste, abre la telemetría
   y mira `ev:waiting` / `ev:stalled`. El relay emite `aac (LC)` stereo; el audio
   ya quedó verificado en Chrome real.

## El seek no funciona ("no deja adelantar", "arrastra pero suelta y se devuelve a 00:00:00")

El *seek* del reproductor hace una petición al relay con `?start=<segundos>`; el log
del servidor debe mostrar:

```
[xupertv-web] relay GET /s/<id>.mp4?h264=1&start=N
[relay] ffmpeg plan ... desde Ns
```

Si no aparece `start=N`, el *seek* no está llegando a nuestro código.

Diagnóstico con telemetría:

```bash
curl -s http://127.0.0.1:8080/_diag
```

Busca en el log (`xupertv-web/data-runtime/diag.log`):

- `seekbar:pointerdown` / `seekbar:pointerup` / `seekbar:click` → el arrastre tocó la
  barra `#vod-seekbar`.
- `commitSeek` con `r` ≈ el ratio elegido (0..1) → la barra tuvo ancho y el ratio se
  calculó bien.
- `debounceSeek` con `target` > 0 → el target en segundos.
- `relay GET ...?start=N` con N > 0 → el seek se envió al relay.
- Si ves `start=0` o `start=3` para lo que arrastraste en el 60%, el ratio fue ~0: la
  barra tenía `width: 0` (la barra solo existe en la pantalla de video, no en la vista
  previa de inicio). Reproduce el título completo (entra desde la cuadrícula) para
  tener la barra visible.

Nota: en la vista previa del hero (▶ Reproducir) la barra `#vod-seekbar` tiene ancho 0
por diseño; el *seek* real se prueba en la pantalla de video.

## El arrastre se "revierte" al soltar

Es esperado en streams fragmentados: el progreso se fija tras soltar (debounce) y el
reproductor vuelve a un keyframe cercano. Si tras soltar vuelve a 00:00:00:

- Comprueba `commitSeek` y `debounceSeek` en diag.log: si `r:0` o `target:0`, la
  barra estaba vacía o el elemento recibió el evento equivocado.
- Asegúrate de estar en la pantalla de video (no en la vista previa).

## El servidor no arranca en Linux

- `node server.js` no encuentra el servicio: comprueba `node -v` (>= 18).
- Puertos ocupados: cambia `PORT`, `XUPER_SERVICE_PORT`, `XUPER_RELAY_PORT`.
- Token: cada arranque genera un token; la UI lo lee de la página `/`.
- `ffmpeg` ausente: ver "No hay video / no suena".

## npm ci falla en Linux (EBADPLATFORM)

El lock file tiene entradas de Windows. Soluciones:

```bash
cd exu-tv-desktop
npm install
# o
npm ci --force
```

## electron-builder falla: no encuentra dpkg/fakeroot

```bash
sudo apt install dpkg fakeroot
```

## electron-builder falla al empaquetar AppImage en Ubuntu 24.04+

Faltan fusión: `sudo apt install -y libfuse2t64` (o `libfuse2` en versiones viejas).

## electron-builder tarda mucho o falla descargando Electron

```bash
export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
```

## El .deb depende de libs que faltan al ejecutar

El .deb declara dependencias; si el ejecutable lanza `error while loading shared
libraries: libnss3.so ...`, instala: `sudo apt install -y libnss3 libxtst6 libxss1
libnotify4`.

## El IPK no aparece en la TV

- Comprueba que el IPK tiene los tres miembros (`ar t`).
- Instala con devmode: `ares-install -d <tv> <ipk>`.
- El id del paquete debe coincidir con `appinfo.json`.
- Versión: la TV puede exigir una versión mínima; verifica con `ares-pkg-info`.

## La app web no carga contenido (canales/VOD vacíos)

El servidor necesita el servicio interno (puerto 8915) y la API real (la API remota
no cambia). Comprueba en el log: si no hay `[xupertv-web] svc GET ...`, el servicio
no respondió. Prueba `curl http://127.0.0.1:8080/health`.

## App de escritorio: "Sin conexión con el servidor", "DNS bloqueado" o "Bloqueo DNS detectado"

La app (Electron 1.26.3) enruta TODO el renderer por su proxy local
`http://127.0.0.1:2719`. `session.setProxy` hace que Chromium use `CONNECT` para
HTTPS; si el proxy no implementa `CONNECT`, **todo el HTTPS falla**. El diagnóstico
interno lo suele etiquetar como "bloqueo DNS", "filtro DNS" o "servidor inaccesible",
aunque el DNS esté bien. No hace falta cambiar DNS a 1.1.1.1 / 8.8.8.8.

Verificación rápida (con la app abierta):

```bash
curl -sS http://127.0.0.1:2719/health          # ok?
curl -sS -o /dev/null -w '%{http_code}\n' --max-time 8 -x http://127.0.0.1:2719 https://exu-tv.pages.dev/api/release
# CONNECT aborted / 000 -> falta CONNECT en proxy.js; 200 -> proxy OK
```

Arreglo en `proxy.js`: handler `server.on('connect', (req, clientSocket, head) => ...)`
que abre `net.connect(port, host)`, responde `HTTP/1.1 200 Connection Established`
y canaliza `clientSocket <-> upstream` (con limpieza de errores y `close`). Tras
corregir, reinicia la app y pulsa "Reintentar". El lanzador `.desktop` correcto en
electron-builder es `Exec="<ruta con espacio>/exu-tv-desktop" %U`; la app emite
`StartupWMClass=exu-tv`, así que `linux.desktop.entry.StartupWMClass="exu-tv"`.

## VOD: "No se pudo reproducir este contenido." (error al reproducir películas/series)

La app también falla si el proxy local tiene alguno de estos dos fallos (ambos
corregidos en `exu-tv-desktop/proxy.js`):

1. **Peticiones HTTP del renderer (`session.setProxy`)**. Llegan al proxy con
   URL absoluta (p. ej. `GET http://cdn/vod/x.mp4`). Antes se pasaba el objeto
   `URL` a `handleStreamProxy()` como si fuera `URLSearchParams`, y todo HTTP
   moría con `sp.get is not a function` (visible en `proxy-fix.log`). Ahora se
   pasa `new URLSearchParams()` y el destino se toma de `req.url`.
2. **Cabeceras del cliente al CDN**. En `/stream-proxy` y en el remux TS se
   reenviaba el `Host: 127.0.0.1:2719` del cliente al CDN (y cabeceras
   hop-by-hop), provocando reset/403. Ahora se descartan `Host`, `Connection`,
   `Proxy-Connection`, `Keep-Alive`, `Transfer-Encoding`, `TE`, `Trailer`,
   `Upgrade`, `Content-Length`, `Accept-Encoding` y `Range` (en el remux), y
   Node pone el `Host` correcto del destino.

Verificación rápida con la app abierta:

```bash
# 1) /stream-proxy debe devolver 200/206 con bytes del vídeo
curl -sS -D- -o /dev/null --range 0-1023 \
  "http://127.0.0.1:2719/stream-proxy?url=http%3A%2F%2F<host>%2Fvod%2F<id>_media.mp4"

# 2) El proxy genérico (session.setProxy) debe reenviar el HTTP sin error
curl -sS -D- -o /dev/null --range 0-1023 -x http://127.0.0.1:2719 \
  "http://<host>/vod/<id>_media.mp4"
```

En `~/.config/Exu TV/proxy-fix.log` no debe aparecer `sp.get is not a function`.
Si el fallo era un MPEG-TS (`_.ts`), también debe estar ffmpeg instalado
(`curl -s http://127.0.0.1:2719/health` → `"ffmpeg":true`).
