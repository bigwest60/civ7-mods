# BigWest's Wonder Planner

UI-only Civilization VII mod for selected-city wonder placement planning.

## What it does

- Adds a wonder/radius medallion toggle button in the in-game subsystem dock.
- `Ctrl+W` also toggles the planner through a registered Civ VII input action.
- Uses the city under the cursor when available, with selected-city fallback.
- If a city selection is unavailable (for example while city detail UI is open), it will follow the hovered city under the cursor.
- Draws the city's full three-tile radius.
- Queries Civ VII's own city build operation for currently buildable wonders.
- Highlights legal wonder plots and ranks them by lowest opportunity cost.
- Shows a combined no-conflict placement plan so buildable wonders do not all claim the same tile when alternatives exist.
- Provides `Plan`, `Plots`, and `Built` panel tabs.
- Click a ranked wonder or plot alternative to pin that placement preview; click it again to unpin.
- Shows existing wonders detected from visible constructibles in the city radius, plus warnings and a diagnostic line.

## Notes

This first version intentionally does not evaluate locked, future-age, or hypothetical-settlement wonders. It only ranks legal plots that Civilization VII already reports for the selected city.

## Testing

1. Copy `mods/bigwests-wonder-planner` to the Civilization VII user Mods folder.
2. Restart Civilization VII fully after copying or after any `.modinfo` change.
3. Enable `BigWest's Wonder Planner` in Add-Ons.
4. Start or load a game, select or hover one of your cities, and press `Ctrl+W` or click the planner dock button.

For faster UI iteration, set `UIFileWatcher 1`, `UIDebugger 1`, and `EnableTuner 1` in `AppOptions.txt`.
