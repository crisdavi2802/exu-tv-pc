#!/usr/bin/env bash
# Compila la app de escritorio en Linux: AppImage + .deb + .rpm + .pacman.
# Uso: bash scripts/build-linux.sh
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$SCRIPT_DIR")"
APP="$ROOT/exu-tv-desktop"

cd "$APP"

echo "==> npm ci (o npm install si el lock no es compatible)"
if ! npm ci; then
  echo "    npm ci falló, intentando npm install..."
  npm install
fi

echo "==> electron-builder: linux AppImage deb rpm pacman (config builder.linux.json)"
# Si hay mirror de electron configurado, electron-builder lo usa.
npx electron-builder --linux AppImage deb rpm pacman --config builder.linux.json

echo "==> Listo. Artefactos en $APP/dist"
ls -la "$APP/dist" || true
