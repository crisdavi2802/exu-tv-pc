# 01 — Compilar la app de escritorio en Linux

Proyecto: `exu-tv-desktop/` (Electron 45 + electron-builder 26).
Salida: `exu-tv-desktop/dist/` con **AppImage**, **.deb**, **.rpm** y **.pacman** (todos los targets Linux).

## 1. Requisitos

- Linux x64 (probado el flujo en Debian/Ubuntu; sirve cualquier distro con glibc reciente).
- **Node.js 18 o superior** (recomendado 20/22 LTS) y `npm`.
- ~3 GB libres (Electron + dependencias + artefactos).
- `ffmpeg` instalado (la app lo usa en tiempo de ejecución, no para compilar).

Comprueba:

```bash
node -v
npm -v
ffmpeg -version | head -n 1
```

Si no tienes Node:

```bash
# Opción A (recomendada): nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22

# Opción B: NodeSource (Debian/Ubuntu)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

## 2. Dependencias del sistema

```bash
bash scripts/install-deps-debian.sh
```

Equivale a:

```bash
sudo apt update
sudo apt install -y ffmpeg dpkg fakeroot binutils file
# Para ejecutar el AppImage en Ubuntu 22.04+/Debian 12+:
sudo apt install -y libfuse2        # Ubuntu 24.04+: libfuse2t64
# Opcionales (solo si quieres .rpm o .pacman):
sudo apt install -y rpm bsdtar xz
```

> `dpkg` y `fakeroot` son **obligatorios** para el target `.deb`.
> Sin ellos electron-builder falla con `cannot execute dpkg` o `fakeroot not found`.

## 3. Instalar dependencias del proyecto

```bash
cd exu-tv-desktop
npm ci
```

- `npm ci` usa `package-lock.json` (incluido) y es reproducible.
- Si el lock diera error de plataforma (`EBADPLATFORM` / dependencias opcionales de
  Windows), usa `npm install` y sigue:

```bash
npm install
```

Este paso descarga:
- El binario de **Electron 45.5.0 para Linux** (~120 MB).
- **ffmpeg-static** con el ejecutable Linux (se descomprime en `node_modules/ffmpeg-static/`).

Si la descarga de Electron falla por red/proxy:

```bash
export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm ci
```

## 4. Compilar

```bash
# Todos los targets Linux (AppImage + deb + rpm + pacman)
bash ../scripts/build-linux.sh

# o a mano:
npx electron-builder --linux AppImage deb rpm pacman --config builder.linux.json
```

Otras variantes:

```bash
# Todos los targets Linux (AppImage, deb, pacman, rpm)
npx electron-builder --linux AppImage deb rpm pacman --config builder.linux.json

# Solo un paquete sin instalador (carpeta linux-unpacked, útil para depurar)
npx electron-builder --linux dir --config builder.linux.json
```

Artefactos esperados en `exu-tv-desktop/dist/`:

```
Exu TV-1.24.4.AppImage
exu-tv-desktop_1.24.4_amd64.deb
latest-linux.yml            (metadatos del canal de actualización)
linux-unpacked/             (binario sin empaquetar)
```

## 5. Probar lo compilado

```bash
chmod +x "dist/Exu TV-1.24.4.AppImage"
./"dist/Exu TV-1.24.4.AppImage"

# o el .deb
sudo apt install ./dist/exu-tv-desktop_1.24.4_amd64.deb
exu-tv-desktop        # o búscalo como "Exu TV" en el menú
```

Para depurar con consola visible:

```bash
./"dist/Exu TV-1.24.4.AppImage" --dev
```

## 6. Qué contiene el paquete

`builder.linux.json` empaqueta solo:

```
main.js  preload.js  proxy.js  app/**  package.json
+ node_modules/ffmpeg-static (desempaquetado del asar: asarUnpack)
```

Es decir: la app webOS original dentro de `app/` + las piezas de escritorio
(proxy local :2719, teclado como mando, motor de vídeo del navegador).

## 7. Notas

- `ffmpeg-static` se incluye en el paquete; además el `.deb` declara dependencia de
  `ffmpeg` del sistema. Si el binario incluido falla, la app puede usar el del sistema.
- El `dist/` que traía el proyecto Windows **no se copió**: no sirve en Linux.
- Si compilas en ARM (Raspberry Pi, etc.) cambia `--linux` por `--linux --arm64`
  y asegúrate de tener Node/Electron para esa arquitectura.
