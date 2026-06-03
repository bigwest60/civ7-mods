# BigWest's Settler Lens

Civilization VII UI-only mod for scoring possible settlement sites.

## What it does

- Adds an `SL` toggle button in the in-game toolbar.
- `Ctrl+S` also toggles the lens through a registered Civ VII input action.
- Scores the hovered settlement site from 0-100 with decision-oriented caps for constraints that should prevent a Strong verdict.
- Color-codes the verdict score: green for Strong, gold for Good, orange for Mixed, and red for Weak.
- Highlights the three-tile radius around the hovered plot.
- Shows existing visible settlement radii for overlap planning.
- Displays strengths, warnings, resources, current yields, hidden tiles, and overlap.

## Scoring

The score starts from a neutral baseline, then uses a visible breakdown in the panel. The final number is capped when a warning should limit the settlement decision:

- Early food and production weight first-ring tiles more heavily than outer-ring tiles.
- Luxury, strategic, and treasure resources are worth more than bonus resources.
- Fresh water, river, oasis, coast, and lake evidence improve the score; no visible water evidence caps the site below Strong.
- Hill and rough-terrain signals add a small production-potential bonus.
- Low land capacity is penalized and caps the maximum score; 12-15 land tiles cannot rate as Strong even with excellent yields.
- Water or invalid center tiles are heavily capped even if the surrounding yields look good.
- The center tile overlay follows the in-game suitability legend: red for blocked, light gray for settleable without fresh water, and green for fresh water.
- Center overlap and high radius overlap are penalized separately.
- Heavy overlap with existing settlement radii caps the maximum score because those tiles are not available for the new settlement.
- Hidden tiles reduce confidence; medium and low confidence also cap the maximum score.
- Cap rows in the breakdown, such as `Land capacity cap: max 74`, explain why bonuses did not push the verdict higher.

The panel shows `Strong Site`, `Good Site`, `Mixed Site`, or `Weak Site`, plus `High`, `Medium`, or `Low` confidence.

## Testing

1. Run `scripts/install-mod.sh bigwests-settler-lens`.
2. Restart Civilization VII fully after copying or after any `.modinfo` change.
3. Enable `BigWest's Settler Lens` in Add-Ons.
4. Start or load a game, click the Settler Lens dock button or press `Ctrl+S`, then hover possible city sites.

For faster UI iteration, set `UIFileWatcher 1`, `UIDebugger 1`, and `EnableTuner 1` in `AppOptions.txt`.
