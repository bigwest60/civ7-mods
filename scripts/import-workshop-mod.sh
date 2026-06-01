#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ $# -ne 2 ]]; then
  echo "Usage: $0 <workshop-or-source-folder> <mod-folder-name>" >&2
  echo "Example: $0 /Volumes/OWC-Envoy-Ultra/SteamLibrary/steamapps/workshop/content/1295660/3570879406 trade-chooser-improvements" >&2
  exit 64
fi

SRC="${1%/}"
MOD_NAME="$2"
DEST="$ROOT/mods/$MOD_NAME"

if [[ ! -d "$SRC" ]]; then
  echo "Source folder does not exist: $SRC" >&2
  exit 66
fi

if [[ -e "$DEST" ]]; then
  echo "Destination already exists: $DEST" >&2
  exit 73
fi

mkdir -p "$ROOT/mods"
cp -R "$SRC" "$DEST"
rm -rf "$DEST/.idea"
echo "Imported $SRC -> $DEST"
echo "Next: git -C $ROOT add mods/$MOD_NAME && git -C $ROOT commit -m 'Import $MOD_NAME'"
