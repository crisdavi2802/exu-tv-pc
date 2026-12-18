# 03 — Ejecutar y probar

Hay dos formas de ejecutar Exu TV:

1. **Versión web (navegador/IP)**: `xupertv-web/` con `server.js`. Se sirve por HTTP
   en `0.0.0.0:8080`, se puede abrir desde cualquier navegador con la IP de la máquina.
2. **App de escritorio (Electron)**: `exu-tv-desktop/` (AppImage / .deb, ver docs/01).

## 3.1 Versión web (para abrirlo en tu navegador)

Requisitos: Node 18+, ffmpeg (el relay la usa).

```bash
# Desde la carpeta raíz del paquete (donde está xupertv-web/)
cd xupertv-web
node server.js
```

Puedes elegir puertos y ruta:

```bash
HOST=0.0.0.0 PORT=8080 XUPER_SERVICE_PORT=8915 XUPER_RELAY_PORT=8795 node server.js
```

Servicios que arranca:

| Servicio | Puerto | Qué hace |
|---|---|---|
| web server | 8080 | sirve UI (ui/), API vía proxy `/_svc/<token>/...` |
| servicio XuperTV | 8915 | API interna (canales, VOD, resolución de streams) |
| ffmpeg relay | 8795 | transcode H264/AAC y soporte de *seek* por `?start=` |

Ejemplo de URL desde el navegador:

- Interfaz: `http://<IP-de-la-máquina>:8080/`
- Health: `http://<IP>:8080/health`

Para arrancar todo desde el paquete (usa los puertos por defecto):

```bash
bash scripts/run-dev.sh
```

### Cómo probar reproducción, audio y seek

1. Abre `http://<IP>:8080/` en Chrome/Firefox/Edge de Windows.
2. Abre la consola del navegador (F12) o usa el diagnóstico:
   - El servidor escribe una telemetría en `xupertv-web/data-runtime/diag.log`.
   - También hay un endpoint: `curl http://<IP>:8080/_diag` (GET) o `POST` con JSON.
3. Reproduce una película (película destacada o de la cuadrícula).
4. Verifica en consola:

```js
// Dentro del navegador, después de cargar la app:
window.__xtDiag && window.__xtDiag("test")
```

Telemetría recogida (en `diag.log` o `/_diag`):

- `ev:*` — eventos del `<video>`: `loadedmetadata`, `durationchange`, `seeking`,
  `seeked`, `waiting`, `stalled`, `playing`, `error`, `ended`, `volumechange`,
  `ratechange`.
- `tick` — cada 5 s del reproductor (currentTime, duration, readyState, muted, vol...).
- `commitSeek` / `debounceSeek` — cuánto de la barra se hizo *seek* (r y dur).
- `seekbar:*` — eventos del rango (`pointerdown/up/click`) y `ptr:*` — qué elemento
  recibe el arrastre (nuestra barra `#vod-seekbar` o el de app.js / Google player).
- Campo `gp: true` significa que el reproductor activo es el del app.js
  (`gp-vod-active`), no el de Xuper.

### Buscar en el log

```bash
# Windows
Get-Content "xupertv-web\data-runtime\diag.log" -Tail 40

# Linux
tail -n 40 xupertv-web/data-runtime/diag.log
```

El log de servidor también muestra:

- `[relay] cmd:` — la línea ffmpeg que se ejecuta (confirma forzar H264/AAC).
- `[relay] ... desde Ns` — el *seek*: ffmpeg relanza con `-ss Ns`.
- `[xupertv-web] relay GET /s/<id>.mp4?h264=1&start=Ns` — el navegador pidió el *seek*.

## 3.2 App de escritorio (Electron)

```bash
cd exu-tv-desktop
npm ci
bash ../scripts/build-linux.sh
./"dist/Exu TV-1.24.4.AppImage"   # o el .deb instalado
```

Ver docs/01 para más.

## 3.3 Pruebas automatizadas que ya se hicieron

- **Relay en Chrome real**: el stream se reproduce en 1280×720, avanza (currentTime
  creciente en 30 s reales) y no hay `stalled` ni errores.
- **Audio**: el relay emite `aac (LC)` stereo; el video se forza a `h264` cuando
  `XUPER_WEB_FORCE_H264=1`.
- **Seek del relay**: se vería en el log como `relay GET /s/<id>.mp4?h264=1&start=N`.
