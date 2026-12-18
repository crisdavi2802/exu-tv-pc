#!/usr/bin/env bash
# Crea el IPK webOS (com.tizenxuper.tv) SIN el SDK de webOS.
# Estructura ar: debian-binary, control.tar.gz, data.tar.gz
# Uso:
#   bash scripts/build-ipk.sh                # genera exu-tv-desktop/dist-ipk/*.ipk
#   bash scripts/build-ipk.sh --check ipk   # lista los miembros de un .ipk
set -e

if [ "${1:-}" = "--check" ]; then
  echo "==> Ar members de $2:"
  ar t "$2"
  exit 0
fi

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  echo "Uso: bash scripts/build-ipk.sh [--check ipk]"
  exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$SCRIPT_DIR")"
APP_SRC="$ROOT/exu-tv-desktop/app"

ID="$(sed -n 's/.*"id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$APP_SRC/appinfo.json")"
VER="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$APP_SRC/appinfo.json")"

echo "==> Leyendo appinfo: id=$ID version=$VER"
OUT_DIR="$ROOT/exu-tv-desktop/dist-ipk"
mkdir -p "$OUT_DIR"
OUT="$OUT_DIR/${ID}_${VER}_all.ipk"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/usr/palm/applications/$ID" "$STAGE/usr/palm/packages/$ID"

echo "==> Copiando contenido de $APP_SRC -> usr/palm/applications/$ID"
cp -R "$APP_SRC"/. "$STAGE/usr/palm/applications/$ID/"

echo "==> Generando control"
cat > "$STAGE/control" <<EOF
Package: $ID
Version: $VER
Section: misc
Priority: optional
Architecture: all
Installed-Size: 7371147
Maintainer: N/A <nobody@example.com>
Description: This is a webOS application.
webOS-Package-Format-Version: 2
EOF

echo "==> Generando control.tar.gz"
( cd "$STAGE" && tar -czf control.tar.gz control )

echo "==> Generando data.tar.gz"
( cd "$STAGE" && tar -czf data.tar.gz usr )

echo "==> Generando debian-binary"
printf '2.0\n' > "$STAGE/debian-binary"

echo "==> Ar: $OUT"
rm -f "$OUT"
( cd "$STAGE" && ar r "$OUT" debian-binary control.tar.gz data.tar.gz )
echo "==> Listo: $OUT"
