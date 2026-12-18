#!/usr/bin/env bash
# Arranca la versión web (xupertv-web) en el puerto 8080.
# Uso: bash scripts/run-dev.sh
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$SCRIPT_DIR")"

cd "$ROOT/xupertv-web"
exec node server.js
