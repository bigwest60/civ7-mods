# BigWest Map Tack Optimizer

UI-only Civ VII helper for planning a city footprint with Detailed Map Tacks.

## What it does

- Adds a quick city-radius planning panel with Ctrl+T.
- Pins the clicked plot as the city-center candidate.
- Highlights the 3-tile city radius, which is 7 tiles wide through the center.
- Evaluates every visible buildable-looking plot inside that radius.
- Considers Detailed Map Tacks' specific building, wonder, and improvement tacks for each plot.
- Places the highest-yield valid pair when more than two tacks could fit on a tile, including common improvements.
- City-wide selection searches valid one/two-tack tile combos so second-best locations can win when they produce more total yield.

## Usage

1. Enable Detailed Map Tacks and BigWest Map Tack Optimizer.
2. Press Ctrl+T.
3. Click the intended city-center plot to pin the highlighted radius.
4. Click Place DMT Tacks.

## Notes

- The pinned center is only a planning point; no city-center DMT tack is required or placed.
- The popup groups selected tacks by tile and shows the final combo for each planned plot.
- Automatic tacks prefer the highest-yield specific Detailed Map Tacks entries for buildings, wonders, and improvements.
- Generic and special placeholder tacks are not selected; empty slots stay empty when no real constructible tack is suitable.
- Specific tacks gated by unfinished progression nodes are filtered out until unlocked.
- Available specific tacks are recalculated on each analysis so newly unlocked constructibles appear and stale locked options drop out.
- Locked city-state unique improvements are filtered out unless their trait is active.
- Inactive-trait wonders are filtered out the same way inactive unique buildings and improvements are filtered.
- Building and wonder tack types are selected at most once per planned city; repeatable improvements can appear on multiple tiles.
- Resource adjacency bonuses are included when ranking city-unique buildings like Libraries.
- Planned district, quarter, and adjacent-building bonuses are included in a second scoring pass.
- Wonders get credit for the adjacent yield they unlock on nearby planned tacks, not only their own base yield.
- Each tile gets at most two tacks, matching Detailed Map Tacks' per-plot limit.
- Existing tacks are replaced inside the planned radius when they block a higher-yield recommendation; matching optimal tacks are kept.
- Existing DMT tacks are ignored while previewing candidates so better real constructibles can replace them.
- The Place button writes each planned tile as a final DMT tack set, so the map should match the panel.
- Final DMT records are built while DMT temporarily sees the whole selected plan, so placed yield details reflect planned adjacencies.
