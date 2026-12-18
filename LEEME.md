# EXU — todo lo necesario para compilar Exu TV (Linux + IPK webOS)

Este paquete contiene **todo el código fuente** para compilar Exu TV en Linux desde cero.
No incluye `node_modules` ni `dist`: esas carpetas son específicas de Windows y se
regeneran en Linux (es justo lo que hacía fallar la compilación aquí).

```
EXU/
├─ LEEME.md                      <- estás aquí
├─ docs/
│  ├─ 01-COMPILAR-LINUX.md       App de escritorio Electron (AppImage / .deb)
│  ├─ 02-COMPILAR-IPK-WEBOS.md   Paquete .ipk para televisores webOS (LG)
│  ├─ 03-EJECUTAR-Y-PROBAR.md    Versión web (navegador) y pruebas
│  ├─ 04-PROBLEMAS-COMUNES.md    Errores típicos y su solución
│  └─ 05-INVENTARIO.md           Qué hay en cada carpeta, versión y origen
├─ scripts/
│  ├─ install-deps-debian.sh     Instala dependencias del sistema (Debian/Ubuntu)
│  ├─ build-linux.sh             Compila AppImage + deb + rpm + pacman
│  ├─ build-ipk.sh               Crea el .ipk SIN SDK de webOS
│  ├─ run-dev.sh                 Arranca la versión web en el puerto 8080
│  └─ copiar-a-E.ps1             (Windows) Copia este paquete a E:\EXU
├─ exu-tv-desktop/               Proyecto Electron (Exu TV 1.24.4)
│  ├─ main.js preload.js proxy.js package.json package-lock.json
│  ├─ builder.linux.json builder.win.json
│  ├─ app/                       App webOS original (lo que va dentro del .ipk)
│  ├─ flathub/                   Manifiesto Flatpak (opcional)
│  └─ README.md
├─ xupertv-web/                  Versión servida por HTTP para navegador/IP
│  ├─ server.js
│  ├─ service/                   Servicio XuperTV 2.6.1 (API, relay ffmpeg)
│  └─ ui/                        Interfaz web (HTML/CSS/JS)
└─ ipk/                          IPK ya compilados (listos para instalar)
   ├─ WebOSExuTV.ipk                                 1.24.4
   ├─ TizenXuperTV_1.24.7_webos.ipk                   1.24.7
   └─ com.webosflux.xuptertv.fidelity_3.1.116_all.ipk 3.1.116
```

## Camino rápido (Linux)

```bash
# 1) Dependencias del sistema (una vez)
bash scripts/install-deps-debian.sh

# 2) App de escritorio -> AppImage + deb + rpm + pacman en exu-tv-desktop/dist/
bash scripts/build-linux.sh

# 3) IPK para TV webOS -> exu-tv-desktop/dist-ipk/*.ipk
bash scripts/build-ipk.sh

# 4) Versión web (navegador) -> http://TU_IP:8080
bash scripts/run-dev.sh
```

> Importante en Linux: `bash scripts/xxx.sh`, no `./scripts/xxx.sh` (los permisos de
> ejecución se pierden al copiar desde NTFS/USB). Si prefieres `./`, ejecuta antes:
> `chmod +x scripts/*.sh`.

## Versiones

| Componente | Versión | Notas |
|---|---|---|
| Exu TV escritorio (Electron) | 1.24.4 | `productName`: Exu TV · `appId`: com.webosflux.exutv.desktop |
| App webOS (`app/`) | 1.24.4 | `id`: com.tizenxuper.tv · `main`: index.html |
| Electron | 45.5.0 | descargado por npm en Linux |
| electron-builder | ^26.0.12 | genera AppImage, deb, rpm, pacman |
| ffmpeg-static | ^5.2.0 | se descarga el binario Linux al hacer `npm install` |
| Servicio XuperTV (web) | 2.6.1 | `xupertv-web/service` |

## Lo que NO se copió a propósito

- `exu-tv-desktop/node_modules` (521 MB, binarios Windows)
- `exu-tv-desktop/dist` (1,25 GB, instaladores Windows)
- `xupertv-web/data-runtime` (30 MB de caché/logs de ejecución)

Todo eso se regenera automáticamente en Linux con `npm ci` y al arrancar el servidor.

## Estado de la reproducción (versión web)

- El relay `ffmpeg` está verificado en Chrome real: vídeo 1280×720, audio AAC estéreo,
  avance correcto y sin cortes.
- La barra de progreso del **reproductor** hace *seek* pidiendo de nuevo al relay con
  `?start=<segundos>`.
- Si el *seek* sigue fallando, hay telemetría activa: abre `docs/03-EJECUTAR-Y-PROBAR.md`
  y revisa `xupertv-web/data-runtime/diag.log` (o `http://127.0.0.1:8080/_diag`).

## Artefactos ya compilados (de exu-tv-windows/dist)

- windows-installer\: Exu TV 1.24.4.exe (portable), Exu TV Setup 1.24.4.exe (instalador NSIS) y su .blockmap.
- linux-artifacts\: Exu TV-1.24.4.AppImage, exu-tv-desktop_1.24.4_amd64.deb, exu-tv-desktop-1.24.4.x86_64.rpm, exu-tv-desktop-1.24.4.pacman.