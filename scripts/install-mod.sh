#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIVE_MODS_DIR="${CIV7_MODS_DIR:-/Users/bill/Library/Application Support/Civilization VII/Mods}"

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <mod-folder-name>" >&2
  echo "Available mods:" >&2
  find "$ROOT/mods" -mindepth 1 -maxdepth 1 -type d -exec basename {} \; | sort >&2
  exit 64
fi

MOD_NAME="$1"
SRC="$ROOT/mods/$MOD_NAME"
DEST="$LIVE_MODS_DIR/$MOD_NAME"

if [[ ! -d "$SRC" ]]; then
  echo "No such mod folder: $SRC" >&2
  exit 66
fi

mkdir -p "$LIVE_MODS_DIR"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$SRC/". "$DEST/"
echo "Installed $MOD_NAME -> $DEST"
