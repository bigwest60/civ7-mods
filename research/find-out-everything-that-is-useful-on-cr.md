# Civilization VII Modding Research (Practical + Cited)

## Executive summary

The most useful current path for creating Civ VII mods is:
1) build around a correct `.modinfo` file and `ActionGroups`,  
2) separate `game` vs `shell` scope changes cleanly,  
3) enable debug settings in `AppOptions.txt` (`CopyDatabasesToDisk`, `EnableTuner`, `EnableDebugPanels`, `UIDebugger`, `UIFileWatcher`),  
4) iterate with logs and copied `.sqlite` debug DBs, and  
5) package/test via local Mods-folder installs plus Workshop distribution where relevant.  

This repo already demonstrates a strong real-world baseline for UI mods (load order, hotkeys, shell/game split, script wiring, localization, and install scripts), so it is a practical starter reference in itself.

---

## 1) What Civ VII mods can realistically do (today)

- **UI mods**: JavaScript/HTML/CSS changes, custom screens, buttons, overlays, hotkeys, panel injections.  
- **Data mods**: SQL/XML changes to gameplay/shell/localization/icon/color databases.  
- **Scripted behavior**: JS beyond pure DB edits (e.g., UI controllers, event-driven logic).  

The official-style guide content in `mateicanavra/civ7-modding-tools` describes this as the baseline modding model and gives concrete starter examples. [S1][S2]

---

## 2) Core folder/layout and deployment workflow

### Local mod workspace pattern
This repository uses a clean structure:
- `mods/<mod-name>/...` per mod
- helper scripts to import and install mods into the live Civ VII Mods folder. [S3]

### Install target location
`scripts/install-mod.sh` installs by default to:
`~/Library/Application Support/Civilization VII/Mods` (macOS path in this workspace), with `CIV7_MODS_DIR` override support. [S4]

### Useful operational scripts
- `scripts/import-workshop-mod.sh`: clones a source/workshop folder into `mods/` for version-controlled editing. [S5]
- `scripts/install-mod.sh`: copies one mod into live Mods dir. [S4]
- `scripts/install-all.sh`: installs every mod under `mods/`. [S6]

---

## 3) `.modinfo` is the central contract

### High-value rules
- Root is `<Mod ... xmlns="ModInfo">`.
- Keep `id` globally unique (prefix recommended).
- `ActionCriteria` + `ActionGroups` decide *when* and *where* files load.
- `AffectsSavedGames=0` is appropriate for UI-only mods; gameplay DB mods typically require `1`.

These details are explicitly documented in the official-style modinfo guides and mirrored in this repo’s working mods. [S7][S8][S9][S10]

### Minimal practical shape
- `Properties` (Name, Description, Authors, etc.)
- `Dependencies` (e.g., `base-standard`)
- `ActionCriteria` (often `always`)
- `ActionGroups` (`scope="game"` or `scope="shell"`) with actions:
  - `UpdateDatabase`
  - `UpdateText`
  - `UIScripts`
  - `ImportFiles`
  - others (`UpdateIcons`, `UpdateColors`, etc.). [S8][S10]

---

## 4) `scope` model: one of the most important gotchas

- **`game` scope**: in-session gameplay context.
- **`shell` scope**: frontend / setup / transitions context.
- Their core DB schemas differ; do not assume one SQL/XML file works for both.
- Localization/Icon/Color DBs are generally parallel across scopes, so those files are often reusable.

This is clearly documented in frontend-debugging/fundamentals guides and reflected in mods here that separate shell input registration from gameplay UI actions. [S11][S12][S9][S13]

---

## 5) Debug + iteration setup that materially improves productivity

Set these in `AppOptions.txt`:
- `CopyDatabasesToDisk 1`
- `EnableTuner 1`
- `EnableDebugPanels 1`
- `UIDebugger 1`
- `UIFileWatcher 1`

Why it matters:
- `.sqlite` snapshots make data inspection vastly easier.
- UI hot-reload avoids full restart for many JS/UI edits.
- Debug panels + tuner + UI debugger speed diagnosis.
- `Database.log` is the first place to investigate SQL/XML errors. [S2][S11]

This repo’s own mod READMEs independently reinforce this exact workflow for fast UI iteration (`UIFileWatcher`, `UIDebugger`, `EnableTuner`). [S14][S15][S16]

---

## 6) Proven UI-mod patterns from this repository

### A) Safe screen opening / UI extension
- Example uses `Controls.decorate('panel-sub-system-dock', ...)` to inject a button into an existing panel.
- Uses resilient `ContextManager.push(...)` fallbacks and warnings if APIs are unavailable. [S17]

### B) Input action registration + hotkey routing
- Define input action rows in `data/input.xml` (ActionId, context, default gesture).
- Route through a hotkey manager shim that filters action status and triggers custom events.
- This avoids hardcoding fragile key handlers directly in many UI components. [S13][S18][S19]

### C) Load ordering
- Mods set `LoadOrder` in ActionGroup properties to avoid random collision order in UI script execution. [S9][S10][S20]

---

## 7) Data modding principles that prevent common failures

- Prefer **XML** for straightforward inserts/updates and readability.
- Prefer **SQL** for dynamic/batch transforms against existing tables.
- End every SQL statement with semicolons; log-driven debugging catches syntax/constraint issues quickly.
- Inspect game module data files and copied debug databases to discover actual tables/columns before writing broad updates.

These are explicit recommendations in fundamentals/debugging guides. [S11][S12]

---

## 8) Distribution and ecosystem tooling

### Steam Workshop
- Civ VII Workshop is active and categorized by mod type (UI, gameplay tweaks, maps, civs, etc.).
- Steam Workshop supports ready-to-use item subscription flow for Civ VII. [S21][S22]

### Third-party/community tools
- `mateicanavra/civ7-modding-tools`: monorepo with SDK, CLI, docs, and game-data refresh workflows.
- `izica/civ7-modding-tools`: earlier toolchain with typed builders and examples.
- `CivMods`: external Civ VII mod manager positioning itself for easy install/manage flows. [S1][S23][S24]

---

## 9) Practical “start coding now” checklist

1. Create mod folder in your workspace (`mods/<name>`), plus `.modinfo`.
2. Start from a minimal UI-only pattern (`AffectsSavedGames=0`, `Dependencies`, `ActionCriteria always`, `ActionGroup game`). [S9]
3. Add `text/loc.sql` + one `ui/*.js` script first; verify Add-Ons visibility.
4. Enable AppOptions debug flags before serious development. [S2]
5. Use install script to copy mod to live Mods folder and restart after `.modinfo` changes. [S4][S14]
6. For hotkeys: add `data/input.xml` + a central hotkey manager script. [S13][S18]
7. For gameplay data edits: add `UpdateDatabase` XML/SQL with age/scope-aware criteria. [S7][S8][S12]
8. Debug from `Database.log` first when content validation fails. [S11]

---

## 10) High-confidence pitfalls and how to avoid them

- **ID collisions** in `.modinfo` make mods look like versions of each other → use unique, prefixed IDs. [S7]
- **Wrong scope (`game` vs `shell`)** causes “nothing happens” behavior → split action groups by intent. [S11]
- **Forgetting load order** with UI injections can cause inconsistent behavior → set `LoadOrder` intentionally. [S9][S10]
- **Editing base game files directly** is brittle and multiplayer-hostile → implement all changes via mods. [S11]
- **Skipping debug settings** slows iteration significantly → set AppOptions once and keep it on for dev. [S2]

---

## 11) Uncertainty / evidence-quality notes

- I could not directly fetch some official pages due HTTP 403 from this environment (notably certain support/Nexus/SteamDB pages).  
- To avoid speculation, this report prioritizes:
  - working local Civ VII mod code in this repo,
  - directly retrievable docs from `mateicanavra/civ7-modding-tools` (which includes an “official guides” mirror),
  - accessible Steam Workshop/CivMods/CivFanatics pages.  

Treat any “official” claims as strongest when confirmed against the in-SDK docs installed with your game version.

---

## Sources

- **[S1]** https://github.com/mateicanavra/civ7-modding-tools (repo overview, SDK/CLI/docs/workspace model)
- **[S2]** https://github.com/mateicanavra/civ7-modding-tools/blob/main/apps/docs/official/guides/getting-started.mdx
- **[S3]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/README.md` (lines 3–16)
- **[S4]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/scripts/install-mod.sh` (lines 4–27)
- **[S5]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/scripts/import-workshop-mod.sh` (lines 4–31)
- **[S6]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/scripts/install-all.sh` (lines 4–9)
- **[S7]** https://github.com/mateicanavra/civ7-modding-tools/blob/main/apps/docs/official/guides/modinfo-files.mdx
- **[S8]** https://github.com/mateicanavra/civ7-modding-tools/blob/main/apps/docs/official/guides/modinfo-files-actions.mdx
- **[S9]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-settler-lens/BigWest's Settler Lens.modinfo` (lines 1–51)
- **[S10]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-wonder-screen/BigWest's Wonder Screen.modinfo` (lines 1–45)
- **[S11]** https://github.com/mateicanavra/civ7-modding-tools/blob/main/apps/docs/official/guides/database-modding-frontend-debugging.mdx
- **[S12]** https://github.com/mateicanavra/civ7-modding-tools/blob/main/apps/docs/official/guides/database-modding-fundamentals.mdx
- **[S13]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-wonder-planner/data/input.xml` (lines 1–12)
- **[S14]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-starter-mod/README.md` (lines 14–20)
- **[S15]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-settler-lens/README.md` (lines 35–40)
- **[S16]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-wonder-planner/README.md` (lines 25–30)
- **[S17]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-wonder-screen/code/subsystem-dock-decorator.js` (lines 1–55)
- **[S18]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-wonder-planner/ui/input/wonder-planner-hotkey-manager.js` (lines 1–33)
- **[S19]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-settler-lens/data/input.xml` (lines 1–12)
- **[S20]** `/Volumes/OWC-Envoy-Ultra/Projects/copilot-worktrees/civ7-mods/bigwest60-sturdy-robot/mods/bigwests-wonder-planner/BigWest's Wonder Planner.modinfo` (lines 1–50)
- **[S21]** https://steamcommunity.com/workshop/about/?appid=1295660
- **[S22]** https://steamcommunity.com/workshop/browse/?appid=1295660
- **[S23]** https://github.com/izica/civ7-modding-tools
- **[S24]** https://civmods.com/
- **[S25]** https://modiki.civfanatics.com/index.php?title=Main_Page

