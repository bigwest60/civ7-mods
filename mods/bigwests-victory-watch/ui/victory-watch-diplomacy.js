export const DETERRENCE_ACTIONS = [
    { id: "specialists", type: "ESPIONAGE_SABOTAGE_WORKERS", label: "Sabotage Specialist Morale", channel: "Espionage", paths: ["science"], ages: ["AGE_EXPLORATION"], cityTarget: true,
        effect: "Disables Specialists in the selected settlement. This may lower non-center district yields below 40; verify the Legacy Path score afterward. Earned milestone rewards remain." },
    { id: "convert", type: "ESPIONAGE_CONVERT_POPULATION", label: "Convert Population", channel: "Espionage", paths: ["military"], ages: ["AGE_EXPLORATION"], cityTarget: true,
        effect: "Converts a settlement to your founded Religion. If it follows the rival's religion, this can remove their religious settlement-scoring bonus. Check the score; earned milestones remain." },
    { id: "riches", type: "ESPIONAGE_STEAL_RICHES", label: "Steal Riches", channel: "Espionage", paths: ["economic"], ages: ["AGE_EXPLORATION"], cityTarget: true, warOnly: true,
        effect: "Pillages Treasure Resource improvements in the target settlement and spawns your Treasure Convoy. Requires war. Previously delivered Treasure Fleet Points are not removed." },
    { id: "space", type: "ESPIONAGE_SABOTAGE_SPACE_PROGRAM", label: "Sabotage Space Program", channel: "Espionage", paths: ["science"],
        effect: "Slows launch-pad construction and the legacy Launch Satellite project. It does not damage completed pads, erase research, or directly stop a running countdown." },
    { id: "artifacts", type: "ESPIONAGE_FAKE_ARTIFACTS", label: "Spread Rumors of Fake Artifacts", channel: "Espionage", paths: ["culture"],
        effect: "Suppresses displayed artifact yields. Carried-over artifact Tourism is not erased; this is not a verified cultural countdown stop." },
    { id: "shipping", type: "ESPIONAGE_SABOTAGE_SHIPPING", label: "Sabotage Shipping", channel: "Espionage", paths: ["economic"], cityTarget: true,
        effect: "Destroys ports and rail stations in the selected city. Check the live mission description; disruption slows logistics, not already-earned GDP." },
    { id: "military", type: "ESPIONAGE_MILITARY_SABOTAGE", label: "Military Sabotage", channel: "Espionage", paths: ["military"],
        effect: "Weakens rival military units while its effect is active. It supports a battle; it neither captures settlements nor removes their Dominion by itself." },
    { id: "positions", type: "ESPIONAGE_INFILTRATE_ENEMY_POSITIONS", label: "Infiltrate Enemy Positions", channel: "Espionage", paths: ["military"], warOnly: true,
        effect: "A wartime siege-combat advantage against rival units. Use it to support a planned battle, not as a standalone victory blocker." },
    { id: "revolt", type: "ESPIONAGE_IDEOLOGICAL_REVOLT", label: "Ideological Revolt", channel: "Espionage", paths: ["science", "culture", "economic", "military"], cityTarget: true,
        effect: "Damages up to four buildings in a qualifying city. You cannot select which buildings are hit: do not count on disabling a launch pad or removing Wonder Tourism." },
    { id: "vision", type: "ESPIONAGE_MILITARY_INFILTRATION", label: "Military Infiltration", channel: "Espionage", paths: ["science", "culture", "economic", "military"],
        effect: "Grants commander vision. It can help reconnaissance, but does not reveal every city or directly change victory progress." },
    { id: "steal-tech", type: "ESPIONAGE_STEAL_TECH", label: "Steal Technological Advancement", channel: "Espionage", paths: ["science"],
        effect: "Gains a technology or Science for you; the rival keeps its technology and earned Innovation. A self-development option, not a countdown reset." },
    { id: "steal-civic", type: "ESPIONAGE_STEAL_CIVIC", label: "Steal Government Secrets", channel: "Espionage", paths: ["culture"],
        effect: "Gains a civic or Culture for you; the rival keeps its civic and earned Tourism. This is not theft of its victory score." },
    { id: "research", type: "SABOTAGE_RESEARCH", label: "Hinder Research", channel: "Sanction", paths: ["science"],
        effect: "Reduces future Science income. It does not undo completed research, launches, or an existing science countdown." },
    { id: "civics", type: "SABOTAGE_CIVIC_STUDY", label: "Hinder Civic Study", channel: "Sanction", paths: ["culture"],
        effect: "Reduces future Culture income. Culture yield is not Tourism; existing wonders, artifacts, and countdown progress remain." },
    { id: "morale", type: "SABOTAGE_MORALE", label: "Hinder Morale", channel: "Sanction", paths: ["culture"],
        effect: "Reduces Happiness income, potentially slowing future celebrations. Already-earned celebration Tourism is not removed." },
    { id: "finances", type: "SABOTAGE_TREASURY", label: "Hinder Finances", channel: "Sanction", paths: ["economic"],
        effect: "Reduces Gold income. Gold is not GDP; a gold sanction is not an automatic GDP rollback." },
    { id: "production", type: "SABOTAGE_MILITARY_PRODUCTION", label: "Hinder Military Production", channel: "Sanction", paths: ["military"],
        effect: "Slows training military units. Existing armies, conquered settlements, and their Dominion remain until you contest them." },
    { id: "counterspy", type: "COUNTER_SPY", label: "Counter Spy", channel: "Defense", paths: ["science", "culture", "economic", "military"],
        effect: "Protect your finish against espionage. Check Diplomacy for its current cost and coverage; it does not stop this rival's countdown." },
];

function preparation(env, definition, lastStageDuration, elapsed = 0, completionScore) {
    const duration = completionScore ?? env.Game.Diplomacy.modifyByGameSpeed(definition.BaseDuration);
    const random = env.Game.Diplomacy.modifyByGameSpeed(definition.RandomInitialProgress);
    if (![duration, random, lastStageDuration, elapsed].every(Number.isFinite)
        || duration < lastStageDuration || random < 0 || elapsed < 0) {
        throw new Error("Mission preparation timing is unavailable");
    }
    if (elapsed > 0 && elapsed >= duration - lastStageDuration) {
        throw new Error("Mission is still preparing beyond its estimated window; timing is unverified");
    }
    const max = Math.max(0, duration - lastStageDuration - elapsed);
    return { min: Math.max(0, max - random), max };
}

export function collectDiplomacy(env, player, cities) {
    const diplomacy = env.Game.Diplomacy;
    const statuses = env.DiplomacyProjectStatus;
    const noTarget = env.DiplomacyActionTargetTypes?.NO_DIPLOMACY_TARGET;
    const noGroup = env.DiplomacyActionGroups?.NO_DIPLOMACY_ACTION_GROUP;
    if (!diplomacy?.getProjectDataForUI || !env.GameInfo.DiplomacyActions
        || statuses?.PROJECT_AVAILABLE === undefined || statuses.PROJECT_ACTIVE === undefined
        || noTarget === undefined || noGroup === undefined) {
        throw new Error("Diplomacy action availability is unavailable");
    }
    const localID = env.GameContext.localPlayerID;
    const local = env.Players.get(localID);
    const projects = diplomacy.getProjectDataForUI(localID, player.id, noTarget, noGroup, -1, noTarget);
    if (!Array.isArray(projects)) throw new Error("Diplomacy action list is unavailable");
    const warnings = [];
    const warn = (label, error) => {
        console.warn(`bigwests-victory-watch: ${label}`, error);
        warnings.push(`${label}: ${error.message}. Check Diplomacy.`);
    };
    let events = [];
    try {
        if (typeof diplomacy.getPlayerEvents !== "function") throw new Error("Ongoing mission data is unavailable");
        const allEvents = diplomacy.getPlayerEvents(localID);
        if (!Array.isArray(allEvents)) throw new Error("Ongoing mission data is unavailable");
        events = allEvents.filter(event => event.initialPlayer === localID && event.targetPlayer === player.id);
    } catch (error) {
        warn("Ongoing diplomacy", error);
    }
    let war = { status: "unknown", reason: "War eligibility unavailable; check Diplomacy." };
    try {
        if (local.Diplomacy.isAtWarWith(player.id)) {
            war = { status: "at-war", reason: "Already at war; inspect war support and defenses." };
        } else {
            if (typeof local.Diplomacy.canDeclareWarOn !== "function") throw new Error("War eligibility is unavailable");
            const result = local.Diplomacy.canDeclareWarOn(player.id);
            if (typeof result?.Success !== "boolean") throw new Error("War eligibility is unavailable");
            war = {
                status: result.Success && local.isTurnActive !== false ? "available" : "blocked",
                reason: local.isTurnActive === false ? "Wait for your active turn."
                    : result.FailureReasons?.map(reason => env.Locale.compose(reason)).join(" ")
                        || (result.Success ? "Declaration permitted; review formal/surprise war costs and allies first." : "Declaration blocked; check Diplomacy."),
            };
        }
    } catch (error) {
        warn("War eligibility", error);
    }
    const age = env.GameInfo.Ages.lookup(env.Game.age)?.AgeType;
    const actions = DETERRENCE_ACTIONS.filter(action => !action.ages || action.ages.includes(age)).map(action => {
        const type = `DIPLOMACY_ACTION_${action.type}`;
        const definition = env.GameInfo.DiplomacyActions.lookup(type);
        const result = {
            ...action, status: "absent", reason: "Not present in the current rules.",
            cost: null, preparation: null, effectActive: false, cityIDs: [],
        };
        if (!definition) return result;
        result.label = env.Locale.compose(definition.Name);
        const project = projects.find(project => project.actionTypeName === type);
        const event = events.find(event => event.actionTypeName === type || event.actionType === definition.$hash);
        if (event || project?.projectStatus === statuses.PROJECT_ACTIVE) {
            result.status = "active";
            result.reason = "Already running; effect phase unverified.";
            if (event) {
                try {
                    const stage = diplomacy.getActiveStage(event.uniqueID);
                    const stages = diplomacy.getStages(event.uniqueID);
                    if (stage?.stageType === undefined || !Array.isArray(stages) || !stages.length
                        || stages[0].stageType === undefined || !stages.some(item => item.stageType === stage.stageType)) {
                        throw new Error("Mission phase is unavailable");
                    }
                    result.effectActive = stage.stageType !== stages[0].stageType || action.channel !== "Espionage";
                    result.reason = result.effectActive ? "Its effect is in force." : "Mission preparing; not yet affecting the target.";
                    if (!result.effectActive) {
                        if (!Number.isFinite(event.completionScore)) throw new Error("Ongoing mission timing is unavailable");
                        result.preparation = preparation(env, definition, event.lastStageDuration,
                            env.Game.turn - event.gameTurnStart, event.completionScore);
                    }
                } catch (error) {
                    warn(action.label, error);
                }
            }
        } else if (project) {
            const target = project.targetList1?.find(target => target.targetID === player.id);
            result.cost = Number.isFinite(target?.costYieldD) && target.costYieldD >= 0 ? target.costYieldD : null;
            if (project.projectStatus === statuses.PROJECT_AVAILABLE && target && local.isTurnActive !== false) {
                result.status = "available";
                result.reason = "Ready to start; Diplomacy makes the final check.";
            } else {
                result.status = project.projectStatus === statuses.PROJECT_NOT_UNLOCKED ? "locked" : "blocked";
                result.reason = local.isTurnActive === false ? "Wait for your active turn."
                    : project.resultData?.FailureReasons?.map(reason => env.Locale.compose(reason)).join(" ")
                        || "Unavailable against this leader; check unlocks, Influence, relationships, and active-action limits in Diplomacy.";
            }
        } else {
            result.status = "blocked";
            result.reason = "Not offered against this leader; check unlocks and relationships in Diplomacy.";
        }
        if (action.warOnly && !local.Diplomacy.isAtWarWith(player.id) && result.status === "available") {
            result.status = "blocked";
            result.reason = "Requires an existing war.";
        }
        if (action.cityTarget) {
            // Match only known city IDs. Never read target names, plots, or hidden city objects.
            result.cityIDs = (project?.targetList2 ?? [])
                .filter(target => target.parameterName === "City" && cities.some(city => city.id === target.targetID))
                .map(target => target.targetID);
        }
        if (action.channel === "Espionage" && result.status !== "active" && project) {
            try {
                result.preparation = preparation(env, definition, project.lastStageDuration);
            } catch (error) {
                warn(action.label, error);
            }
        }
        return result;
    });
    return { actions, war, warnings };
}
