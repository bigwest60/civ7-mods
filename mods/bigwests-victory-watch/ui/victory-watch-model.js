import { DETERRENCE_ACTIONS, collectDiplomacy } from "./victory-watch-diplomacy.js";

export const PATHS = [
    { id: "science", label: "Scientific", classType: "VICTORY_CLASS_SCIENCE", unit: "Innovation" },
    { id: "culture", label: "Cultural", classType: "VICTORY_CLASS_CULTURE", unit: "Tourism" },
    { id: "economic", label: "Economic", classType: "VICTORY_CLASS_ECONOMIC", unit: "GDP" },
    { id: "military", label: "Military", classType: "VICTORY_CLASS_MILITARY", unit: "Dominion" },
];

export const unitFor = path => PATHS.find(item => item.id === path)?.unit ?? "points";

const EXPLORATION = {
    science: {
        unit: "qualifying districts", actions: ["specialists", "research", "vision", "steal-tech", "counterspy"],
        assets: "non-center districts with Specialists and high-yield buildings",
        caution: "Enlightenment counts non-City-Center districts with at least 40 total yield, not Science income. Visible buildings do not prove a district reaches 40.",
        develop: [
            "Open one of your Cities, inspect a non-City-Center district's tile yields, and add its yields together.",
            "In that City's growth choices, place Specialists in that district when available; improve its buildings and adjacency until its total yield is at least 40.",
            "Repeat in other non-center districts and check your Enlightenment score after the turn updates.",
        ],
    },
    culture: {
        unit: "displayed Relics", actions: ["civics", "vision", "steal-civic", "counterspy"],
        assets: "Temples and other buildings with Relic slots; do not look for Modern museums or Artifacts",
        caution: "Toshakhana counts displayed Relics. A Temple is only a candidate: its presence does not prove a Relic is inside. Relics may move; earned rewards are not revoked.",
        develop: [
            "Open your Religion information and read your Reliquary Belief's exact condition for earning Relics.",
            "Meet that condition with your Missionaries; inspect each city's religion before converting it so the conversion actually qualifies.",
            "Open the Great Works screen from the subsystem dock and place available Relics in compatible slots, building Temples when more slots are needed.",
        ],
    },
    economic: {
        unit: "Treasure Fleet Points", actions: ["riches", "finances", "vision", "counterspy"],
        assets: "Distant Lands Treasure Resources, coastal loading settlements, and visible Treasure Convoys",
        caution: "Treasure Fleet Points already delivered are cumulative. A visible quay is not proof of Treasure production or a known convoy route. Raiding can slow future deliveries, not undo past ones.",
        develop: [
            "Use your Technology tree to check Shipbuilding, then inspect Treasure Resources in your Distant Lands settlements.",
            "Improve those resources and provide the required coastal infrastructure; read the settlement's Treasure Convoy information.",
            "Escort each spawned Treasure Convoy to a qualifying Homeland coastal settlement and use its delivery action when available.",
        ],
    },
    military: {
        unit: "settlement points", actions: ["convert", "military", "positions", "production", "vision", "counterspy"],
        assets: "Distant Lands settlements, especially conquered ones following the rival's religion",
        caution: "Non Sufficit Orbis normally scores Distant Lands settlements, with conquest/religion bonuses. Mongolia has different conquest rules. Visible ownership alone does not prove a settlement's point value.",
        develop: [
            "In the Legacy Path details, read your civilization's settlement-scoring rules; Mongolia differs from the standard Distant Lands rules.",
            "Scout Distant Lands and send a Settler to an eligible unclaimed site, with an escort to defend the new settlement.",
            "If your founded Religion is available, send a Missionary and convert your scoring settlements to gain the religious bonus where the rules allow.",
        ],
    },
};

// Modern Age sources from the native Victories rules text.
const SOURCES = {
    culture: [
        "Build Wonders: 12 Tourism each (captured Wonders are worth much less).",
        "Put Artifacts on display in museums (5 Tourism each) and keep Relics (3 each).",
        "Improve a tile of a Natural Wonder you own (10 Tourism) and build Unique Buildings (4 each).",
    ],
    economic: [
        "Build this age's Gold buildings: +2 GDP per turn each (after Currency).",
        "Assign Resources to Cities, not Towns: +1 GDP per turn each (after The Wheel); imported ones +1 more (after Skilled Trades).",
        "Assign Factory Resources (+3 GDP per turn each) and run Treasure Convoys (20 GDP per cargo).",
    ],
    military: [
        "Each settlement is 4 Dominion; an original Capital adds 4, Distant Lands adds 1.",
        "A captured settlement adds 1 more, or 2 more if taken from an Ideological Opponent.",
        "Garrison and wall your own settlements so they cannot take Dominion from you.",
    ],
    science: [
        "Finish Tech Masteries and Projects; science Wonders give 3 Innovation each.",
        "Research Rocketry, build your own Launch Pad, and keep a unit next to it so it stays undamaged.",
    ],
};

const GUIDANCE = {
    science: {
        action: "Pillage or capture launch-pad sites. The science countdown requires an undamaged launch pad; disabling just one is not enough if others remain.",
        caution: "Completed research and launch points are not erased by pillaging. Keep pads disabled and check the countdown again after the game updates.",
    },
    culture: {
        action: "Capture cities with scoring wonders to challenge cultural dominance. Growing your own cultural score can also raise the rival's dominance requirement.",
        caution: "Do not assume capturing a museum deletes artifact or celebration points. Great works can move, and historical carryover can remain. Linked Tourism below is evidence, not a guaranteed score loss.",
    },
    economic: {
        action: "Disrupt factories, rail stations, and ports to slow future economic scoring. Growing your own economic score can challenge the rival's dominance.",
        caution: "Economic scoring includes accumulated resource and per-turn points. Cutting a connection or capturing a city does not rewind already-earned GDP. These are growth targets, not guaranteed countdown stops.",
    },
    military: {
        action: "Capture or liberate high-scoring rival settlements to challenge military dominance. Defend your own settlements so the rival cannot add conquest points.",
        caution: "Linked settlement Dominion is not a combat-strength rating or a guaranteed net loss. Ownership, ideology, and the dominance threshold can change after capture.",
    },
};

function finite(value, label) {
    if (!Number.isFinite(value)) throw new Error(`${label} is unavailable`);
    return value;
}

function isVisible(env, location) {
    return location && Number.isFinite(location.x) && Number.isFinite(location.y)
        && env.GameplayMap.getRevealedState(env.GameContext.localPlayerID, location.x, location.y) === env.RevealedStates.VISIBLE;
}

// Only current sight can substantiate current ownership, infrastructure, or damage.
export function collectVisibleCities(env, player) {
    if (env.RevealedStates?.VISIBLE === undefined || typeof env.GameplayMap?.getRevealedState !== "function") {
        throw new Error("Visibility data is unavailable");
    }
    if (!player.Cities || !player.Constructibles) throw new Error("City or constructible data is unavailable");
    const cities = player.Cities.getCities().filter(city => isVisible(env, city.location) && city.owner === player.id);
    const visible = new Map(cities.map(city => [city.id.id, {
        id: city.id.id,
        name: env.Locale.compose(city.name),
        location: { x: city.location.x, y: city.location.y },
        structures: [],
    }]));
    for (const structure of player.Constructibles.getConstructibles()) {
        if (!isVisible(env, structure.location)) continue;
        const cityID = env.GameplayMap.getOwningCityFromXY(structure.location.x, structure.location.y);
        const city = cityID?.owner === player.id ? visible.get(cityID.id) : null;
        if (!city) continue;
        const definition = env.GameInfo.Constructibles.lookup(structure.type);
        if (!definition) continue;
        city.structures.push({
            id: structure.id.id,
            type: definition.ConstructibleType,
            name: env.Locale.compose(definition.Name),
            location: { x: structure.location.x, y: structure.location.y },
            damaged: structure.damaged,
        });
    }
    return [...visible.values()];
}

export function assessThreat(row) {
    const prerequisitesMet = row.prereqs.every(prereq => prereq.current >= prereq.total);
    const remaining = Math.max(0, row.duration - row.turns);
    const active = row.dominant && prerequisitesMet;
    const ratio = row.target > 0 ? row.points / row.target : null;
    const tier = row.won ? 4 : active ? 3 : row.dominant ? 2 : ratio !== null && ratio >= 0.75 ? 1 : 0;
    return {
        ...row, prerequisitesMet, active, remaining, ratio, tier,
        urgency: row.won ? "Already won" : active ? "Countdown active" : row.dominant ? "Prerequisite blocked" : tier === 1 ? "Near current threshold" : "Watch",
    };
}

export function compareThreats(a, b) {
    return b.tier - a.tier
        || (a.active && b.active ? a.remaining - b.remaining : 0)
        || (b.ratio ?? -1) - (a.ratio ?? -1)
        || b.points - a.points
        || a.playerID - b.playerID
        || a.path.localeCompare(b.path);
}

export function buildTargets(path, cities, scoring, trackers) {
    const targets = [];
    for (const city of cities) {
        if (path === "military") {
            const points = scoring.filter(score => score.trackerType === trackers.VICTORY_TRACKER_SETTLEMENT && score.id === city.id)
                .reduce((total, score) => total + score.points, 0);
            if (points > 0) targets.push({
                city: city.name, cityID: city.id, location: city.location, weight: points,
                evidence: `${points} Dominion from this settlement`,
                action: "Capture or liberate this settlement; recheck dominance afterward.",
                kind: "Scoring settlement",
            });
        }
        const wonders = scoring.filter(score => score.trackerType === trackers.VICTORY_TRACKER_WONDER
            && city.structures.some(structure => structure.id === score.id));
        if (path === "culture" && wonders.length) {
            const points = wonders.reduce((total, score) => total + score.points, 0);
            const names = [...new Set(wonders.map(score => city.structures.find(structure => structure.id === score.id).name))];
            targets.push({
                city: city.name, cityID: city.id, location: city.location, weight: points,
                evidence: `${points} Tourism from Wonders: ${names.join(", ")}`,
                action: "Capture the city to contest ownership of its scoring wonders; pillaging a museum is not equivalent.",
                kind: "Scoring wonder city",
            });
        }
        if (path === "science") {
            for (const pad of city.structures.filter(structure => structure.type === "BUILDING_LAUNCH_PAD")) {
                targets.push({
                    city: city.name, cityID: city.id, location: pad.location, weight: pad.damaged ? 1 : 100,
                    evidence: pad.damaged ? "Visible launch pad is damaged; watch for repairs." : "Visible launch pad supports the undamaged-pad prerequisite.",
                    action: pad.damaged ? "Keep this pad disabled; scout for other pads." : "Pillage this pad or capture its city; all undamaged pads must be disabled.",
                    kind: pad.damaged ? "Damaged launch pad" : "Launch-pad chokepoint",
                });
            }
        }
        if (path === "economic") {
            const infrastructure = city.structures.filter(structure => !structure.damaged
                && ["BUILDING_FACTORY", "BUILDING_RAIL_STATION", "BUILDING_PORT"].includes(structure.type));
            if (infrastructure.length) targets.push({
                city: city.name, cityID: city.id, location: city.location, weight: infrastructure.length,
                evidence: `Visible infrastructure: ${infrastructure.map(structure => structure.name).join(", ")}`,
                action: "Raid this city's logistics or capture it to slow future scoring; existing GDP remains.",
                kind: "Growth disruption",
            });
        }
    }
    return targets.sort((a, b) => b.weight - a.weight || a.city.localeCompare(b.city));
}

export function raceAdvice(own, rival) {
    if (rival.mode === "exploration") {
        return rival.completed
            ? "This Legacy Path is already completed; earned rewards cannot be taken back. Review another unfinished path."
            : "Exploration has Legacy Path milestones, not a Modern victory countdown. Your score does not raise their fixed milestone thresholds.";
    }
    if (rival.won) return "This victory has already been awarded; it can no longer be prevented.";
    if (!rival.active) return "No active rival countdown on this path. Threat rank is a heuristic, not an estimated victory date.";
    if (!own?.active || own.won) return "This rival has an active countdown. Your selected goal has no running countdown to compare.";
    if (rival.remaining < own.remaining) return `Rival countdown finishes ${own.remaining - rival.remaining} turn(s) before yours if both stay active.`;
    if (rival.remaining === own.remaining) return "Both countdowns have the same turns remaining. Do not assume turn order or a tie favors you.";
    return `Your countdown is ${rival.remaining - own.remaining} turn(s) ahead if both stay active.`;
}

function actionOption(action, rival) {
    const city = action.cityTarget
        ? rival.targets.find(target => action.cityIDs?.includes(target.cityID)) : null;
    const statusLabels = {
        available: "Ready", active: action.effectActive ? "Effect active" : "Running",
        blocked: "Blocked", locked: "Locked", absent: "Not in rules", unknown: "Unverified",
    };
    let timing = "Preparation time unknown; hover it in Diplomacy.";
    let deadline = "unknown";
    if (action.effectActive) {
        timing = rival.mode === "exploration"
            ? "Running now. Check Legacy Path progress to see whether it is helping."
            : "Running now. Check Victories to see whether it is helping.";
        deadline = "active";
    } else if (action.channel !== "Espionage") {
        timing = "Takes effect when started; hover it in Diplomacy for its duration.";
        deadline = "support";
    } else if (action.preparation) {
        const { min, max } = action.preparation;
        timing = `Takes about ${min}-${max} turn(s) to prepare.`;
        deadline = !rival.active ? "preparation" : min > rival.remaining ? "too-late"
            : max >= rival.remaining ? "uncertain" : "within-window";
        timing += deadline === "too-late" ? ` Too late: the countdown ends in ${rival.remaining} turn(s). Skip it.`
            : deadline === "uncertain" ? " It may land on or after the deadline. Do not rely on it."
                : deadline === "within-window" ? " It can land before the deadline if it is not delayed." : "";
    }
    return {
        ...action, city, deadline, timing,
        statusLabel: action.cityTarget && !city && !action.effectActive && action.status === "available"
            ? "Scout a city first" : statusLabels[action.status],
        usable: ["available", "active"].includes(action.status)
            && (!action.cityTarget || city !== undefined && city !== null || action.effectActive)
            && (action.channel !== "Espionage" || !rival.active || ["active", "within-window"].includes(deadline)),
        costText: action.cost === null || action.cost === undefined ? "Influence cost shown in Diplomacy" : `${action.cost} Influence`,
    };
}

// Support missions help you, not the counter; never make them the main deterrent.
const SUPPORT_MISSIONS = ["vision", "steal-tech", "steal-civic"];

function chooseOption(options, channel) {
    const candidates = options.filter(option => option.channel === channel && option.usable && !SUPPORT_MISSIONS.includes(option.id));
    return candidates.find(option => option.effectActive) ?? candidates[0] ?? null;
}

function openDiplomacyLine(rival) {
    return `Click "Open diplomacy" above (or ${rival.playerName}'s portrait in the leader row at the top of the screen).`;
}

// Click path from the native leader screen: Diplomatic Actions tab -> Sanctions/Espionage headings.
export function missionHow(option, rival) {
    const label = `"${option.label}"`;
    if (option.status === "active") {
        return [
            openDiplomacyLine(rival),
            `Find ${label} under "My Actions" and hover it to see its turns remaining. Do not start it again.`,
        ];
    }
    if (!option.usable) {
        if (option.deadline === "too-late") return [`Skip ${label}. ${option.timing}`];
        if (option.cityTarget && !option.city && option.status === "available") {
            return [`${label} needs a visible city. Do step 2, press Refresh in Victory Watch, then come back to this step.`];
        }
        return [`${label} cannot be started now: ${option.reason}`, "Use the other steps; check again next turn."];
    }
    const heading = option.channel === "Sanction" ? "Sanctions" : option.channel === "Espionage" ? "Espionage" : null;
    return [
        openDiplomacyLine(rival),
        `Select the "Diplomatic Actions" tab (the first tab)${heading ? ` and scroll to the "${heading}" heading` : ""}.`,
        option.channel === "Espionage"
            ? `Hover ${label} and read its Success Chance, Reveal Chance, and "Penalty if Revealed".`
            : `Hover ${label} to read its exact effect and duration.`,
        option.cityTarget
            ? `Click "Target" on the ${label} row, choose ${option.city.city}, then click "Confirm" (${option.costText}).`
            : `Click the ${label} row to start it (${option.costText}, shown on the right). It starts at once; there is no Confirm button.`,
        option.channel === "Sanction"
            ? `${rival.playerName} may reject it by spending their own Influence. If accepted, it appears under "My Actions".`
            : `It now appears under "My Actions". ${option.timing}`,
    ];
}

function competitionHow(rival) {
    return [
        `Click "Open Victories", choose the ${rival.label} tab, and read where your ${unitFor(rival.path)} comes from.`,
        ...SOURCES[rival.path],
    ];
}

function declareHow(rival) {
    return rival.atWar ? [] : [
        `Click "Open diplomacy", then "Declare War". The game picks Formal War if you are Hostile, otherwise Surprise War. Read the War Support preview, then confirm.`,
    ];
}

function explorationOptions(rival) {
    const effects = {
        research: "Reduces future Science income and may delay technologies that improve district yields. It does not directly remove qualifying districts.",
        civics: "Reduces future Culture income and may delay civic unlocks. It does not remove displayed Relics or earned milestones.",
        finances: "Reduces Gold income and may constrain purchases. Gold is not Treasure Fleet Points; existing deliveries are not reversed.",
        production: "Slows military training, not existing units or settlement scores. Use it to support defense.",
        military: "Weakens rival military units during its effect; it does not itself take settlements or revoke earned milestones.",
        "steal-tech": "Gains technology or Science for you. The rival keeps its research and Legacy Path progress.",
        "steal-civic": "Gains a civic or Culture for you. It does not steal the rival's Relics or Legacy Path progress.",
        counterspy: "Protects you against espionage; check its coverage and cost. It does not slow this rival's Legacy Path.",
    };
    return (rival.diplomacy?.actions ?? DETERRENCE_ACTIONS.map(action => ({
        ...action, status: "unknown", reason: "Live diplomacy data unavailable; check it in Diplomacy.",
    }))).filter(action => EXPLORATION[rival.path].actions.includes(action.id))
        .map(action => actionOption({ ...action, effect: effects[action.id] ?? action.effect }, rival));
}

function buildExplorationPlan(rivals, own) {
    const rival = [...rivals].filter(row => !row.completed).sort(compareThreats)[0];
    if (!rival) return null;
    const rules = EXPLORATION[rival.path];
    const target = rival.targets[0] ?? null;
    const options = explorationOptions(rival);
    const spy = chooseOption(options, "Espionage");
    const sanction = chooseOption(options, "Sanction");
    const war = rival.diplomacy?.war ?? { status: rival.atWar ? "at-war" : "unknown", reason: "Declaration eligibility unverified; check Diplomacy." };
    const canFight = rival.atWar || war.status === "available";
    const next = rival.nextMilestone;
    const stopCondition = `Keep their score below ${next ?? rival.target} before it awards another milestone; verify the reward state in the Legacy Path details. Already-earned rewards cannot be revoked.`;
    const inspect = target ? [
        `Click "Locate target" to inspect ${target.city}. This is an inspection candidate, not a verified scoring site.`,
        `Hover its visible tiles and buildings; look for ${rules.assets}.`,
        "Read the tile or city information to confirm the scoring asset before committing troops; its contribution is not exposed to this advisor.",
    ] : [
        `Move a scout or ship toward ${rival.playerName}'s territory until a settlement and its relevant tiles are currently visible.`,
        `Look for ${rules.assets}. Do not declare war solely because no target is listed.`,
        "Open Victory Watch and click Refresh. Only currently visible sites can be listed.",
    ];
    const capture = [
        ...declareHow(rival),
        `Move siege and melee units with an escort toward ${target?.city ?? "the manually verified scoring settlement"}. Inspect defenders and Walls before attacking.`,
        "Bombard the City Center and any walled districts, then occupy the City Center and every walled district with your units to capture the settlement.",
        "Garrison it, then check the Legacy Path score next turn. Do not assume its listed score or earned rewards must fall.",
    ];
    const direct = {
        science: [
            "Hover the non-center district tiles you can see and inspect their yields. Only a total of at least 40 qualifies in the stock rules.",
            "If the qualifying tile and its improvements can be pillaged, move a land unit onto the verified tile and choose \"Pillage\" in its unit actions.",
            "Recheck its yields after damage. If no relevant improvement can be pillaged, do not assume damage reduced its score; a verified scoring city's capture is the alternative.",
        ],
        culture: [
            "Inspect the candidate's Relic-slot buildings. Do not assume a Temple contains a Relic or that a Missionary can delete an existing Relic.",
            "If displayed Relics cannot be verified from visible information, treat an attack as uncertain and prioritize your own Relic acquisition.",
            "If you do capture the settlement, recheck their displayed-Relic score afterward; moved Relics and previously earned rewards may remain.",
        ],
        economic: [
            "Scout the sea approaches to the rival's Treasure-producing settlements. Convoy positions and routes are not read by this advisor.",
            "If you actually see a rival Treasure Convoy and its unit tooltip permits an attack or capture, intercept it with your naval units before it reaches a delivery settlement.",
            "At a manually verified Treasure Resource improvement, move an eligible land unit onto it and choose \"Pillage\" to delay future Convoys; keep watch for repairs.",
        ],
        military: [
            "Inspect whether the candidate is in the rival's Distant Lands, was conquered, and follows their religion; check Mongolia's exception in the Legacy Path rules.",
            "If you founded a Religion, select your Missionary and move to an eligible scoring settlement; use its spread action if permitted to replace the rival's religion.",
            "Otherwise defend your vulnerable settlements and contest a verified scoring settlement by capture or liberation only if war is permitted.",
        ],
    };
    const sanctionInPrimary = !spy && !(target && canFight) && sanction !== null;
    let primary;
    if (spy) {
        primary = { title: `${spy.status === "active" ? "Monitor" : "Start"} ${spy.label}`, how: missionHow(spy, rival), body: spy.effect };
    } else if (target && canFight) {
        primary = {
            title: `Inspect and disrupt ${target.city}`,
            how: [
                "Complete step 2 first. If this candidate cannot be verified as a scoring site, scout another site instead of starting a war.",
                ...(["culture", "military"].includes(rival.path)
                    ? [...direct[rival.path], ...capture]
                    : [...declareHow(rival), ...direct[rival.path]]),
            ],
            body: "War permits an intervention, not a guaranteed result. Confirm that this candidate contributes to the path before paying the military cost.",
        };
    } else {
        primary = {
            title: target ? "Use peaceful pressure; verify the target" : "Scout before choosing an attack",
            how: [
                ...(sanction ? missionHow(sanction, rival) : ["Do step 2 first; no usable direct mission or verified military intervention is available."]),
                ...(rival.path === "military" ? direct.military.slice(0, 2) : []),
                `Do not issue an attack while war is ${war.status}: ${war.reason}`,
                "Use step 6 to advance your own Legacy Path while you gather evidence.",
            ],
            body: sanction ? sanction.effect : "Missing intelligence is not proof the rival is safe. There is no guaranteed immediate stop from the currently verified options.",
        };
    }
    const steps = [
        { id: "deadline", title: "Read their next Legacy Path milestone",
            how: [
                `Read ${rival.playerName}'s ${rival.pathName} row here: ${rival.points} / ${rival.target} ${rival.unit} for the final threshold.`,
                `The rules list score thresholds at ${rival.milestones.join(", ")}; ${next === null ? "their score is already at the final threshold" : `the next threshold above their current score is ${next}, ${next - rival.points} away`}.`,
                "Open your advisor's Legacy Path quest details to read the scoring rules and rewards; confirm any already-awarded rival rewards in the game's age rankings when available.",
                "There is no victory countdown in this mode. Act before their next scoring event, not an invented turns-to-win estimate.",
            ],
            body: "Milestone thresholds come from the active game data. Current score alone cannot establish which earlier rewards were awarded.",
            check: "You know the scoring rule and next score threshold; you are not trying to take back an already-earned reward." },
        { id: "recon", title: target ? `Inspect ${target.city}` : "Find a scoring asset", how: inspect,
            body: rules.caution, check: "The relevant asset is in current sight, still owned by the rival, and manually verified as relevant." },
        { id: "primary", ...primary,
            check: "A mission is accepted or a verified scoring asset is disrupted; compare their score after the next update, not just their yields." },
        { id: "espionage", title: "Use age-appropriate espionage",
            how: spy ? ["The usable mission is covered in step 3; do not pay for it twice.", `Hover its entry under "My Actions" in Diplomacy and read the preparation turns and effect stage.`]
                : options.some(option => option.channel === "Espionage" && !SUPPORT_MISSIONS.includes(option.id))
                    ? missionHow(options.find(option => option.channel === "Espionage" && !SUPPORT_MISSIONS.includes(option.id)), rival)
                    : ["No direct espionage mission for this path is verified. Do not substitute a Modern Artifact or space-program mission."],
            body: "Preparation may outlast the remaining age. Military Infiltration only helps reconnaissance; stolen research does not erase their progress.",
            check: "The mission reaches its effect phase while it can still prevent a future scoring event." },
        { id: "sanctions", title: "Cut supporting income, not earned points",
            how: [...(sanction ? (sanctionInPrimary
                ? ["The sanction is already covered in step 3; check whether the rival accepted it."] : missionHow(sanction, rival))
                : ["No usable sanction is verified; open Diplomacy and read the blocked action's failure reason before spending Influence."]),
            `Do not renew optional deals or Endeavors that strengthen ${rival.playerName}'s scoring assets.`],
            body: sanction?.effect ?? "A sanction is supporting pressure, not a Legacy Path reset.",
            check: "The sanction appears under My Actions and is accepted; previously earned points or rewards are not claimed as removed." },
        { id: "competition", title: "Advance your own selected Legacy Path",
            how: own ? EXPLORATION[own.path].develop : ["Your selected path's data is unavailable. Open its advisor quest and check your own progress before spending resources."],
            body: own ? `Your ${own.pathName}: ${own.points} / ${own.target} ${own.unit}. Your progress earns your own rewards; it does not raise the rival's thresholds.`
                : "Your own progress is unverified; do not sacrifice your economy for an uncertain intervention.",
            check: "Your selected Legacy Path score or development improves without exposing your settlements or Treasure Convoys." },
        { id: "verify", title: "Recheck progress after each scoring event",
            how: ["After acting, click End Turn when you are ready.",
                "At the start of your next turn, open Victory Watch and click Refresh.",
                `Compare ${rival.playerName}'s ${rival.pathName} score with the ${rival.points} shown before the intervention; also check for newly awarded milestones.`,
                "If they keep progressing, inspect repairs, alternate scoring sites, or new Convoys. Switch to another unfinished path if this one is completed.",
                "When Modern begins, reopen Victory Watch: it switches automatically to victory countdowns and Modern targets."],
            body: stopCondition, check: "Future scoring has slowed or a qualifying asset remains disabled; your own plan still progresses. A single quiet turn does not prove permanent prevention." },
    ];
    return {
        mode: "exploration", rival, target, war, options, steps, stopCondition,
        posture: "Exploration / Legacy Path disruption",
        objective: `Slow ${rival.playerName}'s ${rival.pathName} progress`,
        reason: `${rival.points} / ${rival.target} ${rival.unit}; ${next === null ? "at final score threshold" : `${next - rival.points} to next score threshold (${next})`}. No Modern victory countdown.`,
        summary: [{ title: primary.title, body: primary.body },
            { title: "Prevent future scoring", body: rules.caution },
            { title: "Verify after acting", body: stopCondition }],
    };
}

export function buildActionPlan(rivals, own, ownPaths = own ? [own] : []) {
    if (rivals.some(row => row.mode === "exploration")) return buildExplorationPlan(rivals, own);
    const rival = [...rivals].filter(row => !row.won).sort(compareThreats)[0];
    if (!rival) return null;
    const unit = unitFor(rival.path);
    const name = rival.playerName;
    const target = rival.targets[0] ?? null;
    const objective = rival.active
        ? `Stop ${name}'s ${rival.label.toLowerCase()} countdown - ${rival.remaining} turn(s) remaining`
        : `Prepare against ${name}'s ${rival.label.toLowerCase()} path`;
    const margin = rival.target > 0 ? rival.points - rival.target : null;
    const reason = `${rival.points} / ${rival.target > 0 ? rival.target : "unknown"} ${unit} needed`
        + (margin !== null && margin >= 0 ? `; ${margin} ${unit} above the line. The line moves as other scores change.` : ".");
    const intelligence = rival.diplomacy;
    const options = (intelligence?.actions ?? DETERRENCE_ACTIONS.map(action => ({
        ...action, status: "unknown", reason: "Live diplomacy data unavailable; check it in Diplomacy.",
    }))).filter(action => !action.ages && action.paths.includes(rival.path)).map(action => actionOption(action, rival));
    const spy = chooseOption(options, "Espionage");
    const sanction = chooseOption(options, "Sanction");
    const counterspy = options.find(option => option.id === "counterspy");
    const vision = options.find(option => option.id === "vision");
    const war = intelligence?.war ?? { status: rival.atWar ? "at-war" : "unknown", reason: "Declaration eligibility unverified." };
    const canFight = rival.atWar || war.status === "available";
    const counter = ownPaths.find(row => row.path === rival.path);
    const stopCondition = rival.path === "science"
        ? "Their countdown stops only when they have no undamaged Launch Pad. Disable every one; others may exist beyond sight."
        : `Their countdown stops only when ${name} is no longer far enough ahead: lower their ${unit} or raise the second-place ${unit}. Yield penalties alone do not prove a stop.`;
    const assets = {
        culture: "Wonders, museums, and Unique Buildings (their Tourism sources)",
        science: "Launch Pads (each undamaged one keeps their countdown possible)",
        economic: "Factories, Rail Stations, and Ports",
        military: "original Capital and captured cities (their biggest Dominion)",
    };
    const pads = rival.targets.filter(item => item.kind === "Launch-pad chokepoint");

    const reconHow = target ? [
        `Click "Locate target"; the camera jumps to ${target.city}.`,
        `Hover the city: count its defending units and look for Walls. To capture it you must take the City Center and every walled district.`,
        "Count how many turns your army needs to get next to it, and check you can do it before the deadline.",
    ] : [
        `Move a scout, fast unit, or aircraft toward ${name}'s territory until their cities are visible (not fogged).`,
        `Look for ${assets[rival.path]}.`,
        "Press Refresh in Victory Watch; verified targets then appear in this plan.",
    ];
    if (vision?.usable && vision.status === "available") {
        reconHow.push(`Optional: in Diplomacy start "${vision.label}" under "Espionage" (${vision.costText}) to see their Commanders. It does not reveal cities.`);
    }
    if (rival.path === "science" && pads.length > 1) reconHow.push(`Check every pad, not just the first: ${pads.map(pad => pad.city).join(", ")}.`);

    let primary;
    const pressure = !rival.active ? spy ?? sanction : null;
    if (pressure) {
        primary = {
            title: pressure.status === "active" ? `Keep ${pressure.label} running` : `Start ${pressure.label}`,
            body: `${pressure.effect} Do not run several Influence drains at once; save Influence for your own finish.`,
            how: missionHow(pressure, rival),
        };
    } else if (target && canFight && rival.path !== "economic" && (rival.path !== "science" || pads.length > 0)) {
        primary = rival.path === "science" ? {
            title: "Pillage every undamaged Launch Pad",
            body: `${pads.length} visible undamaged pad(s): ${pads.map(pad => pad.city).join(", ")}. Pillaging does not erase their research; it only blocks the countdown while the pad is damaged.`,
            how: [
                ...declareHow(rival),
                `Move a melee or cavalry unit onto each Launch Pad tile (use "Locate on map" in that rival's evidence list).`,
                `With the unit on the pad, open its actions and choose "Pillage". A land unit can pillage one tile per turn.`,
                `Keep a unit on or next to the pad so ${name} cannot repair it.`,
            ],
        } : {
            title: `Capture ${target.city}`,
            body: `${target.evidence}. Capturing it is the most direct way to cut their ${unit}; no combat or travel estimate is available.`,
            how: [
                ...declareHow(rival),
                `Move siege units, infantry, and a Commander within range of ${target.city}.`,
                "Bombard the City Center and any walled districts until their health reaches 0.",
                `Move melee units into the City Center and every walled district; you must hold all of them to capture ${target.city}.`,
                `Next turn, garrison the city so ${name} cannot retake it.`,
            ],
        };
    } else if (rival.path === "science") {
        primary = {
            title: rival.active ? "No verified immediate science stop" : "Prepare to deny working Launch Pads",
            body: "A completed pad must be physically pillaged or captured; production penalties do not stop it. "
                + (pads.length ? `A working pad is visible at ${target.city}, but war is ${war.status}: ${war.reason}`
                    : target ? "Only damaged pads are visible; scout for other working pads."
                        : "No Launch Pad can be named from current sight.")
                + (!canFight && !pads.length ? ` War is not possible right now: ${war.reason}` : ""),
            how: [
                pads.length ? `War is not possible yet: ${war.reason}` : `Do step 2 first: scout ${name}'s cities until a Launch Pad is visible, then Refresh.`,
                "Station fast land units near their border so you can reach a pad as soon as war is possible.",
            ],
        };
    } else {
        primary = {
            title: rival.path === "economic" ? "Out-earn their GDP" : `Raise your own ${unit}`,
            body: (canFight ? "" : `War is not possible right now: ${war.reason} `)
                + (rival.path === "economic" ? "Raiding growth infrastructure may not stop an already-running countdown." : "Raising the second-place score raises the line they must stay above."),
            how: [
                ...competitionHow(rival),
                ...(rival.path === "economic" && target && canFight
                    ? [`Also raid ${target.city}: move a unit into its borders and "Pillage" its Factory, Rail Station, or Port.`] : []),
            ],
        };
    }

    const helper = (option, channel) => option
        ? option === pressure ? ["Already covered in step 3."] : missionHow(option, rival)
        : (() => {
            const fallback = options.find(item => item.channel === channel && !SUPPORT_MISSIONS.includes(item.id));
            return fallback ? missionHow(fallback, rival) : [`No ${channel.toLowerCase()} option affects this path.`];
        })();
    const fallbackLine = rival.path === "science"
        ? "If it is still counting down, another undamaged pad exists or was repaired: scout, pillage it, and check again."
        : `If it is still counting down, repeat step 3 on the next target in the evidence list, or keep raising your own ${unit}.`;
    const steps = [
        {
            id: "deadline", title: "Confirm the deadline in the Victories screen",
            how: [
                `Click "Open Victories" above (or the Victories ring button in the same bar as the Victory Watch button).`,
                `Choose the ${rival.label} tab and find ${name}. Their score should read ${rival.points} ${unit}${rival.target > 0 ? ` against ${rival.target} needed` : ""}.`,
                rival.active ? `Find "VICTORY COUNTDOWN: ${rival.remaining} turns remaining". Everything below must work before that reaches 0.`
                    : `There should be no "VICTORY COUNTDOWN" for ${name} yet. You have time to prepare.`,
                rival.path === "science"
                    ? "Read their Launch Pad status line (for example \"Countdown Commenced!\" or \"Launch Pad Damaged\")."
                    : "Hover the requirement marker: \"Required: Nx the Second Place Player's score\" is the line they must stay above.",
            ],
            body: (rival.active ? `${rival.remaining} turn(s) remain; act before ending this turn. `
                : rival.dominant ? "They are dominant, but a prerequisite is unmet. Keep it unmet. "
                    : "No countdown yet: this is preparation time. ") + `${stopCondition} ${raceAdvice(own, rival)}`,
            check: "The Victories screen shows the same score and countdown as Victory Watch.",
        },
        {
            id: "recon", title: target ? `Scout ${target.city}` : "Find their key cities",
            how: reconHow,
            body: target ? `${target.evidence}. Priority comes from victory scoring, not how easy the city is to take.`
                : `No verified target is visible yet, so an attack destination cannot be named.`,
            check: "A target is visible, still owned by this rival, and listed in this plan.",
        },
        {
            id: "primary", title: primary.title, how: primary.how,
            body: (rival.atWar ? "Already at war. " : "At peace. ") + primary.body,
            check: pressure ? "It shows under \"My Actions\" in Diplomacy. A running mission does not prove the countdown stopped."
                : rival.path === "science" ? "No undamaged Launch Pad remains and the Victories screen shows the countdown paused."
                    : `The Victories screen shows ${name} no longer dominant on this path.`,
        },
        {
            id: "espionage", title: "Add a spy mission in parallel",
            how: helper(spy, "Espionage"),
            body: (spy ? spy.effect : "No timely, usable espionage mission is verified for this path.")
                + " Never wait on an uncertain mission instead of a direct counter.",
            check: "The mission reaches its effect stage before the deadline.",
        },
        {
            id: "sanctions", title: "Apply a sanction and stop helping them",
            how: [
                ...helper(sanction, "Sanction"),
                `Do not renew aid, deals, or shared Endeavors that help ${name}.`,
            ],
            body: (sanction ? sanction.effect : "No usable sanction is verified for this path.")
                + " Sanctions cut future income; they do not remove points already earned.",
            check: "The sanction is accepted and shows under \"My Actions\".",
        },
        {
            id: "competition", title: rival.path === "science" ? "Protect your own science finish" : `Raise your own ${unit}`,
            how: competitionHow(rival),
            body: (counter ? `You have ${counter.points} ${unit}; ${name} has ${rival.points}. ` : `Your ${unit} is unavailable. `)
                + (rival.path === "science" ? "Science has a fixed goal: your Innovation does not slow them."
                    : "If you are second place, every point you add raises the line they must stay above."),
            check: rival.path === "science" ? "Your own Launch Pad and science prerequisites remain intact."
                : `Your ${unit} rises on the Victories screen.`,
        },
        {
            id: "verify", title: "Check next turn and guard your own finish",
            how: [
                "Click End Turn.",
                `At the start of your next turn, open Victory Watch and press Refresh.`,
                `Open Victories, ${rival.label} tab: ${name} should no longer show "VICTORY COUNTDOWN".`,
                fallbackLine,
                ...(counterspy?.usable && counterspy.status === "available"
                    ? [`Protect yourself: in Diplomacy start "${counterspy.label}" (${counterspy.costText}).`] : []),
            ],
            body: own ? `Protect your ${own.label.toLowerCase()} goal's key sites and prerequisites; do not trade your finish for a lower-priority rival.`
                : "Your selected goal's progress is unavailable; check your own finish on the Victories screen.",
            check: "No rival is counting down on any path, your finish is intact, and the next threat has been reviewed.",
        },
    ];
    const parallelOptions = [spy, sanction].filter(option => option && option !== pressure);
    const summary = [
        { title: primary.title, body: pressure ? `${pressure.effect} ${pressure.timing}` : primary.body },
        { title: "Parallel pressure", body: parallelOptions.length
            ? parallelOptions.map(option => `${option.label}: ${option.channel === "Espionage" ? option.timing : "cuts future income, not points already earned."}`).join(" ")
            : `No extra usable pressure is verified. Scout, raise your own ${unit}, and protect your finish.` },
        { title: "Check next turn", body: stopCondition },
    ];
    return { rival, target, objective, reason, steps, summary, options, stopCondition, war,
        posture: rival.active ? "Emergency response" : rival.dominant ? "Keep prerequisite blocked" : "Pre-emptive deterrence" };
}

function rivalIntelligence(env, player, snapshot) {
    let cities = [];
    let diplomacy = null;
    try {
        cities = collectVisibleCities(env, player);
    } catch (error) {
        console.warn("bigwests-victory-watch: target collection failed", error);
        snapshot.warnings.push(`${env.Locale.compose(player.name)}: city targets unavailable. Scout and use the native progress screen.`);
    }
    try {
        diplomacy = collectDiplomacy(env, player, cities);
        snapshot.warnings.push(...diplomacy.warnings.map(warning => `${env.Locale.compose(player.name)}: ${warning}`));
    } catch (error) {
        console.warn("bigwests-victory-watch: diplomacy intelligence unavailable", error);
        snapshot.warnings.push(`${env.Locale.compose(player.name)}: ${error.message}. Open Diplomacy to validate deterrence options.`);
    }
    return { cities, diplomacy };
}

function explorationTargets(path, cities, diplomacy) {
    return cities.flatMap(city => {
        const infrastructure = city.structures.filter(structure => !structure.damaged && (path === "culture"
            ? structure.type === "BUILDING_TEMPLE"
            : path === "economic" ? ["BUILDING_FISHING_QUAY", "BUILDING_PORT"].includes(structure.type)
                : true));
        const eligibleMission = diplomacy?.actions.some(action => EXPLORATION[path].actions.includes(action.id)
            && action.cityTarget && action.cityIDs.includes(city.id));
        if (["culture", "economic"].includes(path) && !infrastructure.length && !eligibleMission) return [];
        return [{
            city: city.name, cityID: city.id, location: city.location, weight: infrastructure.length,
            kind: "Inspection candidate",
            evidence: `${infrastructure.length ? `Visible: ${infrastructure.map(item => item.name).join(", ")}` : "Currently visible settlement"}. ${EXPLORATION[path].caution}`,
            action: "Inspect this site before intervening; its actual Legacy Path contribution is unverified.",
        }];
    }).sort((a, b) => b.weight - a.weight || a.city.localeCompare(b.city));
}

function collectExplorationSnapshot(env, local) {
    if (!env.GameInfo.LegacyPaths || !env.GameInfo.AgeProgressionMilestones
        || typeof local.LegacyPaths?.getEnabledLegacyPaths !== "function") {
        throw new Error("Exploration Legacy Path data is unavailable in this ruleset; use the native progress screen");
    }
    const enabled = local.LegacyPaths.getEnabledLegacyPaths();
    if (!Array.isArray(enabled)) throw new Error("Enabled Exploration Legacy Paths are unavailable");
    const snapshot = { mode: "exploration", rivals: [], own: [], warnings: [], turn: env.Game.turn, pathCount: 0 };
    const definitions = [];
    const makeHash = value => typeof env.Database?.makeHash === "function" ? env.Database.makeHash(value) : undefined;
    const ageRows = [...env.GameInfo.LegacyPaths].filter(definition => (definition.Age ?? definition.AgeType) === "AGE_EXPLORATION");
    const isEnabled = definition => enabled.some(item => {
        const ids = [definition.$hash, definition.LegacyPathType, makeHash(definition.LegacyPathType)].filter(value => value !== undefined);
        // Native panels compare with loose equality against Database.makeHash.
        return ids.some(id => item?.legacyPath == id || item == id)
            || (item?.legacyPathClass !== undefined && item.legacyPathClass == makeHash(definition.LegacyPathClassType));
    });
    let rows = ageRows.filter(isEnabled);
    if (!rows.length && ageRows.length) {
        console.warn(`bigwests-victory-watch: no enabled-path match (${ageRows.length} Exploration rows, ${enabled.length} enabled entries: ${JSON.stringify(enabled.slice(0, 4))}); tracking all Exploration Legacy Paths`);
        rows = ageRows;
    }
    for (const definition of rows) {
        const path = PATHS.find(item => definition.LegacyPathClassType === item.classType.replace("VICTORY_CLASS_", "LEGACY_PATH_CLASS_"));
        if (!path) continue;
        if (definitions.some(item => item.path.id === path.id)) continue;
        try {
            const milestones = [...env.GameInfo.AgeProgressionMilestones]
                .filter(item => item.LegacyPathType === definition.LegacyPathType)
                .sort((a, b) => a.RequiredPathPoints - b.RequiredPathPoints);
            if (!milestones.length || milestones.some(item => !Number.isFinite(item.RequiredPathPoints) || item.RequiredPathPoints <= 0)
                || milestones.filter(item => item.FinalMilestone).length !== 1 || !milestones[milestones.length - 1].FinalMilestone) {
                throw new Error("Legacy Path milestone thresholds are unavailable or invalid");
            }
            definitions.push({ definition, path, milestones: milestones.map(item => item.RequiredPathPoints) });
        } catch (error) {
            console.warn("bigwests-victory-watch: legacy rules unavailable", error);
            snapshot.warnings.push(`${path.label}: ${error.message}. Check the game's Legacy Path details.`);
        }
    }
    snapshot.pathCount = definitions.length;
    if (!definitions.length) {
        snapshot.message = snapshot.warnings.length
            ? `Exploration intelligence unavailable: ${snapshot.warnings.join(" ")}`
            : `No supported Exploration Legacy Paths found (${ageRows.length} Exploration rows, ${enabled.length} enabled). Use the native progress screen.`;
        return snapshot;
    }
    const emittedEntries = new Set();
    for (const player of env.Players.getAlive()) {
        if (!player.isMajor) continue;
        const isLocal = player.id === local.id;
        if (!isLocal && (player.team === local.team || !local.Diplomacy.hasMet(player.id))) continue;
        const { cities, diplomacy } = isLocal ? { cities: [], diplomacy: null } : rivalIntelligence(env, player, snapshot);
        for (const { definition, path, milestones } of definitions) {
            try {
                if (typeof player.LegacyPaths?.getScore !== "function" || typeof player.LegacyPaths.getCompletedLegacyPaths !== "function") {
                    throw new Error("Legacy Path score or completion data is unavailable");
                }
                const points = finite(player.LegacyPaths.getScore(definition.LegacyPathType), "Legacy Path score");
                if (points < 0) throw new Error("Legacy Path score is invalid");
                const completedPaths = player.LegacyPaths.getCompletedLegacyPaths();
                if (!Array.isArray(completedPaths)) throw new Error("Legacy Path completion data is unavailable");
                const completed = completedPaths.some(type => type === definition.$hash || type === definition.LegacyPathType
                    || env.GameInfo.LegacyPaths.lookup?.(type)?.LegacyPathType === definition.LegacyPathType);
                const target = milestones[milestones.length - 1];
                const nextMilestone = milestones.find(value => value > points) ?? null;
                const previous = [...milestones].reverse().find(value => value <= points) ?? 0;
                const nearNext = nextMilestone !== null && (points - previous) / (nextMilestone - previous) >= 0.75;
                const entry = {
                    mode: "exploration", playerID: player.id, playerName: env.Locale.compose(player.name),
                    civilization: env.Locale.compose(env.GameInfo.Civilizations.lookup(player.civilizationType)?.Name ?? ""),
                    path: path.id, label: path.label, pathName: env.Locale.compose(definition.Name),
                    unit: EXPLORATION[path.id].unit, points, target, milestones, nextMilestone, completed,
                    ratio: points / target, tier: completed ? -1 : points >= target ? 3 : nearNext ? 2 : 1,
                    urgency: completed ? "Legacy Path completed" : points >= target ? "At final threshold"
                        : nearNext ? "Near next milestone" : "Legacy progress",
                    active: false, dominant: false, won: false, prereqs: [],
                    atWar: !isLocal && local.Diplomacy.isAtWarWith(player.id), diplomacy,
                    guidance: { caution: EXPLORATION[path.id].caution },
                    targets: isLocal || completed ? [] : explorationTargets(path.id, cities, diplomacy),
                };
                const entryKey = `${player.id}:${path.id}`;
                if (emittedEntries.has(entryKey)) continue;
                emittedEntries.add(entryKey);
                (isLocal ? snapshot.own : snapshot.rivals).push(entry);
            } catch (error) {
                console.warn("bigwests-victory-watch: legacy progress unavailable", error);
                snapshot.warnings.push(`${env.Locale.compose(player.name)} / ${path.label}: ${error.message}. Check the game's Legacy Path details.`);
            }
        }
    }
    snapshot.rivals.sort(compareThreats);
    const identityCounts = new Map();
    for (const rival of snapshot.rivals) {
        const identity = `${rival.playerName}\u0000${rival.civilization}`;
        identityCounts.set(identity, (identityCounts.get(identity) ?? 0) + 1);
    }
    for (const rival of snapshot.rivals) {
        const identity = `${rival.playerName}\u0000${rival.civilization}`;
        rival.displayName = identityCounts.get(identity) > 1
            ? `${rival.playerName} (Player ${rival.playerID})` : rival.playerName;
    }
    return snapshot;
}

export function collectSnapshot(env) {
    const age = env.GameInfo.Ages.lookup(env.Game.age);
    if (!["AGE_MODERN", "AGE_EXPLORATION"].includes(age?.AgeType)) {
        return { message: "Victory Watch supports Exploration Legacy Paths and Modern victories. Open it after entering the Exploration Age.", rivals: [], own: [], warnings: [] };
    }
    const localID = env.GameContext.localPlayerID;
    const local = env.Players.get(localID);
    if (!local?.Diplomacy) throw new Error("An active local player with diplomacy is required");
    if (age.AgeType === "AGE_EXPLORATION") return collectExplorationSnapshot(env, local);
    if (!env.GameInfo.VictoryTypes || typeof env.Game.VictoryManager.isCountdownVictoryEnabled !== "function") {
        throw new Error("This game version does not expose countdown victories. Victory Watch requires the 1.4+ victory system");
    }
    const definitions = [...env.GameInfo.VictoryTypes].map(definition => ({
        definition,
        path: PATHS.find(path => env.GameInfo.Victories.lookup(definition.VictoryType)?.VictoryClassType === path.classType),
    })).filter(({ definition, path }) => path && definition.FinalAge === "AGE_MODERN"
        && env.Game.VictoryManager.isCountdownVictoryEnabled(definition.VictoryType));
    if (!definitions.length) return { message: "No supported Modern Age victory paths are enabled in this game.", rivals: [], own: [], warnings: [] };
    const awarded = env.Game.VictoryManager.getVictories();
    const snapshot = { mode: "modern", rivals: [], own: [], warnings: [], turn: env.Game.turn, pathCount: definitions.length };
    for (const player of env.Players.getAlive()) {
        if (!player.isMajor) continue;
        const isLocal = player.id === localID;
        if (!isLocal && (player.team === local.team || !local.Diplomacy.hasMet(player.id))) continue;
        const { cities, diplomacy } = isLocal ? { cities: [], diplomacy: null } : rivalIntelligence(env, player, snapshot);
        for (const { definition, path } of definitions) {
            try {
                if (!player.Victories) throw new Error("Victory data is unavailable");
                const status = player.Victories.getVictoryCountdownStatus(definition.$hash);
                if (!status || !Array.isArray(status.prereqs) || typeof status.isDominant !== "boolean") {
                    throw new Error("Countdown status is unavailable");
                }
                const row = assessThreat({
                    playerID: player.id,
                    playerName: env.Locale.compose(player.name),
                    civilization: env.Locale.compose(env.GameInfo.Civilizations.lookup(player.civilizationType)?.Name ?? ""),
                    path: path.id,
                    label: path.label,
                    points: finite(player.Victories.getPointsForVictoryType(definition.$hash), "Victory points"),
                    target: finite(env.Game.VictoryManager.getCountdownVictoryDominanceScore(definition.$hash), "Dominance threshold"),
                    duration: finite(definition.CountdownDuration, "Countdown duration"),
                    turns: finite(status.turns, "Countdown progress"),
                    dominant: status.isDominant,
                    prereqs: status.prereqs.map(prereq => ({
                        description: env.Locale.compose(prereq.description),
                        current: finite(prereq.current, "Prerequisite progress"),
                        total: finite(prereq.total, "Prerequisite target"),
                    })),
                    won: awarded.some(victory => victory.victory === definition.$hash && victory.team === player.team),
                    atWar: !isLocal && local.Diplomacy.isAtWarWith(player.id),
                });
                row.guidance = GUIDANCE[path.id];
                row.diplomacy = diplomacy;
                row.targets = [];
                if (!isLocal && !row.won) {
                    try {
                        const scoring = player.Victories.getScoringForVictoryType(definition.$hash);
                        row.targets = buildTargets(path.id, cities, scoring, env.VictoryTrackerTypes);
                    } catch (error) {
                        console.warn("bigwests-victory-watch: scoring targets unavailable", error);
                        snapshot.warnings.push(`${row.playerName} / ${path.label}: scoring targets unavailable.`);
                    }
                }
                (isLocal ? snapshot.own : snapshot.rivals).push(row);
            } catch (error) {
                console.warn("bigwests-victory-watch: victory data failed", error);
                snapshot.warnings.push(`${env.Locale.compose(player.name)} / ${path.label}: ${error.message}. Use the native victory screen.`);
            }
        }
    }
    snapshot.rivals.sort(compareThreats);
    return snapshot;
}
