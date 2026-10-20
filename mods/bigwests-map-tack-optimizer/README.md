# BigWest Map Tack Optimizer

Current build: 1.2.270-unique-quarter-consolidation

UI-only Civ VII helper for planning a city footprint with Detailed Map Tacks.

## What it does

- Adds a quick city-radius planning panel with Ctrl+T.
- Pins the clicked plot as the city-center candidate.
- Highlights the 3-tile city radius, which is 7 tiles wide through the center.
- Evaluates every visible buildable-looking plot inside that radius.
- Considers Detailed Map Tacks' specific building, wonder, and improvement tacks for each plot.
- Places the highest-yield valid pair when more than two tacks could fit on a tile, including common improvements.
- City-wide selection searches valid one/two-tack tile combos so second-best locations can win when they produce more total yield.
- Shows a visible Thinking activity strip with Queued/Running phase text, throttled elapsed-time updates, active focus weights, and lightweight workload scope before the optimizer recomputes a pinned-center plan; it yields one paint frame before synchronous analysis starts, reports concise timing/cutoff status, and reuses a cached plan when the center/focus/game context has not changed.
- The planner status line includes the running build version when loaded/enabled/disabled, making startup/mount failures easier to distinguish from hotkey or panel-state problems.
- Full optimization waits until a center is pinned; hover movement only previews the target/radius so ordinary map movement does not keep launching city-wide searches.
- Cached plans include a lightweight fingerprint of existing tacks inside the shown radius, so manual tack changes invalidate stale optimizer output.
- Cached-plan fingerprinting reuses the already-shown radius when possible, avoiding extra radius scans during normal preview refreshes.
- The radius DMT tack fingerprint used by the analysis cache key is memoized per center/radius and cleared on analysis invalidation, reducing repeated radius tack scans while queued/running analysis compares cache keys; Apply-button readiness also uses a short-lived cache while the actual Apply guard still rechecks before placement.
- Radius plot index-to-location resolution is also cached for the active center/radius, reducing repeated map-location lookups during fingerprinting and analysis readiness checks without changing optimizer scoring.
- Static adjacency potential scoring is cached with an active-focus key and bounded cache size, avoiding repeated terrain/resource adjacency walks without reusing stale focus-weighted scores.
- Checklist and prime-adjacency feature-count caches are now bounded and cleared on analysis invalidation, reducing repeated neighbor scans for adjacency/focus reasoning without unbounded cache growth.
- Buildable-neighbor counts used by wonder anchor and weak-anchor scoring are now bounded and cleared on analysis invalidation, reducing repeated wonder-anchor neighbor scans without changing placement rules.
- Selected-plan yield totals are cached for the rendered plan and cleared on analysis invalidation, reducing repeated aggregation across status, focus audit, weighted score, and row rendering without changing scoring output.
- Final full-plan refinement now computes city-wide scoring adjustments in one grouped pass, reducing repeated plan walks while preserving the same yield, adjacency, specialist, focus, warehouse, and prime-rural scoring terms.
- Uses explicit Civ VII victory-condition yield weights as the base scoring layer for Balanced, Military, Culture, Economic, and Scientific focus modes.
- Exact focus base weights: Balanced averages all victory columns at P26.25/G20/F15/S13.75/C12.5/H12.5/I5; Military P30/G25/F15/S15/C5/H10/I5; Culture P25/G10/F10/S5/C30/H20/I5; Economic P20/G35/F20/S5/C10/H10/I5; Scientific P30/G10/F15/S30/C5/H10/I5.
- Raw victory weights drive base yield score; focus multipliers are normalized against a 15-point baseline so adjacency, wonder, reservation, rural-fill, and context modifiers remain proportional instead of exploding from the raw 30/35 weights.
- Balanced mode now uses the average of the four victory-condition weight columns for its base yield score while keeping neutral focus penalties, alignment, pruning, and class/category behavior.
- The focus summary row, weighted audit, scoring helpers, and focus profile yield multipliers all read from one victory-weight table, avoiding drift between what the panel explains and how the optimizer ranks plans.
- The panel audit and Thinking strip expose compact active focus weights, for example P30/G25/F15, so the displayed plan can be checked against the selected victory objective while optimization is running and after it renders.

## Usage

1. Enable Detailed Map Tacks and BigWest Map Tack Optimizer.
2. Press Ctrl+T.
3. Choose a victory focus if you want something other than Balanced.
4. Click the intended city-center plot to pin the highlighted radius.
5. Click Apply Radius Plan.

## Notes

- The pinned center is only a planning point; no city-center DMT tack is required or placed.
- Apply shows an Applying state, cleans stale radius tacks and places planned tiles in small UI-yielding chunks with progress text, clears stale optimizer-owned tacks from unselected radius tiles, and cancels if the pinned center or shown plan changes before placement finishes; Replace Radius Plan also clears optimizer-relevant candidate tack types from unselected radius tiles before placing the shown plan.
- Map/DMT refresh invalidations are ignored while Apply is actively writing tacks, preventing placement-triggered refresh churn from dirtying the displayed plan mid-apply.
- Map, DMT, and progression refresh events stay idle while the planner panel is closed, so an applied plan does not keep invalidating optimizer state in the background until the user reopens the planner.
- After a successful Apply, the disabled status preserves the placed-tack summary and confirms the planner closed, so completion is visible even after the panel auto-closes.
- The MT button tooltip also preserves the last successful Apply summary after auto-close, so the confirmation remains available even if the panel is hidden while disabled.
- Apply and Replace are guarded as single-shot placement actions so rapid duplicate clicks cannot re-enter placement while DMT tacks are being written.
- Apply and Replace are disabled while the optimizer is analyzing, so stale or incomplete plans cannot be placed before the shown plan is ready.
- Apply also verifies the shown plan still matches the pinned center and current radius/cache fingerprint; stale plans queue a fresh analysis instead of placing old tacks.
- The Apply button uses the same current-radius readiness check as the actual Apply guard; stale, mismatched, or missing rendered plans show an enabled Build/Refresh Plan action before Apply can place tacks. Button redraws reuse a short-lived readiness cache so ordinary UI refreshes do not repeatedly rescan the radius fingerprint.
- City Center and Palace marker tacks are stripped from the radius plan and cleaned from older optimizer output.
- The popup groups selected tacks by tile and shows the final combo for each planned plot.
- The plan list includes a compact placement summary row before Apply, showing building/wonder/improvement counts, planned tile count, specialist-ready districts, wonder anchors, weighted score, and active focus.
- Planned rows are ranked by optimizer score first, with distance from center used only as a tie-breaker, so row numbers reflect plan value rather than proximity.
- Each planned row includes compact reason tags such as primary, secondary, adjacency, specialist-ready, wonder anchor, resource rural, or defense.
- Plan rows now add explicit audit tags such as high yield, adjacency win, focus aligned, wonder anchor, wonder adjacency, weak wonder anchor, and prime rural so the row explains why it won.
- Row audit tags are prioritized so warnings such as weak wonder anchor and off-focus placement are not hidden behind generic high-yield or focus tags.
- Each planned row also shows a weighted focus score (wscore) for its yields, making high-ranking tiles easier to audit against the selected victory focus.
- Row rendering reuses one yield total map for the yield summary and wscore text, shared yield-detail flattening avoids duplicate nested yield walks, and refresh reuses selected-plan grouping/counts for placement summaries, status, list rendering, and logging.
- Automatic tacks prefer the highest-yield specific Detailed Map Tacks entries for buildings, wonders, and improvements.
- The Focus buttons bias the same optimizer toward Balanced, Economic, Scientific, Military, or Culture plans.
- Focused scoring starts from weighted yield value, then layers placement modifiers for building adjacency, wonder adjacency, resources, specialist potential, future tile reservation, strategic location, and blocked high-value future placements.
- Victory-specific strategic placement is a separate modifier layer: Military rewards logistics, defense, and strategic resources; Culture rewards wonder/unique/celebration support; Economic rewards trade, warehouse, coast/river, resource, and convoy support; Scientific rewards science infrastructure, resources, specialists, projects, and launch planning.
- The named placement formula layer keeps base yield scoring separate from district/placement modifiers, matching `finalPlacementScore = baseYieldScore + districtAdjacencyScore + specialistPotentialScore + victorySynergyScore + uniqueInfrastructureScore + wonderHubScore + resourceSynergyScore + futureTileReservationScore - blockedFuturePlacementPenalty - wastedPremiumTilePenalty`.
- District pair discipline, specialist-ready district value, and per-tile wonder hub anchoring are now surfaced in the named formula breakdown instead of living only inside the urban adjustment helper.
- Resource-on-tile improvement value, resource-adjacency fallback value, and resource-aware building/improvement signals now feed the named `resourceSynergyScore` formula layer.
- Static single-building adjacency remains in the candidate base score to avoid double-counting; `districtAdjacencyScore` represents the additional district-pair/checklist placement layer on top of that base candidate score.
- The audit row now includes a compact `formula` segment that totals the named placement layers for the selected plan: adjacency, specialist, victory, unique infrastructure, wonder hub, resource synergy, future reservation, blocked future, and wasted premium penalties.
- Formula audit additive layers now preserve signed values, so off-focus or mixed-pair district penalties are visible instead of being dropped from the displayed formula summary.
- Ordinary rural filler now receives blocked-future-placement and wasted-premium-tile penalties through that same formula layer, protecting future wonder, specialist, resource, and adjacency hubs.
- Unique buildings, unique quarters, and unique improvements now receive a separate `uniqueInfrastructureScore` placement layer that can override ordinary generic placement priorities when the unique has victory, adjacency, quarter, terrain, resource, wonder, or specialist value.
- Unique-specific adjacency or placement requirements now add an override score when the selected tile matches those conditions, and strong unique infrastructure can soften generic unique-improvement reserve penalties instead of being rejected by the ordinary model.
- Explicit unique placement signals now get direct tile-feature match scoring for resources, coast/rivers, mountains/natural wonders, wonder hubs, specialists, and generic adjacency/terrain requirements, with unmatched special signals feeding the existing `reqMiss-` penalty.
- Matched explicit unique-placement rules now show as `place+` in the unique audit row and `unique placement` in planned-row tags, making special-rule overrides visible before Apply.
- Explicit unique-placement feature matching now maps mountain/natural-wonder, coast/river/navigable-water, resource/strategic-resource, and wonder keywords onto the actual checklist feature buckets used by the scorer.
- Future unique-infrastructure preservation now lives in the formula layer: matching unique infrastructure gets futureTileReservationScore, while generic placements on future unique-infrastructure tiles receive blockedFuturePlacementPenalty.
- Future unique-infrastructure preservation now evaluates unique buildings and unique-quarter candidates with explicit placement/quarter signals, not only unique improvements.
- Future unique-infrastructure reservation now mirrors the planner candidate model by allowing provisional unique buildings and unique-quarter members with yield or quarter signals to reserve tiles even when they fail single-tack isolation validation.
- The plan audit row now includes a compact `uniq` segment showing selected unique infrastructure count, unique score, requirement matches, future preservation value, and blocked-unique penalties.
- Unique infrastructure detection now considers trait, civilization, leader, requirement, and progression metadata, and unique quarters are scored at the pair/group level even when the individual building labels do not expose an obvious unique token.
- Candidate entries now carry source-table trait metadata from Buildings, Improvements, or Wonders, so unique infrastructure is detected even when the Constructibles row itself does not expose `TraitType`.
- Candidate entries now also carry progression metadata for trait, civilization, requirement-set, and node type signals, making progression-locked unique infrastructure visible to the existing unique scoring layer.
- Progression node type is now included in candidate search text, so node-specific unique, project, launch, military, cultural, economic, or scientific keywords can reach existing unique scoring.
- Candidate entries now carry source-row civilization, leader, requirement-id, requirement-set, and unlock-requirement metadata from Buildings, Improvements, and Wonders, improving unique detection beyond trait metadata alone.
- Unique infrastructure scoring now includes a capped unique-yield bonus derived from the selected victory weights, and the `uniq` audit segment reports that contribution as `yield+`.
- Unique infrastructure with a real requirement or adjacency match now receives bounded `override+` relief inside uniqueInfrastructureScore, offsetting generic placement penalties that would otherwise suppress a correctly placed unique building, quarter, or improvement.
- Unique infrastructure now receives a bounded synergy score for resource matches, prime terrain/adjacency, wonder-hub room, unique-quarter pairing, and specialist-ready unique building pairs; the audit reports this as `syn+`.
- Completed unique quarters now receive an explicit `uq+` formula-layer component, while obvious single-building unique-quarter fragments receive a bounded `uqSplit-` blocked-future penalty until paired correctly.
- Unique-quarter completion now also recognizes two paired buildings that share the same carried `uniqueQuarterType` metadata, even if DMT does not report the final quarter as a non-normal quarter yet.
- Carried `uniqueQuarterType` metadata is now populated from direct constructible fields, source building rows, and likely related unique-quarter mapping tables instead of only `Constructibles.UniqueQuarterType`.
- Victory-specific unique treatment is now a named `role+` component, separating Military, Culture, Economic, and Scientific unique priorities from generic unique yield, synergy, requirement, and override scoring.
- Culture focus now uses the actual `culture` focus id in the strategic-placement and unique-victory-role branches, so cultural unique infrastructure correctly receives Culture/Happiness/Tourism/Wonder/Celebration priority.
- Victory-role keyword coverage now directly includes the objective language for unit output/logistics, trade routes/factories/settlement growth, culture venues/tourism/celebrations, and scientific projects/launch support.
- Unique infrastructure with explicit special placement signals now receives a bounded `reqMiss-` penalty when the selected tile does not satisfy those signals, preventing raw yield or generic uniqueness from carrying a misplaced unique.
- Unique infrastructure candidates are now protected from city-search and pair-generation pruning, so unique buildings and unique-quarter pairs can reach the formula layer even when raw yield caps would normally drop them.
- Unique infrastructure definitions are now protected from the global specific-tack definition cap, with trait/civ/requirement metadata carried forward so unique scoring can recognize them before per-tile pruning starts.
- The audit row now reports `uniqPipe defs kept/protected cand selected`, making definition retention, per-tile candidate generation, and final unique selection visible in one compact diagnostic.
- Unique improvements now receive an extra bounded rural-fill priority term from uniqueInfrastructureScore, explicit requirement matches, future unique-tile reservation value, and the selected victory yield weights, so special rural uniques can win the fill step without adding another optimization pass.
- Victory weights follow the supplied priorities: Military favors production/gold/food/science; Culture favors culture/production/happiness; Economic favors gold/food/production; Scientific favors science/production/food; Influence is normalized across possible game yield ids for scoring and matching-yield accounting.
- A focus summary row shows the active focus's highest yield weights and preferred adjacency categories next to the current plan.
- Rural fill also respects the selected focus: primary-yield improvements are boosted, secondary-yield improvements get a smaller boost, and ordinary off-focus rural filler is demoted.
- Focused plans show urban and rural primary/secondary/off-focus counts in the status line, with class-specific reason tags such as focus wonder, support urban, and focus rural in planned rows.
- The panel status keeps the top line compact, while an audit row under the pinned center carries focus alignment, weighted yield, wonder, warehouse, specialist, quality, phase, and search details.
- The audit row now includes a compact driver signal that ranks the plan's strongest reasons across weighted yield, adjacency, wonder anchoring, focus alignment, and specialist-ready districts.
- A top-unselected alternatives row shows the strongest meaningful rejected candidate instances with readable labels, class/focus tags, plot locations, and scores, using an adaptive score floor to avoid low-value noise.
- The status line includes a concise verdict (strong, solid, mixed, or review) based on weighted focus alignment, specialist-ready districts, wonder anchors, off-focus leakage, and reserved prime tiles.
- The visible thinking timer is throttled to reduce DOM churn, appears only for pinned-center optimization, distinguishes queued analysis from the synchronous running-analysis phase, and labels the work as yield, adjacency, wonder, and focus optimization with scope details such as tile count, pair cap, state budget, and refinement cap.
- The Thinking workload scope now exposes Balanced versus focused mode, candidate cap, aligned-candidate cap, class cap, pair cap, option cap, dense threshold, state budget, and refinement cap before analysis starts.
- The Thinking strip now shows the optimizer phase pipeline before synchronous analysis starts: candidates, search, refinement, wonders, and rural fill.
- The Thinking strip now carries the last completed phase-timing breakdown into the next queued/running analysis message, so repeated delays show the prior slow stage immediately.
- After analysis finishes, the plan list keeps a compact analysis summary row with elapsed time, cache/full-search/fast-greedy/cutoff mode, candidate/planned workload counts, state budget, and phase timings, so long optimizer delays remain explainable after the Thinking strip clears.
- The main status line caps the completed analysis summary so delay/search feedback stays readable while the full analysis detail remains available in the plan audit row.
- Duplicate queued analysis requests for the same center/focus/cache key are coalesced, and stale queued work is dropped before expensive optimization starts.
- Specific tack definitions are cached per player/age/progression/focus and invalidated on focus changes, avoiding repeated Constructibles scans without reusing stale focused priorities.
- Slow uncached analyses report phase timing for candidate generation, initial search, iterative passes, full-plan improvement, wonder limiting, and rural fill.
- The status line reports compact plan quality and placement signals for specialist-ready districts, city-wide specialist-plan bonus, wonder anchors, off-focus urban leakage, ordinary rural fill on prime adjacency tiles, full-plan primeRural occupation cost, reserved prime tiles, class counts, planned tile count, weighted score, and active focus.
- The status line also reports how many two-building non-warehouse districts are specialist-ready, so long-term high-adjacency tiles are visible before applying the plan.
- The status line summarizes selected focus yields and primary/secondary alignment counts so focused plans are easier to audit in-game.
- The headline plan score and Apply confirmation now show both the internal plan score and the selected plan's weighted yield score, while full-plan refinement uses a scaled weighted-yield term so the final city plan prefers higher total output without overwhelming adjacency and wonder placement logic.
- Apply confirmation also preserves the active focus and plan verdict after auto-close, so the final status says which victory focus and quality outcome were actually placed.
- Focused plans also show a weighted-yield audit, such as weight good80% or weight mixed65%, so off-focus drift is visible before applying tacks.
- The status renderer reuses one selected-plan yield total map for focus yield text and weighted audit text, reducing repeated UI work during refresh.
- Economic focus boosts gold/food, coast and navigable-river adjacency, and rural economy.
- Scientific focus strongly boosts science/production and resource adjacency.
- Military focus strongly boosts production, resource adjacency, and border-defense value.
- Border-city defensive placement is focus-aware: Military gives exposed urban districts a stronger defensive bonus while peaceful focuses keep it modest.
- Focus profiles gate two-building district pairings, so a high raw-yield off-focus pair should not outrank a district that actually supports the selected victory plan.
- Focused full-plan scoring now includes a conservative city-wide focus-leakage penalty for off-focus buildings and wonders, and the audit row reports leak off/cost when the final plan keeps those off-focus urban picks.
- Focused plans apply stricter discipline to two-building urban pairs; Culture especially demotes science/production pairs unless they also support culture, happiness, or preferred adjacency.
- Culture focus strongly boosts culture/happiness, mountains, natural wonders, and wonder anchors while penalizing off-focus urban buildings.
- Generic and special placeholder tacks are not selected; empty slots stay empty when no real constructible tack is suitable.
- Future buildings and wonders remain planning candidates even when their tech/civic unlock is later; the planner is for city layout, not only the current build queue.
- Ageless, future-planning, and high-adjacency urban candidates get a small durability bonus so early plans reserve tiles that should still make sense after later-age overbuilding.
- Available specific tacks and dynamic unlock-status caches are recalculated when progression changes so diagnostics and future-plan scoring stay current.
- Wonder plans are capped by game age for practical availability: 2 in Antiquity, 3 in Exploration, and 4 in Modern.
- Wonder scoring now prefers current/unlocked wonders, treats near-unlock wonders as cheaper reservations, and charges distant speculative locked wonders unless their anchor value is strong enough to justify reserving the tile.
- Wonder anchor, outgoing-adjacency, practical-selection, and prime-tile reservation scores now scale by availability: current wonders get full anchor credit, near locks get partial credit, and far/future wonders must justify themselves with stronger surrounding value.
- Wonder plans report current, locked, future, and progression-distance wonder counts in the status line, including compact near/mid/far locked-wonder reservation signals and row tags.
- Wonder plans now audit actual adjacent planned urban districts with wAnchor anchored/total status and penalize isolated wonders that do not anchor at least two future districts.
- Wonder anchor scoring now distinguishes adjacent urban districts from adjacent rural-only tiles; rural-heavy surroundings add a small anchor penalty and show as ruralN in the wAnchor audit.
- Locked city-state unique improvements are filtered out unless their trait is active.
- Inactive-trait wonders are filtered out the same way inactive unique buildings and improvements are filtered.
- Building and wonder tack types are selected at most once per planned city; repeatable improvements can appear on multiple tiles.
- Resource adjacency bonuses are included when ranking city-unique buildings like Libraries.
- Planned district, quarter, and adjacent-building bonuses are included in a second scoring pass.
- Wonders get credit for the adjacent yield they unlock on nearby planned tacks, and focused plans give extra anchor credit only when nearby future buildings support that selected victory focus.
- Full-plan scoring rewards wonders that touch multiple planned building districts, charges weak wonders with too few adjacent planned districts, and adds extra cost for far-locked speculative wonder anchors.
- Wonder anchor scoring now treats two adjacent planned districts as merely usable, rewards three-plus as strong anchors, and penalizes one-or-zero-district wonders more sharply so raw wonder yield does not excuse isolated placement.
- Buildings are biased toward the checklist adjacency they actually want: science/production near resources, culture/happiness near mountains or natural wonders, food/gold near coast or navigable rivers, and all buildings near wonders.
- Planned district/constructible adjacency is now multiplied by the active victory focus, so adjacency created by the selected plan is worth more when it produces the yields that support the chosen objective; the audit row reports pAdj when this materially affects the plan.
- In focused plans, ordinary rural fill is penalized on prime tiles that have strong future urban or wonder candidates for the selected victory focus; unique improvements can still claim those tiles.
- Ordinary rural fill pays an additional preservation cost on high-prime tiles with strong urban or wonder alternatives, keeping better long-term adjacency anchors open.
- Final full-plan scoring also penalizes ordinary improvements that still occupy high-prime future district/wonder tiles, and the audit row reports primeRural group/prime/cost details.
- When that preservation prevents rural fill, the panel shows reserved-prime rows with locations and the strongest district/wonder alternatives that caused the reservation.
- City-wide search uses an adaptive state budget, a greedy-baseline cutoff, focus-aware capped per-tile pair generation, cached flattened yield details, yield weights, labels, tack label, dominant-yield, trait-source, progression-row, unlock-status, age-visibility, base-yield row, bounded focus-specific base-yield score lookups, and reused selected-plan UI aggregation, bounded analysis-scoped candidate validation, context-score, and planned-adjacency caching, reused outgoing-wonder influence scoring, adaptive full-plan improvement pass caps, capped refinement replacement options, and one grouped full-plan scoring pass for urban, specialist, focus-leakage, warehouse-prime, and prime-rural adjustments so dense maps do not keep exploring or revalidating low-value combinations after a strong focused plan has already been found.
- Full-plan refinement now skips replacement options identical to the tile's current selected tack set, avoiding no-op full-plan rescoring and reporting skipped no-op refinements in the phase audit.
- Full-plan refinement now passes the already-filtered rest-of-plan context into replacement scoring, avoiding repeated current-tile filtering during validation and DMT context scoring.
- Plan-context option scoring now includes the same set-level focus adjustment as isolation scoring, so focused pair selection remains consistent during context-aware search and refinement.
- Focused plans use a conservative fast-greedy acceptance path when the greedy plan is already within a tight optimistic bound on dense option sets, reducing delay without changing Balanced-mode exhaustive budgeting.
- When a focused plan is accepted by the fast-greedy bound, later full-plan refinement is capped to one pass and eight options per tile so the optimizer does not keep polishing an already high-confidence plan.
- Bounded city-wide search starts from a valid greedy best-per-tile plan, so an adaptive cutoff should not return a plan worse than the obvious local choices.
- Two-building urban districts are biased toward deliberate same-adjacency pairings; mixed pairings and warehouses on prime adjacency tiles are penalized.
- Warehouse plans report how many selected warehouses are supported by adjacent matching rural improvements, flag unsupported mismatched warehouse-adjacent rural fill, penalize ordinary mismatched rural fill next to food/production warehouses, and apply a full-plan whPrime penalty when warehouse-only districts consume prime adjacency tiles.
- Two-building districts with real checklist adjacency get an extra specialist-readiness bonus, so strong future specialist tiles are favored over short-term filler.
- City-wide full-plan scoring now adds a specialist-plan bonus for multiple specialist-ready districts, with extra credit for high-adjacency and focus-aligned district pairs; the audit row reports specPlan ready/high/focus/bonus details.
- Valid unique-improvement tiles are reserved for rural use before the search spends them on urban districts.
- Wonders are weighted as city anchors by rewarding placements with multiple buildable neighboring tiles.
- Wonder scoring now charges an explicit weak-anchor cost when a wonder has fewer than two buildable neighboring tiles, so high-yield wonders are less likely to land isolated on city edges.
- Each tile gets at most two tacks, matching Detailed Map Tacks' per-plot limit.
- Existing tacks are replaced inside the planned radius when they block a higher-yield recommendation; matching optimal tacks are kept.
- Existing DMT tacks are ignored while previewing candidates so better real constructibles can replace them.
- The Place button writes each planned tile as a final DMT tack set, so the map should match the panel.
- Final DMT records are built while DMT temporarily sees the whole selected plan, so placed yield details reflect planned adjacencies.

- Apply now requires the displayed plan cache key to match the current analysis cache and radius fingerprint; if no plan is shown yet, the button advertises Build Plan and queues the current pinned-center analysis instead of silently failing.
- Canceled, errored, or no-placement Apply attempts now invalidate the shown analysis so the next action refreshes the plan instead of reusing stale radius state.

- The status/list render path reuses selected tile grouping and wonder-anchor metrics from the same analysis pass instead of recomputing placement summaries during redraw.
- The selected-plan list row now reuses the same wonder-anchor metrics as the status/audit line, avoiding one more post-analysis plan walk during redraw.
- Focused victory modes now use a smaller city-search candidate pool while explicitly retaining top focus-aligned, per-class, wonder/context, and planned-adjacency candidates; Balanced keeps the full pool.
- Focused search budgets now tighten earlier on dense option sets and the audit row reports the active budget/mode even when the search finishes without a hard cutoff.

## 1.2.209-victory-yield-weights

- Makes the user-provided victory-condition yield table the authoritative base scoring layer for Military, Culture, Economic, and Scientific focus modes.
- Derives focus alignment from the same weights so candidate pruning, plan scoring, and panel audit text stay consistent.
- Balanced focus now uses the average of the four victory-condition columns while retaining adjacency, wonder, specialist, resource, and future-reservation modifiers.

## 1.2.210-influence-thinking

- Maps Civ VII diplomacy/influence yield tokens into the Influence row of the victory-condition scoring table, so Influence now receives the intended weight of 5 for every focus.
- Makes the thinking indicator explicitly show the optimization path: yield, adjacency, focus, wonders, and rural fill.

## 1.2.211-queued-thinking

- Shows the full optimization path while analysis is queued, not only while it is actively running, so a pinned center immediately reports that the planner is thinking.
- Speeds up the thinking pulse from 500ms to 250ms for clearer feedback during heavier city-radius searches.

## 1.2.212-unknown-yield-fallback

- Preserves legacy/base yield scoring for yields outside the explicit victory-condition table instead of treating them as zero.
- Keeps the supplied victory weights authoritative for Production, Gold, Food, Science, Culture, Happiness, and Influence while avoiding accidental suppression of other mod/game yield tokens.

## 1.2.213-weighted-focus-bonus

- Scales focus-placement bonuses by the actual victory-column yield weight instead of treating every aligned yield as equal.
- Keeps the existing adjacency, wonder, specialist, rural-reservation, and availability modifiers while making focus choices more faithful to the supplied victory weights.

## 1.2.214-focus-yield-driver

- Adds the strongest weighted yield driver to the focus audit text, making it easier to see what yield is actually carrying the selected victory plan.
- Keeps this as an audit-only change so optimizer search cost and placement runtime do not increase.

## 1.2.215-focus-aware-wonders

- Makes practical wonder selection more focus-aware by boosting wonders whose dominant yield matches the selected victory-column priorities.
- Penalizes off-focus wonders slightly in focused modes while preserving anchor-neighbor, availability, adjacency, and class-weight scoring.

## 1.2.216-weighted-adjacency

- Scales checklist terrain and wonder adjacency scores by the building yield's priority inside the selected victory focus.
- Makes specialist-ready district bonuses use the same weighted focus signal, so high-priority focus buildings get a stronger adjacency payoff without adding optimizer search cost.

## 1.2.217-refinement-timebox

- Adds a wall-clock timebox to the final full-plan refinement loop so the optimizer keeps core search quality but avoids spending too long on last-mile tile swaps.
- Reports a refinement cap in the phase audit text when the timebox is hit, making long planning behavior visible instead of feeling like a hang.

## 1.2.218-apply-frame-feedback

- Shows an immediate Applying/Replacing status with tack and tile counts when the radius plan button is pressed.
- Yields one UI frame before starting tack placement so the panel can paint feedback instead of appearing frozen or silently disappearing.

## 1.2.219-actionable-apply-counts

- Makes Apply feedback count only actionable radius tacks, excluding the pinned city-center marker that is intentionally not placed.
- Reports placed/expected tack counts in the completion summary so a partial or failed DMT write is easier to diagnose.

## 1.2.220-weighted-rural-focus

- Makes rural-improvement fill scoring use the same victory-weight priority signal as urban and wonder scoring.
- Primary-focus rural yields now get a larger nudge than lower-priority aligned yields, while off-focus ordinary improvements keep a penalty.

## 1.2.221-specialist-focus-weight

- Makes specialist-ready districts value focus-weighted adjacency more strongly, reflecting that specialists amplify the best future urban tiles.
- Adds the same focus-priority signal to full-plan specialist scoring without increasing search breadth or optimization passes.

## 1.2.222-durable-urban-tiles

- Rewards durable urban tiles that combine strong adjacency, two-building districts, focus alignment, and wonder-anchor potential.
- Improves age-transition and overbuild planning so early buildings favor tiles likely to remain strong later, without increasing optimizer search breadth.

## 1.2.223-focus-border-defense

- Makes exposed-border urban scoring use the selected focus priorities, so defensive districts are more attractive when their buildings support the active victory plan.
- Keeps this as a bounded scoring adjustment only; it does not add search breadth, analysis passes, or extra runtime work.

## 1.2.224-plan-reason-drivers

- Adds durable future-value tiles to the top-level plan driver audit, so the panel can show when overbuild/specialist durability is carrying the plan.
- Adds per-tile reason tags for durable tiles and focus-weighted adjacency, making the selected plan easier to interpret without changing search cost.

## 1.2.225-specialist-audit-consistency

- Updates specialist-plan audit scoring to match the newer focus-weighted specialist scoring path.
- Keeps this as a status/explainability consistency fix only; it does not add search breadth, analysis passes, or optimizer runtime.

## 1.2.226-cache-reuse-feedback

- Makes cached-plan reuse explicit in status and audit text, including that no new optimization was run.
- Helps distinguish immediate cached refreshes from actual planner thinking delays without changing scoring or runtime behavior.

## 1.2.227-thinking-timebox-scope

- Shows the refinement timebox in the thinking scope line, alongside candidate, pair, option, state, and refine-option limits.
- Adds refinement-cap status to completed analysis summaries so long plans explain whether the cap was active or hit.








## 1.2.288-ribbon-button-asset

- Replaces the docked MT text badge with a project-local Civ VII-style circular ribbon icon asset (`ui/bmt-ribbon-button.png`) embedded as a data URI for reliable Civ UI loading.

## 1.2.291-panel-ux
- Reworked the top-ribbon integration to follow Settler Lens/Wonder Planner: native `ssb__button` sizing/state layers with the map-tack image only as the inner emblem.

## 1.2.289-ribbon-button-fit
- Adjusted the generated ribbon icon wrapper to use the native dock control footprint, reducing spacing drift and scaling the icon to match adjacent buttons.

## 1.2.288-generated-ribbon-icon
- Replaced the dock ribbon `MT` text with a generated Civ-style circular map-tack icon embedded directly in the dock button.

## 1.2.287-dock-button-match

- Restyles the docked MT ribbon button as a full-size beveled circular control so it aligns visually with neighboring top-ribbon buttons instead of appearing as a small text badge.

## 1.2.286-wall-hard-veto

- Adds a wall hard-veto at candidate validation, final DMT tack creation, selected-plan cleanup, and Apply radius cleanup, so Ancient Walls cannot be selected and previously optimizer-authored wall tacks are removed on the next Apply.

## 1.2.285-no-ancient-walls

- Hard-excludes Ancient Walls and wall constructibles from planner candidates before scoring, even if DMT/game metadata does not mark the wall tack as slotless.

## 1.2.284-objective-first-yield

- Changes focused planning from generic total-yield maximization to objective-first scoring: the selected victory condition's primary yields dominate, then secondary yields, then adjacency/compactness/support modifiers.
- Culture focus now ranks Culture/tourism/happiness/wonder/unique infrastructure ahead of science/resource-adjacency districts unless those districts serve Culture's secondary priorities.
- Resource adjacency remains strong for Scientific, Military, and Economic plans, but is scaled down in Culture plans unless attached to primary/secondary Culture objectives.
- Rural improvements receive the same objective-first scoring layer, and future-district reservations now block only the single strongest reserved slot so legal improvement tiles are not silently left blank.

## 1.2.283-resource-adjacency-improvements

- Boosts adjacency-driven district placement so science/production buildings such as Library/Academy strongly prefer tiles adjacent to two or more resources.
- Raises checklist adjacency and matched-pair scoring so maximum-yield district sites beat merely compact sites when adjacency is materially better.
- Treats improvements as victory-relevant rural output: ordinary legal non-resource rural tiles are filled unless they are one of the few strongest future-district reservations.

## 1.2.282-victory-wonders-rural-fill

- Replaces the old age-only wonder cap with focus-aware limits: Cultural plans can keep substantially more legal, high-value wonder anchors because wonders/tourism are a Cultural Victory driver.
- Adds direct victory-objective scoring for wonders using culture/tourism, GDP/economy, science/innovation/launch, and military/dominion language.
- Rural fill now skips resource tiles and explicitly labels them as reserved rural resources, skips only the strongest future-district reservation slots, and fills the remaining legal non-resource rural tiles with the best valid improvements.

## 1.2.281-explicit-reservations
- Treats resource tiles as hard blockers for planned buildings, wonders, and improvements.
- Prevents compact-core district relocation from moving a district or unique-quarter pair onto a resource tile.
- Adds a final resource-veto cleanup so no generated tack remains on a resource even if an upstream candidate list incorrectly marks it as usable.

## 1.2.279-strong-core-districts
- Strengthens the compact-core district pass so valid radius-1 and radius-2 city-core plots are much harder to leave empty.
- Allows radius-2 district groups to move inward to radius-1 when the same building tacks are valid there.
- Raises the required adjacency advantage for far-out districts before they are allowed to beat a valid near-core district location.

## 1.2.278-compact-core-districts
- Adds a final compact-core district pass after district pairing, preferring empty radius-1/radius-2 plots around the pinned center for valid district groups.
- Relocates far-out district groups inward only when the exact same building tacks are valid on the target core tile and the score loss is not excessive.
- Keeps the planner from leaving a hollow city core while still allowing strong outer adjacency when it is clearly better.

## 1.2.277-canonical-unique-quarters
- Reads Civ VII's canonical `UniqueQuarters` table and its `BuildingType1` / `BuildingType2` pair columns instead of relying on guessed metadata table names.
- Populates unique-quarter metadata from the authoritative game row, so every civilization's two unique buildings are treated as one forced district pair.
- Fixes cases like Odeon + Parthenon being split into separate normal districts instead of sharing the same tile.

## 1.2.276-force-current-unique-building-district
- Treats the active player's two unique building candidates as the unique-district pair when explicit unique-quarter metadata is missing.
- Gives that pair mandatory same-tile priority during unique-quarter promotion and consolidation, preventing each unique building from being paired into separate normal districts.

## 1.2.275-generic-unique-building-pairs
- Removes the Greek-specific unique-quarter hardcode.
- Detects civ unique-building district pairs generically from current-player unique infrastructure metadata: unique-quarter type, trait, civ, leader, progression, and unique/trait requirement keys.
- Uses the generic pair key for unique-quarter promotion, consolidation, tile-cap selection, and scoring so any civ's two unique buildings can be planned as a single district tile when valid.

## 1.2.274-explicit-greek-unique-quarter
- Adds an explicit known unique-quarter pair for Greece: Odeon + Parthenon = Acropolis.
- Routes unique-quarter promotion, consolidation, tile-cap selection, and audit scoring through the known pair so the two Greek unique buildings are forced onto the same district tile when valid.

## 1.2.273-clean-applied-yield-status
- Cleans nested warning flags from optimizer-authored applied yield metadata so red exclamation badges are not carried over onto yield icons for future-plan tacks.
- Stops the post-apply refresh from recomputing immediate current-state yield details for future/contextual placements while preserving hard tile validity checks.

## 1.2.272-planner-valid-status
- Applies optimizer-authored tacks with planner-approved validity after hard tile checks pass, so future/plan-context buildings and wonders do not keep DMT's stale per-tack isolation warning icons.
- Keeps hard tile placement protection intact; water-only tacks are still rejected off water before the warning status is cleared.

## 1.2.271-final-district-application
- Promotes valid unique-quarter candidate pairs even when one partner was not originally selected, so unique-building districts resolve to two building tacks on one tile.
- Normalizes each final tile to a legal Civ VII constructible set before apply, preventing a wonder or improvement from silently consuming one of a district's two building slots.
- Applies building districts first and refreshes stored DMT validity after the full plan is written, so wonder adjacency warnings see the completed district context.

## 1.2.270-unique-quarter-consolidation

- Adds progression node type to candidate search text.
- Lets already-collected progression metadata participate in unique detection and victory-role keyword matching without changing score weights or search breadth.

## 1.2.265-source-row-metadata-detection

- Adds cached source-row metadata extraction for civilization, leader, requirement-id, requirement-set, unlock-requirement, and trait fields.
- Wires that metadata into candidate entries so unique-infrastructure detection can classify source-table-specific buildings, improvements, and wonders before scoring.

## 1.2.264-progression-metadata-detection

- Carries progression metadata into candidate entries, including trait, civilization, requirement-set, and node-type signals.
- Improves unique-infrastructure detection for progression-locked unique buildings, quarters, and improvements without adding another optimizer pass.

## 1.2.263-source-trait-metadata

- Carries source-table trait metadata from Buildings, Improvements, and Wonders into candidate entries.
- Improves unique-infrastructure detection for unique buildings/improvements/wonders whose trait lock is absent from the Constructibles row.

## 1.2.262-unique-quarter-related-metadata

- Expands unique-quarter metadata detection beyond `Constructibles.UniqueQuarterType` by checking source building rows and likely related unique-quarter mapping tables.
- Keeps the lookup cached per constructible so same-unique-quarter pair scoring can identify unique-quarter requirements without adding another optimizer pass.

## 1.2.261-formula-audit-signed-layers

- Keeps the `formula` audit visibility-only but preserves signed additive-layer values such as negative district-pair or off-focus placement pressure.
- Leaves explicit `block-` and `waste-` penalty displays as positive penalty amounts for readability.

## 1.2.260-formula-layer-audit

- Adds a compact `formula` audit segment for the selected plan, exposing totals for the named finalPlacementScore layers.
- Keeps this as a visibility-only change so uniqueInfrastructureScore and the other formula components can be audited without changing optimizer scoring.

## 1.2.259-unique-quarter-metadata-pairs

- Adds explicit same-`uniqueQuarterType` metadata-pair detection for unique-quarter completion scoring.
- Lets paired unique-quarter members receive `uq+` uniqueInfrastructureScore even when the DMT quarter type has not yet resolved to a non-normal quarter, while preserving the existing single-fragment `uqSplit-` penalty.

## 1.2.258-static-adjacency-formula-boundary

- Documents the formula boundary: static single-building adjacency stays in the candidate base score, while `districtAdjacencyScore` carries additional district-pair/checklist placement shaping.
- Adds matching source comments so future formula-layer changes do not double-count static adjacency while preserving the requested uniqueInfrastructureScore layer.

## 1.2.257-resource-synergy-layer

- Adds a bounded named `resourceSynergyScore` formula layer for resource-on-tile improvements, resource adjacency fallback scoring, resource-aware buildings, strategic resources, warehouses/factories, mines/quarries, and sea-resource/coastal economy signals.
- Moves the rural fill resource-tile bonus into the named formula layer so resource value is no longer hidden outside the documented placement formula.

## 1.2.256-named-formula-layer-scores

- Surfaces existing district-pair, specialist-ready, and per-tile wonder-anchor scoring in the named formula breakdown as `districtAdjacencyScore`, `specialistPotentialScore`, and `wonderHubScore`.
- Removes the duplicated local pair/wonder additions from urban adjustment so the intended urban score remains aligned while the documented formula fields are no longer zero placeholders.

## 1.2.255-provisional-unique-future-reservation

- Makes future unique-infrastructure reservation follow the same planning rule as candidate generation: unique buildings and unique-quarter members with yield or quarter signals can reserve future tiles even when a single tack fails isolation validation.
- Keeps actual placement validation unchanged; this only prevents generic placements from consuming likely future unique-building or unique-quarter tiles too early.

## 1.2.254-unique-infrastructure-future-scope

- Extends future unique-infrastructure preservation beyond unique improvements to include unique buildings and unique-quarter candidates with explicit placement or quarter signals.
- Generic placements on those future unique-infrastructure opportunity tiles now receive blocked-future cost, while matching unique infrastructure receives reservation credit.

## 1.2.253-unique-placement-feature-aliases

- Fixes explicit unique-placement feature matching so mountain/natural-wonder, coast/river/navigable-water, resource/strategic-resource, and wonder keywords resolve to the actual checklist feature buckets.
- Makes `place+`, requirement scoring, override relief, and `reqMiss-` depend on the same matched terrain/resource/wonder signals instead of alias misses.

## 1.2.252-unique-placement-audit

- Adds a dedicated `place+` unique-infrastructure audit component for explicit special-placement matches.
- Adds a `unique placement` row tag when a selected unique building, quarter member, or improvement matches its special resource, terrain, water, wonder, specialist, or adjacency rule.

## 1.2.251-culture-normalizer-role-keywords

- Fixes focus normalization so the real `culture` focus id reaches strategic-placement and unique-victory-role scoring.
- Expands Military, Culture, Economic, and Scientific role keywords to cover the requested unique-infrastructure priorities: unit output/logistics, tourism/celebrations, trade/factories/settlement growth, and projects/launch support.

## 1.2.250-culture-unique-role-fix

- Fixes the Culture focus id used by strategic-placement and unique-victory-role scoring from the unreachable `cultural` branch to the real `culture` focus option id.
- Restores the requested cultural unique-infrastructure priority for Culture, Happiness, Tourism, Wonders, and Celebration support.

## 1.2.249-explicit-unique-placement-override

- Adds direct explicit-placement match scoring for unique infrastructure requirements, covering resources, coast/rivers, mountains/natural wonders, wonder hubs, specialist/adjacency terrain, and generic requirement signals.
- Raises override relief when a unique's explicit placement rule is actually matched, and charges `reqMiss-` when a unique advertises special placement but the tile does not satisfy it.
- Documents the full finalPlacementScore formula with `uniqueInfrastructureScore` in the named formula layer.

## 1.2.248-unique-improvement-fill-priority

- Adds a bounded unique-improvement rural-fill priority term using uniqueInfrastructureScore, explicit requirement matches, future unique-tile preservation, and the active victory-condition yield weights.
- Tags selected high-priority unique rural placements as `unique rural` so the row explains why a special improvement beat ordinary filler.

## 1.2.247-unique-candidate-diagnostics

- Extends unique diagnostics from definition retention to the full pipeline: definitions kept/protected, unique per-tile candidates generated, and unique items selected.
- Replaces `uniqDefs` with compact `uniqPipe defsK/P candN selN` audit text for easier in-game diagnosis.
- Visibility-only; scoring and search behavior remain unchanged from the previous build.

## 1.2.246-unique-diagnostics

- Adds `uniqDefs kept/protected` diagnostics to the plan audit row so unique definition protection can be inspected in-game.
- Counts protected unique-looking definitions and final kept unique definitions after the global specific-tack definition cap.
- This is visibility-only and does not add another optimizer pass.

## 1.2.245-unique-definition-protection

- Protects unique-looking tack definitions from the global specific-tack definition cap before per-tile candidate generation begins.
- Carries trait, civilization, leader, requirement, and unique-quarter metadata from Constructibles into candidate entries so uniqueInfrastructureScore can classify them reliably.
- Keeps the protected definition set bounded; it does not add another optimizer pass.

## 1.2.244-unique-pruning-protection

- Protects unique infrastructure candidates from city-search candidate caps so their special scoring layer can evaluate them.
- Protects unique candidates in pair generation, allowing unique-quarter pairs to form even when raw yield sorting would push one member below the pair cap.
- Keeps the protection bounded and within existing option generation; it does not add a new optimizer pass.

## 1.2.243-unique-requirement-mismatch

- Adds a bounded unmet-requirement penalty for unique infrastructure that advertises special adjacency, terrain, resource, wonder, or specialist placement signals but is placed on a weak matching tile.
- Keeps matched unique placements boosted while preventing raw yield, generic uniqueness, or focus-role scoring from carrying misplaced uniques.
- Adds `unique req miss` row tagging and `reqMiss-` audit text so failed unique placement requirements are visible before Apply.

## 1.2.242-unique-victory-role

- Adds a named victory-role component inside uniqueInfrastructureScore for focus-specific unique infrastructure priorities.
- Separates Military, Culture, Economic, and Scientific unique treatment from generic unique yield, requirement, synergy, quarter, and override scoring.
- Extends the `uniq` audit segment with `role+` so victory-specific unique value is visible before Apply.

## 1.2.241-unique-quarter-completion

- Adds a unique-quarter completion component inside the placement formula layer.
- Completed unique quarters receive `uq+` score, while obvious single-building unique-quarter fragments receive a bounded `uqSplit-` blocked-future penalty.
- Adds row tags for `unique quarter` and `unique quarter split` so pair-completion logic is visible before Apply.

## 1.2.240-unique-synergy-score

- Adds a bounded unique-infrastructure synergy score for wonders, resources, terrain/adjacency hubs, specialists, and unique-quarter pairing.
- Keeps synergy inside uniqueInfrastructureScore so special unique placement rules can override generic scoring without adding another optimizer pass.
- Adds a `unique synergy` row tag and `syn+` audit component when a selected unique placement gains from those synergies.

## 1.2.239-unique-override-relief

- Adds bounded generic-penalty relief inside uniqueInfrastructureScore when a unique placement has a real special requirement or adjacency match.
- Helps special unique placement rules override ordinary resource, distance, warehouse, mixed-pair, and off-focus pressure without making every unique automatically win.
- Extends the `uniq` audit segment with `override+` so penalty relief is visible before Apply.

## 1.2.238-unique-yield-bonuses

- Adds a capped unique-yield bonus to uniqueInfrastructureScore using the selected victory-condition yield weights.
- Applies the yield bonus to unique buildings, unique improvements, and unique-quarter building pairs without letting yield alone override special placement requirements.
- Extends the `uniq` audit segment with `yield+` so direct unique-yield value is visible before Apply.

## 1.2.237-unique-detection-signals

- Expands unique infrastructure detection beyond literal unique labels by considering trait, civilization, leader, requirement, progression, and unique-quarter metadata.
- Adds a unique signal-strength helper so unique buildings and improvements can be scored consistently without treating every generic quarter as unique.
- Scores unique quarters as group-level unique infrastructure, so a paired unique quarter can override generic scoring even when the individual building names do not expose an obvious unique token.

## 1.2.236-unique-audit-status

- Adds a compact unique-infrastructure audit segment to the plan audit row, exposing uniqueInfrastructureScore, requirement-match value, future-preservation value, and blocked-future penalties.
- Makes unique placement decisions easier to inspect before Apply without adding another optimization pass.

## 1.2.235-unique-future-preservation

- Adds formula-layer future preservation for unique infrastructure: valid unique placements receive futureTileReservationScore when they claim a future unique-infrastructure tile.
- Moves generic unique-improvement reserve blocking out of the ad hoc urban adjustment and into blockedFuturePlacementPenalty inside the placement formula layer.
- Adds a `unique future` row tag when a selected unique placement is preserving a future unique-infrastructure opportunity.

## 1.2.234-unique-requirement-overrides

- Adds a unique-infrastructure requirement score for unique adjacency, terrain, resource, wonder, specialist, and quarter signals.
- Lets strong unique infrastructure soften generic unique-improvement reserve penalties, so special placement requirements can override the ordinary scoring model.
- Adds a `unique adjacency` row tag when a selected unique placement matches special requirement or adjacency signals.

## 1.2.233-unique-infrastructure-layer

- Adds `uniqueInfrastructureScore` to the placement formula between victory synergy and wonder/resource/future-planning modifiers.
- Scores unique buildings, unique quarters, and unique improvements separately from generic buildings/improvements, with cultural focus giving the strongest unique-infrastructure priority.
- Prevents unique infrastructure from being treated as ordinary rural filler when applying blocked-future-placement and wasted-premium-tile penalties.
- Adds a `unique infrastructure` row tag when a selected tile wins partly because of unique infrastructure value.

## 1.2.232-future-protection-formula

- Routes ordinary rural improvement future-blocking and premium-tile waste costs through the named placement-modifier formula layer.
- Preserves unique improvements as future-value candidates instead of treating them like generic rural filler.
- Makes the final-score model more explicit: base yield remains separate, while blocked future placement and wasted premium tile penalties live in the placement layer.

## 1.2.231-placement-formula-layer

- Adds a named placement-modifier formula wrapper so victory synergy is scored as a district/placement modifier rather than blended into base yield.
- Documents the final scoring shape directly in the mod notes: base yield plus adjacency, specialist, victory, wonder, resource, and future-tile value minus blocked and wasted-premium penalties.
- Keeps the change conservative by routing the existing bounded victory-synergy nudge through the formula layer while leaving existing adjacency, specialist, wonder, resource, and future-planning terms in their current scoring paths.

## 1.2.230-victory-placement-layer

- Adds a bounded victory-specific strategic placement modifier on top of the base yield score and existing district/adjacency/future-tile layers.
- Keeps districts out of the base yield layer by treating military logistics, cultural wonder/unique support, economic trade/warehouse support, and scientific project/specialist support as placement modifiers.
- Adds a `victory synergy` row tag when a selected tile wins partly because it supports the active victory objective.

## 1.2.229-compact-analysis-status

- Caps the completed analysis text shown in the main status line, preventing long phase/workload summaries from crowding out the plan verdict and Apply state.
- Keeps the full analysis summary in the audit/list detail row so delay diagnostics remain available without increasing optimizer work.

## 1.2.228-analysis-summary-status

- Moves the completed analysis summary into the main panel status line, including cached reuse, search mode, work size, state budget, phase timing, and refinement cap details when present.
- Keeps this as a feedback-only change; scoring, search breadth, and optimizer runtime are unchanged.

## 1.2.281-explicit-reservations
- Adds planner-only reservation annotations so empty tiles have visible reasons before Apply.
- Blue reservation overlay/rows mark resource tiles being kept rural instead of urbanized.
- Orange reservation overlay/rows mark high-value future district slots intentionally left empty.
- Applied DMT tacks remain only legal buildings, wonders, and improvements; reservations are not fake build tacks.

