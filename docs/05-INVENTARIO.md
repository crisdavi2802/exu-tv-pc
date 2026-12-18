# 05 — Inventario

Estructura completa del paquete `E:\EXU\`.

## Raíz

```
E:\EXU\
├─ LEEME.md
├─ docs/           01-COMPILAR-LINUX.md, 02-COMPILAR-IPK-WEBOS.md,
│                  03-EJECUTAR-Y-PROBAR.md, 04-PROBLEMAS-COMUNES.md, 05-INVENTARIO.md
├─ scripts/        install-deps-debian.sh, build-linux.sh, build-ipk.sh,
│                   run-dev.sh, copiar-a-E.ps1
├─ ipk/            WebOSExuTV.ipk (1.24.4), TizenXuperTV_1.24.7_webos.ipk (1.24.7),
│                   com.webosflux.xuptertv.fidelity_3.1.116_all.ipk (3.1.116)
├─ exu-tv-desktop/  Proyecto Electron (fuentes)
└─ xupertv-web/    Versión web (servida por HTTP)
```

## exu-tv-desktop/ (Electron, versiones)

```
main.js            punto de entrada Electron
preload.js
proxy.js           proxy local (127.0.0.1:2719)
package.json       name: exu-tv-desktop, productName: Exu TV, version 1.24.4
package-lock.json
builder.linux.json targets: AppImage, deb, pacman, rpm
builder.win.json    targets: nsis, portable
appinfo.json       id com.tizenxuper.tv, version 1.24.4, main index.html
config.xml
icon.png, webos_icon_80.png, webos_icon_130.png
index.html, js/, css/ (boot.js, browser-playback.js, hls.min.js, shaka-player.compiled.js,
magis-client.js, tizen-bridge.js, crypto-js.min.js, xuper-server-client.js, ...)
assets/ (166 archivos), data/ (2 archivos), images/
flathub/           exu-tv.desktop, manifest.yml (opcional)
```

**No incluido**: `node_modules/` (521 MB) ni `dist/` (1,25 GB) — se regeneran en Linux.

## xupertv-web/ (versión web)

```
server.js          servidor HTTP (puertos 8080/8915/8795), proxies /_svc, /_relay, /_diag
package.json
service/          servicio XuperTV 2.6.1 (API, relay ffmpeg, proxy, magis, IPTV...)
  ffmpeg-relay.js transcode H264/AAC y soporte de seek (?start=)
ui/               índice + CSS + JS de la interfaz
  index.html, js/, css/, ...
data-runtime/      no incluido en el paquete (logs y diag.log de la última ejecución)
```

Archivos clave de reproducción/seek:

- `ui/js/desktop-controls.js` — barra de progreso, *seek* (drag/click), watchdog de
  audio, telemetría (`window.__xtDiag`).
- `server.js` — detección de ffmpeg, token, proxies, `XUPER_WEB_FORCE_H264=1`.
- `service/ffmpeg-relay.js` — comandos ffmpeg y planes (ver `[relay] cmd:`).

## ipk/

Los tres IPK ya compilados (validados: son `ar` con debian-binary/control.tar.gz/data.tar.gz):

| Archivo | Package | Versión | Tamaño |
|---|---|---|---|
| WebOSExuTV.ipk | com.tizenxuper.tv | 1.24.4 | 4,48 MB |
| TizenXuperTV_1.24.7_webos.ipk | com.tizenxuper.tv | 1.24.7 | 4,48 MB |
| com.webosflux.xuptertv.fidelity_3.1.116_all.ipk | com.webosflux.xuptertv.fidelity | 3.1.116 | 22,12 MB |

## docs/

- `01-COMPILAR-LINUX.md` — app Electron en Linux (AppImage/.deb).
- `02-COMPILAR-IPK-WEBOS.md` — IPK webOS (ares o script sin SDK).
- `03-EJECUTAR-Y-PROBAR.md` — version web, puertos, telemetría, pruebas.
- `04-PROBLEMAS-COMUNES.md` — troubleshooting.
- `05-INVENTARIO.md` — esta lista.

## scripts/

- `install-deps-debian.sh` — `apt install ffmpeg dpkg fakeroot binutils file` (+libfuse2 en Ubuntu 24.04).
- `build-linux.sh` — `npm ci` + `npx electron-builder --linux AppImage deb rpm pacman --config builder.linux.json`.
- `build-ipk.sh` — genera el IPK sin SDK (control + data.tar.gz + debian-binary).
- `run-dev.sh` — arranca `node server.js` de `xupertv-web`.
- `copiar-a-E.ps1` — copia este paquete a `E:\EXU` (útil si E: está libre).

## Versiones resumen

| Paquete | Versión | Nota |
|---|---|---|
| Exu TV (Electron) | 1.24.4 | appId com.webosflux.exutv.desktop |
| App webOS | 1.24.4 | id com.tizenxuper.tv |
| Servicio web (xupertv-web) | 2.6.1 | base XuperTV webOS/Desktop 2.6.1 |

## Artefactos ya compilados (de exu-tv-windows/dist)

- windows-installer\: Exu TV 1.24.4.exe (portable), Exu TV Setup 1.24.4.exe (instalador NSIS) y su .blockmap.
- linux-artifacts\: Exu TV-1.24.4.AppImage, exu-tv-desktop_1.24.4_amd64.deb, exu-tv-desktop-1.24.4.x86_64.rpm, exu-tv-desktop-1.24.4.pacman.