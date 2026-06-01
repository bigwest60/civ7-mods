#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

for mod_path in "$ROOT"/mods/*; do
  [[ -d "$mod_path" ]] || continue
  "$ROOT/scripts/install-mod.sh" "$(basename "$mod_path")"
done
