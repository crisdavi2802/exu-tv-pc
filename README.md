# Exu TV Desktop (Linux)

Adaptación independiente de **Exu TV** para escritorio Linux, empaquetada con Electron.

**Original: https://exu-tv.pages.dev/**

Este repositorio no está afiliado ni respaldado por el proyecto original. Reúne el
código necesario para ejecutar, estudiar y compilar el cliente en Linux, con un
proxy local propio para la reproducción y ajustes de rendimiento pensados para
equipos modestos (decodificación por hardware, precarga de la ficha y bajo consumo).

## Estructura

- `exu-tv-desktop/` — aplicación Electron: `main.js`, `preload.js`, proxy local
  (`proxy.js`, escucha en `127.0.0.1:2719`) y `app/` (cliente web que carga la ventana).
- `xupertv-web/` — versión web/servidor, útil para estudiar el flujo de datos.
- `docs/` — notas de compilación, ejecución, inventario y problemas comunes.
- `scripts/` — dependencias del sistema, compilación y ejecución en desarrollo.

## Descargas

Paquetes ya compilados (AppImage, deb, rpm, pacman y Flatpak):
https://github.com/crisdavi2802/exu-tv-pc/releases

## Compilar

### 1. Dependencias del sistema

Debian/Ubuntu:

```bash
bash scripts/install-deps-debian.sh
```

Arch:

```bash
sudo pacman -S nodejs npm ffmpeg nss libxss libxtst libnotify rpm-tools
```

### 2. Paquetes de escritorio (AppImage, deb, rpm, pacman)

```bash
bash scripts/build-linux.sh
```

o directamente:

```bash
cd exu-tv-desktop
npm ci
npx electron-builder --linux AppImage deb rpm pacman --config builder.linux.json
```

Los artefactos quedan en `exu-tv-desktop/dist/`.

### 3. Flatpak

```bash
flatpak-builder --user --install --force-clean build-flatpak exu-tv-desktop/flathub/manifest.yml
```

### 4. Ejecutar en desarrollo

```bash
cd exu-tv-desktop
npm start
```

o la versión web:

```bash
bash scripts/run-dev.sh
```

## Versión

1.26.3

## Créditos

- Proyecto original: Exu TV — https://exu-tv.pages.dev/
- Adaptación de escritorio, proxy local y empaquetado Linux: Cristian David Giraldo.
