# BigWest's Victory Watch

A UI-only Exploration and Modern Age advisor for deciding **which rival path to disrupt and where to act**. Exploration mode monitors Legacy Paths; Modern mode uses the installed Civilization VII **1.4+ countdown victory system**. It does not change rules, issue orders, or affect saved games.

## Using it

1. Install with `scripts/install-mod.sh bigwests-victory-watch`.
2. Fully restart Civilization VII and enable **BigWest's Victory Watch** in Add-Ons.
3. Load an Exploration or Modern Age game and click the **Victory Watch** military-victory icon in the subsystem dock. Hover for its name. The mode follows the current age automatically, including existing saves.
4. Choose **My goal** (Scientific by default). This changes your race comparison, not which rival paths are monitored.
5. Read the most urgent rival/path first, then use **Locate on map** to close the advisor and center the camera on a verified target. No attack is issued.

### Exploration mode

Exploration tracks **Legacy Path progress**, not a Modern victory countdown. It reads enabled paths, scores, final-path completion, and milestone thresholds from the current game. Each met rival gets all enabled paths; teammates, minor powers, and unmet rivals remain excluded.

| Legacy Path | Progress being monitored | Concrete disruption |
| --- | --- | --- |
| Enlightenment / Scientific | Qualifying non-City-Center districts (40+ total yield in stock rules) | Inspect district yields, use **Sabotage Specialist Morale** against an eligible visible settlement, or disrupt a manually verified high-yield site during legal war. Hinder Research only slows supporting development. |
| Toshakhana / Cultural | Displayed Relics | Inspect visible Temples and other Relic-slot buildings; contest a confirmed site if war is permitted. Relics can move. Hinder Civic Study does not destroy Relics, and Missionaries do not delete existing Relics. |
| Treasure Fleet / Economic | Delivered Treasure Fleet Points | Scout and intercept visible Convoys during war, pillage verified Treasure Resource improvements, or use wartime **Steal Riches** against a visible eligible settlement. Previously delivered points remain. |
| Non Sufficit Orbis / Military | Settlement points under the current path rules | Inspect Distant Lands, conquest status, and religion; consider **Convert Population**, defense, capture, or liberation. Mongolia has different conquest rules; no settlement value is invented. |

The priority brief expands to seven lettered, click-by-click steps: read the milestone, inspect the scoring asset, intervene, review espionage, apply supporting sanctions, advance your selected Legacy Path, and recheck after scoring events. Mission availability, Influence quotes, city eligibility, and war checks use the same live Diplomacy adapter as Modern mode. Only age-relevant actions appear; Modern space sabotage, Artifact missions, factories, GDP, and Launch Pad advice are not substituted for Exploration mechanics.

**Already-earned milestone rewards cannot be revoked.** A completed Legacy Path stays labeled completed even if its current score falls and receives no attack plan. For unfinished paths, the "next score threshold" means the next threshold above the current score, not proof that its reward has never been earned. Per-rival partial milestone reward history is not exposed by this adapter. Paths near their next score threshold rank first (75% through the interval is an advisory heuristic), then by fraction of the final threshold. This is not a prediction of when the age ends or an AI intent detector. Increasing your score does **not** raise their fixed thresholds.

City entries are **inspection candidates**, not verified scoring contributions. Visible structures do not establish hidden Relics, district yields, Distant Lands status, or convoy routes. No hidden unit positions are read. City-target missions can use currently visible candidates confirmed eligible by Diplomacy. Unknown/blocked missions and war restrictions are shown explicitly; no orders are issued.

The Legacy Path rules can be inspected in your advisor's quest details; age rankings, when available, provide another native reference. **Open Victories** is offered only in Modern mode because the installed native Victories screen does not provide the Legacy Path comparison used here. Antiquity remains unsupported. If the ruleset exposes no enabled Exploration Legacy Paths or lacks their APIs, the panel says so instead of inventing progress or using Modern counters. On entering Modern, the panel switches back to countdowns and Modern targets automatically.

### Modern action plans

The priority operation identifies the highest-priority preventable rival/path and shows a three-part brief: the primary counter, supporting pressure to apply in parallel, and the condition that proves a stop. **Full action plan** expands seven ordered steps. Each step has a lettered **Do this:** click path using the game's own screen, tab, heading, and button names with live numbers (scores, Influence costs, preparation turns), a short **Why:**, and a **Check for success**:

1. Confirm the deadline in the Victories screen (**Open Victories** → path tab → rival's score, countdown, and requirement).
2. Find their key cities (scout until visible, then Refresh; or inspect the verified target with **Locate target**).
3. Execute the primary counter: a named espionage/sanction row in Diplomacy → Diplomatic Actions (with Target → Confirm for city missions), or a capture/pillage order with Declare War steps when war is permitted.
4. Add a spy mission in parallel (or "Already covered in step 3").
5. Apply a sanction and stop voluntarily helping the rival.
6. Raise your own score on their path, listing the native scoring sources (e.g. 12 Tourism per Wonder).
7. End Turn, Refresh, re-check the Victories screen, and start Counter Spy to protect your finish.

Scores use native units (Innovation, Tourism, GDP, Dominion). Military Infiltration only grants Commander vision, so it appears as an optional recon line and is never the primary counter.

It shows the rival's current score margin, not a guaranteed amount an attack removes. Already-awarded victories are excluded from planning. Multiple scientific launch pads are treated as multiple objectives: disabling only the first is not sufficient.

Each compact rival row includes a first-target summary, a locate button when available, **Open Victories**, **Open diplomacy**, and **Plan & evidence** to reveal its own steps, live options, all verified targets, prerequisites, and caveats. Disclosure state survives refresh. The top plan does not switch to an easier, less urgent rival merely because the urgent rival has no scouted target.

Goal and action controls retain native game input handling, with content-sized, single-line captions. The selected goal is filled gold; leader names, civilization/path labels, and urgency indicators have separate visual hierarchy. Controls wrap as a group on narrower screens rather than squeezing their labels.

These are evidence-based strategic plans, not unit-by-unit combat orders: travel time, force requirements, siege odds, and hidden attack destinations are not available. Economic growth disruption is explicitly not presented as a guaranteed stop to an active countdown.

### Espionage, sanctions, and war

The planner reads the game's target-specific diplomacy UI data, rather than assuming missions are unlocked or affordable. Options show initiation availability, native failure reasons, the target-specific listed Influence cost, and estimated espionage preparation ranges at the current game speed. Ongoing missions distinguish preparation from the active-effect stage when that information is available. Unknown costs and phases stay explicitly unverified.

Missions whose earliest effect is after the countdown are marked too late. A range that touches or crosses the deadline is unsafe because of uncertainty and turn order. An action's active duration is **not** treated as its preparation time. Only your own ongoing operations are examined; hidden enemy espionage is not exposed. City-target mission entries are matched to currently visible, relevant city IDs without reading hidden names or plots.

| Opponent's path | Espionage considered | Sanctions considered | Important limit |
| --- | --- | --- | --- |
| Scientific | Sabotage Space Program; Steal Technological Advancement | Hinder Research | Slower construction/research does not disable a completed launch pad. The installed space-sabotage effect also references the legacy satellite project, not an assumed new rocket penalty. |
| Cultural | Spread Rumors of Fake Artifacts; Steal Government Secrets | Hinder Civic Study; Hinder Morale | Suppressed artifact yields and lower Culture/Happiness do not erase carried-over artifact or celebration VP. |
| Economic | Sabotage Shipping against a verified, eligible logistics city | Hinder Finances | Damaged logistics and lower Gold income do not rewind accumulated economic points. |
| Military | Military Sabotage; Infiltrate Enemy Positions when already at war | Hinder Military Production | Combat advantages and slower reinforcements do not remove settlement VP by themselves. |

Ideological Revolt, Military Infiltration, and defensive Counter Spy are also evaluated. Revolt cannot guarantee which buildings are damaged; infiltration grants commander vision, not omniscience. No automatic launch-pad hit, city capture, or invented global embargo is promised.

War recommendations distinguish **already at war**, **declaration permitted**, **blocked**, and **unverified**. Plans call for checking access, war support, hostile allies, siege capacity, and whether the objective can be reached before the deadline. Partner support is conditional, not a prediction of AI cooperation. The score-competition step uses your score on the **opponent's victory path**, separately from your selected personal goal. Stock scientific victories use a fixed score goal, so increasing your own Science is not presented as raising their threshold.

**Open diplomacy** opens the native leader interface and **Open Victories** opens the native Victories screen, both for manual review. It does not select a mission, pay Influence, declare war, or issue orders. Availability and target ownership must be checked again before acting. Upkeep, discovery penalties, target cancellation/rejection, counter-spies, and travel time can defeat a plan; no lifetime Influence budget or guaranteed rescue is fabricated.

The panel refreshes when opened, on relevant victory/map events while open, and with **Refresh**. It monitors all enabled scientific, cultural, economic, and military paths for each met, living major rival. Teammates and unmet civilizations are excluded.

## What the recommendations mean

| Rival path | Specific targets | Intended disruption |
| --- | --- | --- |
| Scientific | Visible launch pads, with damage status | Disable **every** undamaged launch pad to break the science countdown prerequisite. Other pads may exist beyond sight. |
| Cultural | Visible cities with wonders linked to the rival's actual victory-scoring entries | Contest scoring wonder ownership. Linked VP is not a guaranteed loss; historical great-work and celebration points must not be treated as museum loot that disappears on capture. |
| Economic | Visible factories, rail stations, and ports grouped by city | Slow future scoring and logistics. Already-earned economic points are not rolled back. No fabricated city GDP or guaranteed stop is shown. |
| Military | Visible settlements linked to actual settlement-scoring entries | Capture or liberate high-value holdings to contest dominance; ideology and ownership affect the outcome. |

Scouting is respected. Rival identities/progress require diplomatic contact. City centers **and infrastructure tiles must be currently visible** to substantiate targets: revealed-but-fogged tiles are not inspected for live ownership, new buildings, or damage. Unknown targets are explicitly flagged. Enemy production queues, hidden units, and undiscovered city names/coordinates are never displayed.

Active countdowns rank first (shortest time remaining first), followed by dominant-but-prerequisite-blocked paths, paths at or above 75% of the **current** threshold, and other paths. Already-awarded victories are labeled separately and receive no attack recommendations. The 75% boundary is an advisory heuristic, not a game rule. Thresholds and countdown lengths come from the game, not hard-coded legacy milestone values.

The selected-goal comparison uses only currently running countdowns, not speculative turns-to-win. A matching countdown is not a promise about turn-order outcomes. Rankings do not estimate army strength, travel time, siege difficulty, diplomatic consequences, AI intent, or guarantee that any attack ensures your victory. Recheck the native victory screen after acting: dominance thresholds can move.

## Compatibility and limitations

- Earlier World's Fair / World Bank / Operation Ivy Modern victory rules are **not supported**. An explicit compatibility error is shown rather than applying incorrect modern advice. Exploration Legacy Path tracking is independent of the Modern countdown APIs.
- Gameplay overhaul mods can change prerequisites or scoring effects. Public progress is read dynamically, but the disruption explanations target stock 1.4+ rules.
- English interface; the title and dock tooltip use localization SQL. Game-provided civilization, city, wonder, and prerequisite names use the game's locale.
- API failures produce a visible warning and a `bigwests-victory-watch` entry in the UI log, not a reassuring zero score.
- This package is standalone and does not require other BigWest mods.

## Validation

Run the dependency-free model and game-adapter tests:

```sh
node --experimental-default-type=module --test mods/bigwests-victory-watch/tests/*.test.mjs
```

In game, verify the dock icon, opening/closing and scrolling, each goal selection, and map navigation. In Exploration, compare scores and thresholds with Legacy Path quest details and age rankings where available; check city-target espionage, earned-path completion, blocked war, and the transition to Modern. In Modern, compare rival scores, current thresholds, prerequisites, and remaining countdown turns with the native victory screen. Confirm unseen and fogged cities never appear as targets, and that pillaging/repairing a visible launch pad updates its status. Check active, blocked, awarded, disabled-path, unsupported-age, and missing-data states.

Automated checks cannot establish in-game rendering or live API behavior; those still require loading a game.

The UI uses legacy-compatible child removal: Civ VII's embedded browser does not support `Element.replaceChildren()`. The UI harness deliberately omits that API to catch regressions that otherwise leave the panel blank.

Mechanics were checked against the installed `base-standard` and `age-modern` modules' `diplomacy-actions.xml`, `diplomacy-gameeffects.xml`, `DiplomacyText.xml`, and `base-standard/data/victories*.xml`. The adapter follows native `diplomacy-manager.js` project queries and `panel-diplomacy-actions.js` target-cost and espionage-stage calculations. Gameplay-overhaul mods can change effect semantics even when the live availability query still works.

Exploration integration follows `victory-manager.js` / `panel-age-rankings.js` (`LegacyPaths.getScore` and enabled path hashes), `screen-endgame.js` (`getCompletedLegacyPaths`), and `age-exploration/data/gameplay.xml`, `victories.xml`, and `diplomacy-*.xml`. Thresholds are not hard-coded into the adapter; strategic explanations describe stock Exploration rules.
