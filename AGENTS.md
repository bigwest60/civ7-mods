@/Users/bill/.codex/RTK.md

# Civ VII Mods Workspace Guide

## Scope
This repository is the source-of-truth workspace for Civ VII mod projects. Treat each folder under `mods/` as a separate mod package. Live-game testing happens by installing into `~/Library/Application Support/Civilization VII/Mods` via `scripts/`.

## File structure map
- `mods/`: one directory per mod (UI and/or data mod)
  - examples: `bigwests-starter-mod`, `bigwests-settler-lens`, `bigwests-wonder-screen`, `bigwests-wonder-planner`, `bigwests-trade-screen`
  - expected pattern: `*.modinfo`, `README.md`, content folders (`ui/`, `text/`, `data/`, `game/` depending on scope)
- `research/`: all known docs and references collected while learning/modding Civ VII
  - `research/find-out-everything-that-is-useful-on-cr.md`
  - `research/district-placement-layer.md`
  - `research/victory-condition-placement-scoring.md`
- `scripts/`: local workflow tooling
  - `scripts/install-mod.sh <mod-folder-name>`: install one mod into live Mods folder
  - `scripts/install-all.sh`: install every mod under `mods/`
  - `scripts/import-workshop-mod.sh <source-folder> <mod-name>`: import external/mod workshop source into this repo
- `assets/`: ancillary assets

## Where modding research is concentrated
- `research/find-out-everything-that-is-useful-on-cr.md` (consolidated practical reference: scope, modinfo, `.modinfo` pitfalls, script+data patterns, UI patterns, logging/debug workflow)
- `research/district-placement-layer.md` (district placement heuristics and implementation notes)
- `research/victory-condition-placement-scoring.md` (victory condition and placement scoring experiments and notes)
- `mods/bigwests-starter-mod/README.md` (minimal practical mod layout to clone from)
- `mods/bigwests-settler-lens/README.md` (UI mod architecture, input/hotkey pattern, in-game test workflow)
- `mods/bigwests-wonder-screen/README.md` and `mods/bigwests-wonder-planner/README.md` (UI action wiring/loading-order patterns)
- `README.md` (repo entrypoint and installation usage)

## Good first touchpoints for creating a new mod
1. Inspect `mods/bigwests-starter-mod` for a working baseline structure.
2. Copy or adapt the minimal pattern into `mods/<new-mod-name>/`.
3. Add `.modinfo` and `README.md` before adding large JS/SQL changes.
4. Use `scripts/install-mod.sh` after each meaningful change.
5. Validate in-game from Add-Ons list and restart after `.modinfo` edits.

## Runtime defaults to remember
- Default live Mods path: `/Users/bill/Library/Application Support/Civilization VII/Mods`
- You can override with `CIV7_MODS_DIR=<path> scripts/install-mod.sh <mod-folder>`

## Original Civilization VII install (do not edit)
- Original game folder: `/Volumes/OWC-Envoy-Ultra/SteamLibrary/steamapps/common/Civilization VII`
- Do not edit any files in the original game installation or its native packages from this repo work.
- Only edit mod sources in this workspace (`mods/`, `research/`, `scripts/`) and install via scripts.
- Do not modify the live install files directly; use `scripts/install-mod.sh` to copy from source.
