# BigWest's Starter Mod

Minimal Civilization VII UI mod scaffold.

## What it does

- Loads one UI script at game scope.
- Writes a console message when the UI script loads.
- Registers starter localization rows.
- Does not change gameplay rules or saved games.

## Testing

1. Run `scripts/install-mod.sh bigwests-starter-mod`.
2. Restart Civilization VII fully after copying or after any `.modinfo` change.
3. Enable `BigWest's Starter Mod` in Add-Ons.
4. Start or load a game and check the UI console for `[BigWest's Starter Mod] loaded`.

For faster UI iteration, set `UIFileWatcher 1`, `UIDebugger 1`, and `EnableTuner 1` in `AppOptions.txt`.
