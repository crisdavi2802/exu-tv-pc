#!/usr/bin/env bash
# Dependencias del sistema para compilar en Linux (Debian/Ubuntu).
# Uso: bash scripts/install-deps-debian.sh
set -e

echo "==> Comprobando herramientas del sistema..."
for c in apt-get node npm; do
  if ! command -v "$c" >/dev/null 2>&1; then
    echo "    Aviso: '$c' no está en PATH (npm/node los instalarás aparte)."
  fi
done

if ! command -v apt-get >/dev/null 2>&1; then
  echo "No se encontró apt-get. Instala manualmente:"
  echo "  Debian/Ubuntu: sudo apt install ffmpeg dpkg fakeroot binutils file rpm bsdtar xz"
  echo "  (libfuse2 o libfuse2t64 para ejecutar el AppImage en Ubuntu 24.04+)"
  exit 1
fi

SUDO=""
if command -v sudo >/dev/null 2>&1; then SUDO="sudo"; fi

echo "==> apt-get update"
$SUDO apt-get update -y

echo "==> Instalando: ffmpeg dpkg fakeroot binutils file"
$SUDO apt-get install -y ffmpeg dpkg fakeroot binutils file

echo "==> Verificando: ffmpeg"
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "    AVISO: ffmpeg no está en PATH (revisa dpkg -l ffmpeg)."
else
  ffmpeg -version | head -n 1
fi

echo "==> Verificando: ar (para el IPK)"
if ! command -v ar >/dev/null 2>&1; then
  echo "    AVISO: ar no está en PATH (binutils)."
else
  ar --version | head -n 1
fi

echo "==> Faltante opcional para ejecutar el AppImage en Ubuntu 24.04+"
if ! $SUDO dpkg -s libfuse2 >/dev/null 2>&1; then
  if $SUDO dpkg -s libfuse2t64 >/dev/null 2>&1; then
    echo "    libfuse2t64 ya presente."
  else
    $SUDO apt-get install -y libfuse2 || $SUDO apt-get install -y libfuse2t64
  fi
fi

echo "==> Listo. Siguiente: bash scripts/build-linux.sh"
