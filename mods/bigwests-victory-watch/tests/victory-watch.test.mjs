import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { DETERRENCE_ACTIONS, collectDiplomacy } from "../ui/victory-watch-diplomacy.js";
import { PATHS, assessThreat, buildTargets, collectSnapshot, collectVisibleCities, compareThreats, raceAdvice, buildActionPlan, unitFor } from "../ui/victory-watch-model.js";

const trackers = { VICTORY_TRACKER_WONDER: 1, VICTORY_TRACKER_SETTLEMENT: 2, VICTORY_TRACKER_GREAT_WORK: 3 };
const row = overrides => assessThreat({
    playerID: 1, path: "science", points: 80, target: 100,
    duration: 5, turns: 0, dominant: false, prereqs: [], won: false, ...overrides,
});
const city = (id, x, structures = []) => ({ id: { id, owner: 1 }, owner: 1, name: `City ${id}`, location: { x, y: 0 }, structures });
const structure = (id, type, x, damaged = false) => ({ id: { id }, type, location: { x, y: 0 }, damaged });

function fixture() {
    const definitions = PATHS.map((path, index) => ({
        VictoryType: path.id, FinalAge: "AGE_MODERN", $hash: index + 1, CountdownDuration: 5,
    }));
    const player = id => ({
        id, team: id, isMajor: true, name: `Leader ${id}`, civilizationType: `CIV_${id}`,
        isTurnActive: true,
        Diplomacy: { hasMet: other => other !== 3, isAtWarWith: other => other === 1,
            canDeclareWarOn: () => ({ Success: true, FailureReasons: [] }) },
        Cities: { getCities: () => [] },
        Constructibles: { getConstructibles: () => [] },
        Victories: {
            getVictoryCountdownStatus: () => ({ isDominant: false, turns: 0, prereqs: [] }),
            getPointsForVictoryType: () => 50,
            getScoringForVictoryType: () => [],
        },
    });
    const players = [0, 1, 2, 3, 4].map(player);
    players[2].team = 0;
    players[4].isMajor = false;
    const actions = DETERRENCE_ACTIONS.map((action, index) => ({
        DiplomacyActionType: `DIPLOMACY_ACTION_${action.type}`, $hash: index + 100,
        Name: action.label, BaseDuration: 25, RandomInitialProgress: 6,
    }));
    const projects = [];
    const events = [];
    const env = {
        Game: { age: 3, turn: 100, VictoryManager: {
            getVictories: () => [],
            isCountdownVictoryEnabled: () => true,
            getCountdownVictoryDominanceScore: () => 100,
        } },
        DiplomacyProjectStatus: { PROJECT_AVAILABLE: 0, PROJECT_ACTIVE: 1, PROJECT_BLOCKED: 2, PROJECT_NOT_UNLOCKED: 3 },
        DiplomacyActionTargetTypes: { NO_DIPLOMACY_TARGET: 0 },
        DiplomacyActionGroups: { NO_DIPLOMACY_ACTION_GROUP: 0 },
        GameContext: { localPlayerID: 0 },
        GameInfo: {
            Ages: { lookup: () => ({ AgeType: "AGE_MODERN" }) },
            VictoryTypes: definitions,
            Victories: { lookup: type => ({ VictoryClassType: PATHS.find(path => path.id === type).classType }) },
            Civilizations: { lookup: type => ({ Name: type }) },
            Constructibles: { lookup: type => ({ ConstructibleType: type, Name: type }) },
            DiplomacyActions: { lookup: type => actions.find(action => action.DiplomacyActionType === type || action.$hash === type) },
        },
        Players: { get: id => players[id], getAlive: () => players },
        Locale: { compose: value => String(value) },
        GameplayMap: {
            getRevealedState: (_player, x) => x < 0 ? 0 : x === 5 ? 1 : 2,
            getOwningCityFromXY: x => ({ owner: 1, id: x }),
        },
        RevealedStates: { HIDDEN: 0, REVEALED: 1, VISIBLE: 2 },
        VictoryTrackerTypes: trackers,
    };
    env.Game.Diplomacy = {
        getProjectDataForUI: () => projects,
        getPlayerEvents: () => events,
        modifyByGameSpeed: turns => turns,
        getActiveStage: () => ({ stageType: 0 }),
        getStages: () => [{ stageType: 0 }, { stageType: 1 }],
    };
    return { env, players, actions, projects, events };
}

function project(id, overrides = {}) {
    const action = DETERRENCE_ACTIONS.find(action => action.id === id);
    return {
        actionTypeName: `DIPLOMACY_ACTION_${action.type}`, projectStatus: 0, lastStageDuration: 15,
        targetList1: [{ targetID: 1, costYieldD: 240 }], targetList2: [],
        resultData: { FailureReasons: [] }, ...overrides,
    };
}

function explorationFixture(base = fixture()) {
    const { env, players } = base;
    const names = { science: "Enlightenment", culture: "Toshakhana", economic: "Treasure Fleet", military: "Non Sufficit Orbis" };
    const thresholds = { science: [1, 3, 5], culture: [6, 9, 12], economic: [10, 20, 30], military: [4, 8, 12] };
    env.GameInfo.Ages.lookup = () => ({ AgeType: "AGE_EXPLORATION" });
    env.GameInfo.LegacyPaths = PATHS.map((path, index) => ({
        LegacyPathType: `LEGACY_PATH_EXPLORATION_${path.id.toUpperCase()}`, Age: "AGE_EXPLORATION",
        LegacyPathClassType: path.classType.replace("VICTORY_CLASS_", "LEGACY_PATH_CLASS_"),
        Name: names[path.id], $hash: index + 200,
    }));
    env.GameInfo.AgeProgressionMilestones = env.GameInfo.LegacyPaths.flatMap((definition, index) =>
        thresholds[PATHS[index].id].map((points, step) => ({
            LegacyPathType: definition.LegacyPathType, RequiredPathPoints: points, FinalMilestone: step === 2,
        })));
    for (const player of players) {
        player.legacyScores = Object.fromEntries(env.GameInfo.LegacyPaths.map(definition => [definition.LegacyPathType, 0]));
        player.completedPaths = [];
        player.enabledLegacyPaths = env.GameInfo.LegacyPaths.map(definition => ({ legacyPath: definition.$hash }));
        player.LegacyPaths = {
            getEnabledLegacyPaths: () => player.enabledLegacyPaths,
            getScore: type => player.legacyScores[type],
            getCompletedLegacyPaths: () => player.completedPaths,
        };
    }
    return base;
}

test("Exploration reads enabled Legacy Paths without calling any Modern victory APIs", () => {
    const { env, players } = explorationFixture();
    env.Game.VictoryManager = new Proxy({}, { get() { throw new Error("Modern API accessed"); } });
    players[3].LegacyPaths.getScore = () => { throw new Error("Unmet rival accessed"); };
    players[2].LegacyPaths.getScore = () => { throw new Error("Teammate accessed"); };
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.mode, "exploration");
    assert.equal(snapshot.pathCount, 4);
    assert.equal(snapshot.own.length, 4);
    assert.equal(snapshot.rivals.length, 4);
    assert.equal(snapshot.warnings.length, 0);
    assert.ok(snapshot.rivals.every(row => row.playerID === 1 && !row.active && !row.won));
    assert.equal(snapshot.rivals.find(row => row.path === "culture").unit, "displayed Relics");
    assert.equal(snapshot.rivals.find(row => row.path === "economic").pathName, "Treasure Fleet");
});

test("Exploration honors live thresholds, enabled paths, and the exact near-milestone boundary", () => {
    const { env, players } = explorationFixture();
    players[0].enabledLegacyPaths = [{ legacyPath: 200 }];
    const milestones = env.GameInfo.AgeProgressionMilestones.filter(item => item.LegacyPathType.endsWith("SCIENCE"));
    milestones[0].RequiredPathPoints = 4;
    milestones[1].RequiredPathPoints = 8;
    milestones[2].RequiredPathPoints = 16;
    players[1].legacyScores.LEGACY_PATH_EXPLORATION_SCIENCE = 2.999;
    let snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 1);
    assert.equal(snapshot.rivals[0].tier, 1);
    players[1].legacyScores.LEGACY_PATH_EXPLORATION_SCIENCE = 3;
    snapshot = collectSnapshot(env);
    assert.deepEqual(snapshot.rivals[0].milestones, [4, 8, 16]);
    assert.equal(snapshot.rivals[0].target, 16);
    assert.equal(snapshot.rivals[0].nextMilestone, 4);
    assert.equal(snapshot.rivals[0].tier, 2);
    assert.match(buildActionPlan(snapshot.rivals, snapshot.own[0]).reason, /1 to next score threshold \(4\)/);
});

test("completed Exploration paths remain completed even if their current score falls", () => {
    const { env, players } = explorationFixture();
    players[1].completedPaths = [200];
    const snapshot = collectSnapshot(env);
    const science = snapshot.rivals.find(row => row.path === "science");
    assert.equal(science.completed, true);
    assert.equal(science.points, 0);
    assert.equal(science.targets.length, 0);
    assert.notEqual(buildActionPlan(snapshot.rivals, snapshot.own[0]).rival.path, "science");
    assert.equal(buildActionPlan([science], snapshot.own[0]), null);
    assert.match(raceAdvice(snapshot.own[0], science), /earned rewards cannot be taken back/);
});

test("a final-threshold score alone is not falsely labeled as an awarded Legacy Path", () => {
    const { env, players } = explorationFixture();
    players[1].legacyScores.LEGACY_PATH_EXPLORATION_SCIENCE = 5;
    const rival = collectSnapshot(env).rivals[0];
    assert.equal(rival.completed, false);
    assert.equal(rival.urgency, "At final threshold");
    assert.equal(rival.nextMilestone, null);
    assert.match(buildActionPlan([rival], null).steps[0].body, /cannot establish which earlier rewards/);
});

test("Exploration failures are explicit and never reassuring zero scores", t => {
    t.mock.method(console, "warn", () => {});
    const { env, players } = explorationFixture();
    players[1].legacyScores.LEGACY_PATH_EXPLORATION_SCIENCE = NaN;
    players[1].legacyScores.LEGACY_PATH_EXPLORATION_CULTURE = -1;
    let snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 2);
    assert.match(snapshot.warnings.join(" "), /Legacy Path score/);
    delete players[1].LegacyPaths.getCompletedLegacyPaths;
    snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 0);
    assert.match(snapshot.warnings.join(" "), /completion data is unavailable/);
    delete env.GameInfo.LegacyPaths;
    assert.throws(() => collectSnapshot(env), /Legacy Path data is unavailable/);
});

test("disabled or invalid Exploration rules do not become Modern countdowns", t => {
    t.mock.method(console, "warn", () => {});
    const { env, players } = explorationFixture();
    players[0].enabledLegacyPaths = [];
    const fallback = collectSnapshot(env);
    assert.equal(fallback.pathCount, 4, "unmatched enabled list falls back to all Exploration paths");
    env.GameInfo.LegacyPaths.forEach(definition => { definition.Age = "AGE_MODERN"; });
    assert.match(collectSnapshot(env).message, /No supported Exploration Legacy Paths found \(0 Exploration rows/);
    env.GameInfo.LegacyPaths.forEach(definition => { definition.Age = "AGE_EXPLORATION"; });
    players[0].enabledLegacyPaths = [{ legacyPath: 200 }];
    env.GameInfo.AgeProgressionMilestones = [];
    assert.match(collectSnapshot(env).message, /thresholds are unavailable or invalid/);
});

test("Exploration matches live enabled paths by Database.makeHash and resolves completed hashes via lookup", t => {
    const warn = t.mock.method(console, "warn", () => {});
    const { env, players } = explorationFixture();
    const hash = type => -1000 - env.GameInfo.LegacyPaths.findIndex(definition => definition.LegacyPathType === type);
    env.Database = { makeHash: hash };
    env.GameInfo.LegacyPaths.forEach(definition => { delete definition.$hash; });
    env.GameInfo.LegacyPaths.lookup = value => env.GameInfo.LegacyPaths.find(definition => hash(definition.LegacyPathType) === value);
    players[0].enabledLegacyPaths = [{ legacyPath: String(hash("LEGACY_PATH_EXPLORATION_CULTURE")) }];
    players[1].completedPaths = [hash("LEGACY_PATH_EXPLORATION_CULTURE")];
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.pathCount, 1);
    assert.equal(snapshot.rivals[0].path, "culture");
    assert.equal(snapshot.rivals[0].completed, true);
    assert.equal(warn.mock.callCount(), 0);
});

test("Exploration emits one row per rival and path and disambiguates identical leader/civilization names", () => {
    const { env, players } = explorationFixture();
    const duplicate = { ...env.GameInfo.LegacyPaths[0], LegacyPathType: "LEGACY_PATH_EXPLORATION_SCIENCE_DUPLICATE" };
    env.GameInfo.LegacyPaths.push(duplicate);
    env.GameInfo.AgeProgressionMilestones.push(
        ...env.GameInfo.AgeProgressionMilestones
            .filter(item => item.LegacyPathType === env.GameInfo.LegacyPaths[0].LegacyPathType)
            .map(item => ({ ...item, LegacyPathType: duplicate.LegacyPathType })),
    );
    players[1].name = "Ashoka";
    players[1].civilizationType = "CIV_CHOLA";
    players[2].name = "Ashoka";
    players[2].civilizationType = "CIV_CHOLA";
    players[2].team = 2;
    env.Players.getAlive = () => [...players, players[1]];

    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.pathCount, 4);
    assert.equal(snapshot.own.length, 4);
    assert.equal(snapshot.rivals.length, 8, "duplicate player records do not duplicate their path rows");
    assert.deepEqual(
        [...new Set(snapshot.rivals.filter(row => row.playerID === 1 || row.playerID === 2).map(row => row.displayName))].sort(),
        ["Ashoka (Player 1)", "Ashoka (Player 2)"],
    );
    assert.equal(new Set(snapshot.rivals.map(row => `${row.playerID}:${row.path}`)).size, snapshot.rivals.length);
});

test("Exploration candidate collection never inspects hidden cities or structures", () => {
    const { env, players } = explorationFixture();
    const secret = x => ({ location: { x, y: 0 },
        get name() { throw new Error("Hidden name read"); }, get owner() { throw new Error("Hidden owner read"); } });
    players[1].Cities.getCities = () => [city(1, 1), secret(-1), secret(5)];
    players[1].Constructibles.getConstructibles = () => [
        structure(11, "BUILDING_TEMPLE", 1),
        { location: { x: 5, y: 0 }, get type() { throw new Error("Fogged structure read"); } },
    ];
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.warnings.length, 0);
    const culture = snapshot.rivals.find(row => row.path === "culture");
    assert.equal(culture.targets.length, 1);
    assert.equal(culture.targets[0].kind, "Inspection candidate");
    assert.match(culture.targets[0].evidence, /does not prove a Relic is inside/);
    assert.ok(snapshot.rivals.flatMap(row => row.targets).every(target => target.cityID === 1 && target.weight < 40));
});

test("Exploration plans cover all four paths with concrete steps and no Modern counter claims", () => {
    const { env } = explorationFixture();
    const snapshot = collectSnapshot(env);
    for (const rival of snapshot.rivals) {
        const plan = buildActionPlan([rival], snapshot.own.find(row => row.path === "economic"));
        assert.equal(plan.mode, "exploration");
        assert.equal(plan.steps.length, 7);
        assert.equal(new Set(plan.steps.map(step => step.id)).size, 7);
        assert.equal(plan.summary.length, 3);
        for (const step of plan.steps) {
            assert.ok(step.how.length && step.how.every(line => line.length > 10));
            assert.ok(step.body.length && step.check.length);
            assert.doesNotMatch(step.how.join(" "), /undefined|null/);
        }
        assert.match(plan.steps.find(step => step.id === "competition").body, /Your Treasure Fleet/);
        assert.match(plan.steps.find(step => step.id === "competition").body, /does not raise the rival's thresholds/);
        assert.doesNotMatch(JSON.stringify({ steps: plan.steps, options: plan.options, summary: plan.summary }),
            /Innovation|Tourism|GDP|Dominion|Launch Pad|Fake Artifacts/);
        assert.match(plan.stopCondition, /Already-earned rewards cannot be revoked/);
        assert.ok(plan.options.every(option => !["space", "artifacts", "shipping", "revolt"].includes(option.id)));
    }
});

test("Exploration city espionage uses live Target/Confirm and wartime Steal Riches eligibility", () => {
    const { env, players, projects } = explorationFixture();
    players[1].Cities.getCities = () => [city(1, 1)];
    projects.push(project("specialists", { targetList2: [{ targetID: 1, parameterName: "City" }] }),
        project("riches", { targetList2: [{ targetID: 1, parameterName: "City" }] }));
    let snapshot = collectSnapshot(env);
    const science = buildActionPlan([snapshot.rivals.find(row => row.path === "science")], snapshot.own[0]);
    assert.match(science.steps[2].title, /Sabotage Specialist Morale/);
    assert.match(science.steps[2].how.join(" "), /"Target".*City 1.*"Confirm" \(240 Influence\)/);
    let economic = buildActionPlan([snapshot.rivals.find(row => row.path === "economic")], snapshot.own[0]);
    assert.match(economic.steps[2].title, /Steal Riches/);
    assert.match(economic.steps[2].body, /Previously delivered Treasure Fleet Points are not removed/);
    players[0].Diplomacy.isAtWarWith = () => false;
    players[0].Diplomacy.canDeclareWarOn = () => ({ Success: false, FailureReasons: ["Peace treaty"] });
    snapshot = collectSnapshot(env);
    economic = buildActionPlan([snapshot.rivals.find(row => row.path === "economic")], snapshot.own[0]);
    assert.equal(economic.options.find(option => option.id === "riches").usable, false);
    assert.doesNotMatch(economic.steps[2].how.join(" "), /Click "Declare War"|choose "Pillage"|intercept it/);
    assert.match(economic.steps[2].how.join(" "), /Peace treaty/);
});

test("Exploration espionage requires a currently visible eligible city and never reads hidden target names", () => {
    const { env, projects } = explorationFixture();
    projects.push(project("specialists", { targetList2: [{
        targetID: 99, parameterName: "City",
        get name() { throw new Error("Hidden target name read"); },
        get location() { throw new Error("Hidden target location read"); },
    }] }));
    const snapshot = collectSnapshot(env);
    const plan = buildActionPlan([snapshot.rivals.find(row => row.path === "science")], snapshot.own[0]);
    const option = plan.options.find(option => option.id === "specialists");
    assert.equal(option.usable, false);
    assert.equal(option.statusLabel, "Scout a city first");
    assert.doesNotMatch(plan.steps[2].title, /Start Sabotage/);
    assert.match(plan.steps[3].how.join(" "), /needs a visible city/);
});

test("Exploration recon-only missions cannot become the primary counter and Modern omits age-only actions", () => {
    const { env, projects } = explorationFixture();
    projects.push(project("vision"));
    const snapshot = collectSnapshot(env);
    const plan = buildActionPlan([snapshot.rivals.find(row => row.path === "science")], snapshot.own[0]);
    assert.doesNotMatch(plan.steps[2].title, /Military Infiltration/);
    env.GameInfo.Ages.lookup = () => ({ AgeType: "AGE_MODERN" });
    const modern = collectSnapshot(env);
    assert.ok(modern.rivals.every(row => !row.diplomacy.actions.some(action => ["specialists", "convert", "riches"].includes(action.id))));
    assert.ok(buildActionPlan(modern.rivals, modern.own[0]).options.every(option => !option.ages));
});

test("active countdowns rank before near thresholds; shortest countdown first", () => {
    const rows = [row({ points: 999 }), row({ dominant: true, turns: 1 }), row({ dominant: true, turns: 4 })].sort(compareThreats);
    assert.deepEqual(rows.map(item => item.turns), [4, 1, 0]);
    assert.equal(rows[0].remaining, 1);
});

test("75% advisory boundary is exact, and a missing/zero threshold is not a zero-turn prediction", () => {
    assert.equal(row({ points: 74.999 }).tier, 0);
    assert.equal(row({ points: 75 }).tier, 1);
    assert.equal(row({ target: 0 }).ratio, null);
    assert.equal(row({ target: 0 }).active, false);
    assert.equal(row({ duration: 9, turns: 11, dominant: true }).remaining, 0);
});

test("dominance with an unmet launch-pad prerequisite is blocked, not an active countdown", () => {
    const blocked = row({ dominant: true, turns: 4, prereqs: [{ current: 0, total: 1 }] });
    assert.equal(blocked.active, false);
    assert.equal(blocked.tier, 2);
    assert.equal(blocked.urgency, "Prerequisite blocked");
    assert.ok(compareThreats(row({ dominant: true }), blocked) < 0);
});

test("race comparisons only compare active countdowns and explicitly warn about ties", () => {
    const own = row({ dominant: true, turns: 2 });
    assert.match(raceAdvice(own, row({ dominant: true, turns: 4 })), /2 turn\(s\) before/);
    assert.match(raceAdvice(own, row({ dominant: true, turns: 2 })), /turn order/);
    assert.match(raceAdvice(own, row({ dominant: true, turns: 1 })), /1 turn\(s\) ahead/);
    assert.match(raceAdvice(row(), row({ dominant: true })), /no running countdown/);
    assert.match(raceAdvice(own, row()), /not an estimated victory date/);
    assert.match(raceAdvice(own, row({ won: true })), /already been awarded/);
});

test("collects all four paths, excluding self, teammates, unmet leaders and minor powers from rivals", () => {
    const { env, players } = fixture();
    players[3].Victories.getPointsForVictoryType = () => { throw new Error("Unmet data must not be read"); };
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 4);
    assert.equal(snapshot.own.length, 4);
    assert.deepEqual([...new Set(snapshot.rivals.map(item => item.playerID))], [1]);
    assert.equal(snapshot.warnings.length, 0);
    assert.equal(snapshot.rivals[0].atWar, true);
});

test("enabled paths and game-provided thresholds/durations are honored", () => {
    const { env } = fixture();
    env.Game.VictoryManager.isCountdownVictoryEnabled = type => type === "science";
    env.Game.VictoryManager.getCountdownVictoryDominanceScore = () => 137;
    env.GameInfo.VictoryTypes[0].CountdownDuration = 8;
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 1);
    assert.equal(snapshot.pathCount, 1);
    assert.equal(snapshot.rivals[0].target, 137);
    assert.equal(snapshot.rivals[0].duration, 8);
});

test("pre-Modern, disabled paths, and legacy APIs produce distinct explicit states", () => {
    const { env } = fixture();
    env.GameInfo.Ages.lookup = () => ({ AgeType: "AGE_ANTIQUITY" });
    assert.match(collectSnapshot(env).message, /after entering/);
    env.GameInfo.Ages.lookup = () => ({ AgeType: "AGE_MODERN" });
    env.Game.VictoryManager.isCountdownVictoryEnabled = () => false;
    assert.match(collectSnapshot(env).message, /No supported/);
    delete env.GameInfo.VictoryTypes;
    assert.throws(() => collectSnapshot(env), /1.4/);
});

test("hidden and fogged city names and buildings are never inspected or rendered", () => {
    const { env, players } = fixture();
    const secret = x => ({
        location: { x, y: 0 },
        get name() { throw new Error("Hidden city name inspected"); },
        get owner() { throw new Error("Hidden city ownership inspected"); },
    });
    const hiddenStructure = x => ({
        location: { x, y: 0 },
        get type() { throw new Error("Hidden building type inspected"); },
    });
    players[1].Cities.getCities = () => [city(1, 1), secret(-1), secret(5)];
    players[1].Constructibles.getConstructibles = () => [
        structure(11, "BUILDING_LAUNCH_PAD", 1), hiddenStructure(-1), hiddenStructure(5),
    ];
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.warnings.length, 0);
    const science = snapshot.rivals.find(item => item.path === "science");
    assert.equal(science.targets.length, 1);
    assert.equal(science.targets[0].city, "City 1");
    assert.doesNotMatch(JSON.stringify(snapshot), /Hidden city|Hidden building/);
});

test("visible infrastructure with a hidden city center is not attributed to a secret city", () => {
    const { env, players } = fixture();
    players[1].Cities.getCities = () => [city(1, -1)];
    players[1].Constructibles.getConstructibles = () => [structure(11, "BUILDING_LAUNCH_PAD", 1)];
    assert.deepEqual(collectVisibleCities(env, players[1]), []);
});

test("constructibles belonging to another player are not assigned to a rival city", () => {
    const { env, players } = fixture();
    players[1].Cities.getCities = () => [city(1, 1)];
    players[1].Constructibles.getConstructibles = () => [structure(11, "BUILDING_LAUNCH_PAD", 1)];
    env.GameplayMap.getOwningCityFromXY = () => ({ owner: 2, id: 1 });
    assert.equal(collectVisibleCities(env, players[1])[0].structures.length, 0);
});

test("culture targets sum only linked wonder entries, without pretending artifacts belong to a museum", () => {
    const cities = [{ id: 7, name: "Known City", location: { x: 1, y: 1 },
        structures: [{ id: 10, name: "Known Wonder" }, { id: 11, name: "Museum" }] }];
    const scoring = [
        { trackerType: 1, id: 10, points: 12 },
        { trackerType: 1, id: 10, points: 3 },
        { trackerType: 1, id: 999, points: 50 },
        { trackerType: 3, id: 11, points: 75 },
    ];
    const targets = buildTargets("culture", cities, scoring, trackers);
    assert.equal(targets.length, 1);
    assert.equal(targets[0].weight, 15);
    assert.match(targets[0].evidence, /Known Wonder/);
    assert.doesNotMatch(targets[0].evidence, /Museum|999/);
});

test("military scoring is grouped by settlement ID, not by localized names or wonder IDs", () => {
    const cities = [1, 2].map(id => ({ id, name: "Same Name", location: { x: id, y: 0 }, structures: [] }));
    const targets = buildTargets("military", cities, [
        { trackerType: 2, id: 1, points: 4 }, { trackerType: 2, id: 1, points: 2 },
        { trackerType: 2, id: 2, points: 9 }, { trackerType: 1, id: 1, points: 50 },
    ], trackers);
    assert.deepEqual(targets.map(target => target.weight), [9, 6]);
    assert.equal(targets[0].location.x, 2);
});

test("science returns every visible pad, prioritizes undamaged pads, and locates the pad tile", () => {
    const targets = buildTargets("science", [{ name: "A", structures: [
        { type: "BUILDING_LAUNCH_PAD", damaged: true, location: { x: 3, y: 0 } },
        { type: "BUILDING_LAUNCH_PAD", damaged: false, location: { x: 4, y: 0 } },
    ] }], [], trackers);
    assert.equal(targets.length, 2);
    assert.equal(targets[0].location.x, 4);
    assert.match(targets[0].action, /all undamaged pads/);
    assert.match(targets[1].kind, /Damaged/);
});

test("economic infrastructure targets exclude damaged buildings and do not invent GDP", () => {
    const targets = buildTargets("economic", [{ name: "A", location: { x: 1, y: 0 }, structures: [
        { type: "BUILDING_FACTORY", name: "Factory", damaged: false },
        { type: "BUILDING_RAIL_STATION", name: "Rail", damaged: false },
        { type: "BUILDING_PORT", name: "Port", damaged: true },
    ] }], [], trackers);
    assert.equal(targets[0].weight, 2);
    assert.match(targets[0].action, /existing GDP remains/);
    assert.doesNotMatch(targets[0].evidence, /Port/);
});

test("awarded victories have no disruption targets", () => {
    const { env, players } = fixture();
    players[1].Cities.getCities = () => [city(1, 1)];
    players[1].Constructibles.getConstructibles = () => [structure(11, "BUILDING_LAUNCH_PAD", 1)];
    env.Game.VictoryManager.getVictories = () => [{ victory: 1, team: 1 }];
    const science = collectSnapshot(env).rivals.find(item => item.path === "science");
    assert.equal(science.won, true);
    assert.equal(science.urgency, "Already won");
    assert.deepEqual(science.targets, []);
});

test("priority plan chooses the urgent cultural rival over a lower-urgency military target", () => {
    const { env, players } = fixture();
    players[0].Diplomacy.isAtWarWith = () => false;
    players[1].Victories.getVictoryCountdownStatus = hash => ({ isDominant: hash === 2, turns: 0, prereqs: [] });
    players[1].Victories.getPointsForVictoryType = hash => hash === 2 ? 402 : 50;
    env.Game.VictoryManager.getCountdownVictoryDominanceScore = hash => hash === 2 ? 367 : 100;
    const snapshot = collectSnapshot(env);
    const plan = buildActionPlan(snapshot.rivals, snapshot.own[0]);
    assert.equal(plan.rival.path, "culture");
    assert.equal(plan.target, null);
    assert.match(plan.objective, /5 turn\(s\) remaining/);
    assert.match(plan.reason, /402 \/ 367 Tourism needed; 35 Tourism above/);
    assert.match(plan.steps.find(step => step.id === "recon").how.join(" "), /Wonders, museums.*Press Refresh/);
    assert.match(plan.steps.find(step => step.id === "recon").body, /attack destination cannot be named/);
    assert.match(plan.steps.find(step => step.id === "primary").body, /At peace/);
    assert.match(plan.steps.find(step => step.id === "verify").how.join(" "), /End Turn.*Refresh.*no longer show "VICTORY COUNTDOWN"/);
    assert.match(plan.steps.find(step => step.id === "deadline").how.join(" "), /Open Victories.*Cultural tab.*402 Tourism against 367 needed.*VICTORY COUNTDOWN: 5 turns remaining/);
});

test("plan picks highest linked-VP target and does not imply siege feasibility", () => {
    const { env } = fixture();
    const rival = collectSnapshot(env).rivals.find(item => item.path === "military");
    rival.targets = buildTargets("military", [
        { id: 1, name: "A", location: { x: 1, y: 0 }, structures: [] },
        { id: 2, name: "B", location: { x: 2, y: 0 }, structures: [] },
    ], [{ trackerType: 2, id: 1, points: 4 }, { trackerType: 2, id: 2, points: 9 }], trackers);
    const plan = buildActionPlan([rival], null);
    assert.equal(plan.target.city, "B");
    assert.match(plan.steps.find(step => step.id === "recon").body, /not how easy the city is to take/);
    assert.match(plan.steps.find(step => step.id === "primary").title, /Capture B/);
    assert.match(plan.objective, /Prepare/);
});

test("economic countdown plan warns that growth disruption is not a countdown stop", () => {
    const { env, players } = fixture();
    players[1].Victories.getVictoryCountdownStatus = () => ({ isDominant: true, turns: 3, prereqs: [] });
    const rival = collectSnapshot(env).rivals.find(item => item.path === "economic");
    assert.match(buildActionPlan([rival], null).steps.find(step => step.id === "primary").body, /may not stop/);
    assert.equal(buildActionPlan([{ ...rival, won: true }], null), null);
    assert.equal(buildActionPlan([], null), null);
});

test("diplomacy reads target-specific availability and Influence quotes, not base token costs", () => {
    const { env, players, projects } = fixture();
    projects.push(project("space", { targetList1: [{ targetID: 2, costYieldD: 1 }, { targetID: 1, costYieldD: 275 }] }));
    const read = env.Game.Diplomacy.getProjectDataForUI;
    let query;
    env.Game.Diplomacy.getProjectDataForUI = (...args) => { query = args; return read(...args); };
    const result = collectDiplomacy(env, players[1], []);
    assert.deepEqual(query, [0, 1, 0, 0, -1, 0]);
    const space = result.actions.find(action => action.id === "space");
    assert.equal(space.status, "available");
    assert.equal(space.cost, 275);
    assert.deepEqual(space.preparation, { min: 4, max: 10 });
});

test("unaffordable, locked, absent and unmatched diplomacy targets are never reported as usable", () => {
    const { env, players, projects, actions } = fixture();
    projects.push(project("research", { projectStatus: 2, resultData: { FailureReasons: ["Need more Influence"] } }));
    projects.push(project("space", { projectStatus: 3 }));
    projects.push(project("vision", { targetList1: [{ targetID: 2, costYieldD: 100 }] }));
    actions.splice(actions.findIndex(action => action.DiplomacyActionType.endsWith("FAKE_ARTIFACTS")), 1);
    const results = collectDiplomacy(env, players[1], []).actions;
    assert.equal(results.find(action => action.id === "research").status, "blocked");
    assert.match(results.find(action => action.id === "research").reason, /Need more Influence/);
    assert.equal(results.find(action => action.id === "space").status, "locked");
    assert.equal(results.find(action => action.id === "vision").status, "blocked");
    assert.equal(results.find(action => action.id === "artifacts").status, "absent");
});

test("missing diplomacy enums fail explicitly instead of comparing undefined as available", () => {
    const { env, players } = fixture();
    delete env.DiplomacyProjectStatus.PROJECT_AVAILABLE;
    assert.throws(() => collectDiplomacy(env, players[1], []), /availability is unavailable/);
    env.DiplomacyProjectStatus.PROJECT_AVAILABLE = 0;
    delete env.DiplomacyProjectStatus.PROJECT_ACTIVE;
    assert.throws(() => collectDiplomacy(env, players[1], []), /availability is unavailable/);
});

test("preparation ranges use game speed and distinguish setup from active duration", () => {
    const { env, players, projects } = fixture();
    env.Game.Diplomacy.modifyByGameSpeed = turns => turns * 2;
    projects.push(project("space", { lastStageDuration: 30 }));
    projects.push(project("research"));
    const result = collectDiplomacy(env, players[1], []);
    assert.deepEqual(result.actions.find(action => action.id === "space").preparation, { min: 8, max: 20 });
    assert.equal(result.actions.find(action => action.id === "research").preparation, null);
});

test("only the local player's ongoing mission is inspected; hidden enemy operations are not read", () => {
    const { env, players, projects, events } = fixture();
    projects.push(project("space", { projectStatus: 1 }));
    events.push({
        initialPlayer: 2, targetPlayer: 0,
        get actionTypeName() { assert.fail("Hidden enemy mission was inspected"); },
    }, {
        initialPlayer: 0, targetPlayer: 1, actionTypeName: project("space").actionTypeName,
        uniqueID: 12, completionScore: 25, lastStageDuration: 15, gameTurnStart: 98,
    });
    const space = collectDiplomacy(env, players[1], []).actions.find(action => action.id === "space");
    assert.equal(space.status, "active");
    assert.equal(space.effectActive, false);
    assert.deepEqual(space.preparation, { min: 2, max: 8 });
    env.Game.Diplomacy.getActiveStage = () => ({ stageType: 1 });
    assert.equal(collectDiplomacy(env, players[1], []).actions.find(action => action.id === "space").effectActive, true);
});

test("city-target missions match visible city IDs without reading hidden names or plots", () => {
    const { env, players, projects } = fixture();
    const hidden = {
        parameterName: "City", targetID: 999,
        get targetName() { assert.fail("Hidden city name read"); },
        get targetPlot() { assert.fail("Hidden city plot read"); },
    };
    projects.push(project("shipping", { targetList2: [hidden, { parameterName: "City", targetID: 7 }] }));
    const result = collectDiplomacy(env, players[1], [{ id: 7, name: "Known", location: { x: 1, y: 0 } }]);
    assert.deepEqual(result.actions.find(action => action.id === "shipping").cityIDs, [7]);
});

test("an action duration is not treated as an espionage deadline and equality is unsafe", () => {
    const { env } = fixture();
    const rival = collectSnapshot(env).rivals.find(row => row.path === "science");
    Object.assign(rival, { active: true, remaining: 3 });
    const base = { ...DETERRENCE_ACTIONS.find(action => action.id === "space"), status: "available", reason: "Ready", cost: 240 };
    for (const [preparation, deadline, usable] of [
        [{ min: 4, max: 10 }, "too-late", false],
        [{ min: 3, max: 3 }, "uncertain", false],
        [{ min: 1, max: 4 }, "uncertain", false],
        [{ min: 1, max: 2 }, "within-window", true],
        [null, "unknown", false],
    ]) {
        rival.diplomacy = { actions: [{ ...base, preparation }], war: { status: "blocked", reason: "Peace treaty" } };
        const option = buildActionPlan([rival], null).options[0];
        assert.equal(option.deadline, deadline);
        assert.equal(option.usable, usable);
    }
});

test("science emergency names all visible working pads, not just the highest-ranked one", () => {
    const { env } = fixture();
    const rival = collectSnapshot(env).rivals.find(row => row.path === "science");
    Object.assign(rival, { active: true, remaining: 2 });
    rival.targets = buildTargets("science", [
        { id: 1, name: "A", location: { x: 1, y: 0 }, structures: [{ id: 1, type: "BUILDING_LAUNCH_PAD", location: { x: 1, y: 1 }, damaged: false }] },
        { id: 2, name: "B", location: { x: 2, y: 0 }, structures: [{ id: 2, type: "BUILDING_LAUNCH_PAD", location: { x: 2, y: 1 }, damaged: false }] },
    ], [], trackers);
    const plan = buildActionPlan([rival], null);
    assert.match(plan.steps.find(step => step.id === "primary").body, /2 visible undamaged pad\(s\): A, B/);
    assert.match(plan.steps.find(step => step.id === "primary").how.join(" "), /Launch Pad tile.*"Pillage"/);
    assert.match(plan.stopCondition, /no undamaged Launch Pad.*beyond sight/);
});

test("blocked declarations do not produce an executable attack or a fictional spy countdown reset", () => {
    const { env, players, projects } = fixture();
    players[0].Diplomacy.isAtWarWith = () => false;
    players[0].Diplomacy.canDeclareWarOn = () => ({ Success: false, FailureReasons: ["Peace treaty"] });
    players[1].Victories.getVictoryCountdownStatus = () => ({ isDominant: true, turns: 3, prereqs: [] });
    projects.push(project("space"));
    const rival = collectSnapshot(env).rivals.find(row => row.path === "science");
    const plan = buildActionPlan([rival], null);
    assert.equal(plan.war.status, "blocked");
    const primary = plan.steps.find(step => step.id === "primary");
    assert.match(primary.title, /No verified immediate science stop/);
    assert.match(primary.body, /Peace treaty/);
    assert.match(plan.options.find(option => option.id === "space").timing, /Too late/);
    assert.equal(plan.options.find(option => option.id === "space").usable, false);
});

test("damaged pads alone are not presented as verified emergency attack objectives", () => {
    const { env } = fixture();
    const rival = collectSnapshot(env).rivals.find(row => row.path === "science");
    Object.assign(rival, { active: true, remaining: 2 });
    rival.targets = buildTargets("science", [
        { id: 1, name: "A", location: { x: 1, y: 0 }, structures: [{ id: 1, type: "BUILDING_LAUNCH_PAD", location: { x: 1, y: 1 }, damaged: true }] },
    ], [], trackers);
    const primary = buildActionPlan([rival], null).steps.find(step => step.id === "primary");
    assert.match(primary.title, /No verified immediate science stop/);
    assert.match(primary.body, /Only damaged pads are visible; scout for other working pads/);
});

test("all paths have seven ordered steps, success checks, relevant real actions, and a concise brief", () => {
    const { env } = fixture();
    const snapshot = collectSnapshot(env);
    for (const rival of snapshot.rivals) {
        const plan = buildActionPlan([rival], snapshot.own[0], snapshot.own);
        assert.deepEqual(plan.steps.map(step => step.id), ["deadline", "recon", "primary", "espionage", "sanctions", "competition", "verify"]);
        assert.ok(plan.steps.every(step => step.body.length > 30 && step.check.length > 30 && step.how.length > 0));
        assert.deepEqual(plan.steps.flatMap(step => step.how).filter(line => line.length <= 10 || /undefined|null/.test(line)), []);
        assert.equal(plan.summary.length, 3);
        assert.ok(plan.options.some(option => option.channel === "Espionage"));
        assert.ok(plan.options.some(option => option.channel === "Sanction"));
        assert.ok(plan.options.some(option => option.id === "counterspy"));
    }
});

test("score competition uses the opponent's victory path, not the selected personal goal", () => {
    const { env, players } = fixture();
    players[0].Victories.getPointsForVictoryType = hash => hash === 2 ? 83 : 50;
    const snapshot = collectSnapshot(env);
    const rival = snapshot.rivals.find(row => row.path === "culture");
    const plan = buildActionPlan([rival], snapshot.own.find(row => row.path === "science"), snapshot.own);
    assert.match(plan.steps.find(step => step.id === "competition").body, /You have 83 Tourism/);
    assert.match(plan.steps.find(step => step.id === "verify").body, /Protect your scientific goal/);
});

test("pre-emption can choose a real available mission without claiming it stops a countdown", () => {
    const { env, projects } = fixture();
    projects.push(project("space"));
    const rival = collectSnapshot(env).rivals.find(row => row.path === "science");
    const plan = buildActionPlan([rival], null);
    assert.equal(plan.posture, "Pre-emptive deterrence");
    assert.match(plan.summary[0].title, /Start Sabotage Space Program/);
    assert.match(plan.summary[0].body, /does not damage completed pads/);
    assert.doesNotMatch(plan.summary[1].body, /Sabotage Space Program/);
    assert.match(plan.steps.find(step => step.id === "primary").check, /does not prove the countdown stopped/);
    assert.match(plan.steps.find(step => step.id === "primary").how.join(" "), /Open diplomacy.*"Diplomatic Actions" tab.*"Espionage" heading.*Success Chance.*Click the "Sabotage Space Program" row.*240 Influence/);
    assert.deepEqual(plan.steps.find(step => step.id === "espionage").how, ["Already covered in step 3."]);
});

test("reconnaissance-only missions are never the main counter; city missions give a Target/Confirm path", () => {
    const { env, projects } = fixture();
    projects.push(project("vision"), project("artifacts", { targetList1: [{ targetID: 1, costYieldD: 66 }] }));
    const rival = collectSnapshot(env).rivals.find(row => row.path === "culture");
    const plan = buildActionPlan([rival], null);
    assert.equal(plan.steps.find(step => step.id === "primary").title, "Start Spread Rumors of Fake Artifacts");
    assert.match(plan.steps.find(step => step.id === "recon").how.join(" "), /Optional:.*"Military Infiltration".*"Espionage".*does not reveal cities/);
    const onlyVision = fixture();
    onlyVision.projects.push(project("vision"));
    const visionRival = collectSnapshot(onlyVision.env).rivals.find(row => row.path === "culture");
    assert.doesNotMatch(buildActionPlan([visionRival], null).steps.find(step => step.id === "primary").title, /Military Infiltration/);
    const revolt = { ...DETERRENCE_ACTIONS.find(action => action.id === "revolt"), status: "available", reason: "Ready", cost: 90, cityIDs: [7] };
    const economic = collectSnapshot(env).rivals.find(row => row.path === "economic");
    economic.targets = [{ city: "Port Town", cityID: 7, location: { x: 1, y: 1 }, kind: "Growth disruption", evidence: "Port", action: "Raid" }];
    economic.diplomacy = { actions: [revolt], war: { status: "blocked", reason: "Peace treaty" } };
    assert.match(buildActionPlan([economic], null).steps.find(step => step.id === "primary").how.join(" "),
        /Click "Target" on the "Ideological Revolt" row, choose Port Town, then click "Confirm" \(90 Influence\)/);
});

test("bad mission timing produces a visible warning and is never a zero-turn rescue", t => {
    t.mock.method(console, "warn", () => {});
    const { env, projects, players } = fixture();
    projects.push(project("space", { lastStageDuration: undefined }));
    players[1].Victories.getVictoryCountdownStatus = () => ({ isDominant: true, turns: 4, prereqs: [] });
    const snapshot = collectSnapshot(env);
    const plan = buildActionPlan([snapshot.rivals.find(row => row.path === "science")], null);
    assert.match(snapshot.warnings.join(" "), /Mission preparation timing is unavailable/);
    const option = plan.options.find(option => option.id === "space");
    assert.equal(option.preparation, null);
    assert.equal(option.usable, false);
});

test("missing mission phase and overdue preparation cannot masquerade as active or immediate effects", t => {
    t.mock.method(console, "warn", () => {});
    const { env, projects, events, players } = fixture();
    projects.push(project("space", { projectStatus: 1 }));
    events.push({ initialPlayer: 0, targetPlayer: 1, actionTypeName: project("space").actionTypeName,
        uniqueID: 12, completionScore: 25, lastStageDuration: 15, gameTurnStart: 80 });
    let result = collectDiplomacy(env, players[1], []);
    assert.match(result.warnings.join(" "), /beyond its estimated window/);
    assert.equal(result.actions.find(action => action.id === "space").preparation, null);
    env.Game.Diplomacy.getActiveStage = () => ({});
    result = collectDiplomacy(env, players[1], []);
    assert.match(result.warnings.join(" "), /Mission phase is unavailable/);
    assert.equal(result.actions.find(action => action.id === "space").effectActive, false);
});

test("missing diplomacy APIs leave victory intelligence intact with explicit unverified options", t => {
    t.mock.method(console, "warn", () => {});
    const { env } = fixture();
    delete env.Game.Diplomacy;
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 4);
    assert.match(snapshot.warnings.join(" "), /Diplomacy action availability is unavailable/);
    assert.ok(buildActionPlan(snapshot.rivals, null).options.every(option => option.status === "unknown" && !option.usable));
});

test("bad progress is warned about and omitted, never converted to a safe-looking zero", t => {
    t.mock.method(console, "warn", () => {});
    const { env, players } = fixture();
    players[1].Victories.getPointsForVictoryType = hash => hash === 1 ? undefined : 20;
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 3);
    assert.match(snapshot.warnings.join(" "), /Scientific.*unavailable/);
    assert.equal(console.warn.mock.callCount(), 1);
});

test("missing visibility fails closed with a visible intelligence warning, while public progress survives", t => {
    t.mock.method(console, "warn", () => {});
    const { env } = fixture();
    delete env.RevealedStates;
    const snapshot = collectSnapshot(env);
    assert.equal(snapshot.rivals.length, 4);
    assert.ok(snapshot.rivals.every(item => item.targets.length === 0));
    assert.match(snapshot.warnings[0], /city targets unavailable/);
});

function uiHarness(exploration = false) {
    class Element {
        children = [];
        attributes = new Map();
        listeners = new Map();
        style = {};
        scrollTop = 0;
        textContent = "";
        classList = { toggle() {} };
        setAttribute(key, value) { this.attributes.set(key, value); }
        getAttribute(key) { return this.attributes.get(key); }
        addEventListener(key, fn) { this.listeners.set(key, fn); }
        removeEventListener(key, fn) { if (this.listeners.get(key) === fn) this.listeners.delete(key); }
        appendChild(child) { this.children.push(child); }
        get firstChild() { return this.children[0] ?? null; }
        removeChild(child) {
            const index = this.children.indexOf(child);
            assert.notEqual(index, -1);
            this.children.splice(index, 1);
            return child;
        }
        focus() {}
    }
    const selectors = new Map([".vw-goals", ".vw-subtitle", ".vw-close", ".vw-refresh", ".vw-list", ".vw-plan", ".vw-own", ".vw-status", ".vw-scroll"]
        .map(selector => [selector, new Element()]));
    const root = {
        listeners: new Map(),
        querySelector: selector => selectors.get(selector),
        querySelectorAll: () => [],
        addEventListener(key, fn) { this.listeners.set(key, fn); },
        removeEventListener(key) { this.listeners.delete(key); },
    };
    const events = new Map();
    const timers = new Map();
    const base = exploration ? explorationFixture() : fixture();
    const { env } = base;
    let definition, decorator, cameraPlot, opened, diplomacyPlayer;
    const context = {
        ...env, PATHS, collectSnapshot, raceAdvice, buildActionPlan, unitFor, console,
        Panel: class {
            constructor() { this.Root = root; }
            onInitialize() {}
            onAttach() {}
            onDetach() {}
            close() { this.closed = true; }
        },
        Controls: {
            define: (_name, options) => { definition = options; },
            decorate: (_name, factory) => { decorator = factory; },
        },
        document: { activeElement: null, createElement: () => new Element() },
        window: {
            setTimeout: callback => { const id = timers.size + 1; timers.set(id, callback); return id; },
            clearTimeout: id => timers.delete(id),
            dispatchEvent: event => { diplomacyPlayer = event.detail.playerID; },
        },
        RaiseDiplomacyEvent: class { constructor(playerID) { this.detail = { playerID }; } },
        engine: {
            on: (name, listener) => events.set(name, listener),
            off: (name, listener) => { if (events.get(name) === listener) events.delete(name); },
        },
        Camera: { lookAtPlot: plot => { cameraPlot = plot; } },
        UI: { getIconCSS: name => `url(${name})` },
        ContextManager: { push: name => { opened = name; } },
        InputEngineEventName: "engine-input",
        InputActionStatuses: { FINISH: 1 },
    };
    context.GameplayMap.getIndexFromLocation = location => location.x;
    const source = readFileSync(new URL("../ui/victory-watch.js", import.meta.url), "utf8").replace(/^import .*;$/gm, "");
    vm.runInNewContext(source, context);
    return { context, selectors, events, timers, root, players: base.players, create: () => new definition.createInstance(), decorator,
        cameraPlot: () => cameraPlot, opened: () => opened, diplomacyPlayer: () => diplomacyPlayer, Element };
}

test("Exploration UI uses Legacy Path labels, expands its plan, and switches automatically to Modern", () => {
    const ui = uiHarness(true);
    const panel = ui.create();
    panel.onInitialize();
    panel.onAttach();
    assert.match(ui.selectors.get(".vw-subtitle").textContent, /Exploration Age/);
    assert.match(ui.selectors.get(".vw-goals").firstChild.textContent, /My Legacy Path/);
    assert.match(ui.selectors.get(".vw-own").textContent, /Enlightenment.*qualifying districts/);
    assert.doesNotMatch(ui.selectors.get(".vw-own").textContent, /Innovation|turns recorded/);
    assert.match(ui.selectors.get(".vw-status").textContent, /4 enabled Legacy Path.*4 unfinished/);
    const row = ui.selectors.get(".vw-list").firstChild;
    const controls = row.children.find(child => child.className === "vw-row-controls");
    assert.ok(!controls.children.some(child => child.getAttribute("caption") === "Open Victories"));
    const plan = ui.selectors.get(".vw-plan");
    const toggle = plan.children.find(child => child.className === "vw-target-heading")
        .children.find(child => child.className === "vw-plan-actions").children.find(child => child.getAttribute("caption") === "Full action plan");
    toggle.listeners.get("action-activate")();
    assert.equal(plan.children.find(child => child.className === "vw-operation")
        .children.filter(child => child.className === "vw-operation-step").length, 7);
    ui.context.GameInfo.Ages.lookup = () => ({ AgeType: "AGE_MODERN" });
    ui.events.get("PlayerAgeTransitionComplete")();
    [...ui.timers.values()][0]();
    assert.match(ui.selectors.get(".vw-subtitle").textContent, /Modern Age/);
    assert.match(ui.selectors.get(".vw-own").textContent, /Innovation.*countdown/);
    assert.match(ui.selectors.get(".vw-goals").firstChild.textContent, /My goal/);
    panel.onDetach();
    assert.equal(ui.events.size, 0);
});

test("completed Exploration paths render without attack controls and all-completed state has no plan", () => {
    const ui = uiHarness(true);
    ui.players[1].completedPaths = [200, 201, 202, 203];
    const panel = ui.create();
    panel.onInitialize();
    panel.onAttach();
    const sections = ui.selectors.get(".vw-list").children;
    assert.ok(sections.every(section => !section.children.some(child => child.className === "vw-row-controls")));
    assert.match(ui.selectors.get(".vw-plan").firstChild.textContent, /No unfinished rival Legacy Path/);
    assert.match(ui.selectors.get(".vw-status").textContent, /0 unfinished/);
    panel.onDetach();
});

test("panel opens, changes goal, refreshes on victory-point events, and removes handlers/timers on detach", () => {
    const ui = uiHarness();
    const panel = ui.create();
    panel.onInitialize();
    panel.onAttach();
    assert.match(ui.selectors.get(".vw-own").textContent, /scientific/);
    const cultureButton = ui.selectors.get(".vw-goals").children.find(item => item.getAttribute("data-goal") === "culture");
    cultureButton.listeners.get("action-activate")();
    assert.match(ui.selectors.get(".vw-own").textContent, /cultural/);
    assert.equal(ui.selectors.get(".vw-list").children.length, 4);
    ui.events.get("VictoryPointsChanged")();
    ui.events.get("VictoryCountdownChanged")();
    assert.equal(ui.timers.size, 1);
    panel.onDetach();
    assert.equal(ui.events.size, 0);
    assert.equal(ui.timers.size, 0);
    assert.equal(ui.root.listeners.size, 0);
    assert.equal(ui.selectors.get(".vw-close").listeners.size, 0);
});

test("refresh replaces stale rows without the unsupported replaceChildren browser API", () => {
    const ui = uiHarness();
    const panel = ui.create();
    const list = ui.selectors.get(".vw-list");
    assert.equal(typeof list.replaceChildren, "undefined");
    panel.onInitialize();
    panel.onAttach();
    const staleRow = list.firstChild;
    assert.equal(list.children.length, 4);
    panel.refresh();
    assert.equal(list.children.length, 4);
    assert.ok(!list.children.includes(staleRow));
    assert.match(ui.selectors.get(".vw-own").textContent, /scientific/);
    assert.match(ui.selectors.get(".vw-status").textContent, /4 enabled path/);
    panel.onDetach();
});

test("action plan renders and evidence disclosure remains expanded after refresh", () => {
    const ui = uiHarness();
    const panel = ui.create();
    panel.onInitialize();
    panel.onAttach();
    assert.ok(ui.selectors.get(".vw-plan").children.some(item => item.textContent.includes("Prepare against")));
    const section = ui.selectors.get(".vw-list").firstChild;
    const details = section.children.find(item => item.className === "vw-details");
    const controls = section.children.find(item => item.className === "vw-row-controls");
    const toggle = controls.children.find(item => item.getAttribute("caption") === "Plan & evidence");
    assert.equal(details.style.display, "none");
    assert.equal(details.children.length, 0);
    toggle.listeners.get("action-activate")();
    assert.equal(details.style.display, "flex");
    assert.equal(details.children.filter(child => child.className === "vw-operation-step").length, 7);
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    panel.refresh();
    const newDetails = ui.selectors.get(".vw-list").firstChild.children.find(item => item.className === "vw-details");
    assert.equal(newDetails.style.display, "flex");
    panel.onDetach();
});

test("rival rows separate leader and path identity and keep actions before expanded evidence", () => {
    const ui = uiHarness();
    const panel = ui.create();
    panel.onInitialize();
    panel.onAttach();
    const sections = ui.selectors.get(".vw-list").children;
    const expected = collectSnapshot(ui.context).rivals;
    for (const [index, section] of sections.entries()) {
        const path = PATHS.find(path => path.id === expected[index].path);
        const heading = section.children.find(item => item.className === "vw-row-heading");
        const identity = heading.children.find(item => item.className === "vw-identity");
        const icon = identity.children.find(item => item.className === "vw-path-icon");
        const group = identity.children.find(item => item.className === "vw-name-group");
        assert.equal(icon.getAttribute("aria-hidden"), "true");
        assert.match(icon.style.backgroundImage, new RegExp(path.classType));
        assert.equal(group.children[0].textContent, "Leader 1");
        assert.equal(group.children[1].textContent, `CIV_1 / ${path.label} victory`);
        const controlsIndex = section.children.findIndex(item => item.className === "vw-row-controls");
        const detailsIndex = section.children.findIndex(item => item.className === "vw-details");
        assert.ok(controlsIndex < detailsIndex);
    }
    panel.onDetach();
});

test("map navigation rechecks visibility and does not close the panel or move the camera for a fogged target", () => {
    const ui = uiHarness();
    const panel = ui.create();
    panel.locate({ x: 5, y: 0 });
    assert.equal(ui.cameraPlot(), undefined);
    assert.equal(panel.closed, undefined);
    assert.match(ui.selectors.get(".vw-status").textContent, /no longer in sight/);
    panel.locate({ x: 1, y: 0 });
    assert.equal(ui.cameraPlot(), 1);
    assert.equal(panel.closed, true);
});

test("priority full-plan disclosure survives refresh and includes operational checks and live options", () => {
    const ui = uiHarness();
    const panel = ui.create();
    panel.onInitialize();
    panel.onAttach();
    const plan = ui.selectors.get(".vw-plan");
    const controls = plan.children.find(child => child.className === "vw-target-heading")
        .children.find(child => child.className === "vw-plan-actions");
    const toggle = controls.children.find(child => child.getAttribute("caption") === "Full action plan");
    toggle.listeners.get("action-activate")();
    const details = plan.children.find(child => child.className === "vw-operation");
    assert.equal(details.style.display, "flex");
    assert.equal(details.children.filter(child => child.className === "vw-operation-step").length, 7);
    assert.ok(details.children.some(child => child.className === "vw-option"));
    panel.refresh();
    assert.equal(plan.children.find(child => child.className === "vw-operation").style.display, "flex");
    panel.onDetach();
});

test("diplomacy navigation opens only a met rival and never sends a game order", () => {
    const ui = uiHarness();
    const panel = ui.create();
    panel.openDiplomacy(3);
    assert.equal(ui.diplomacyPlayer(), undefined);
    assert.equal(panel.closed, undefined);
    assert.match(ui.selectors.get(".vw-status").textContent, /no longer available/);
    panel.openDiplomacy(1);
    assert.equal(ui.diplomacyPlayer(), 1);
    assert.equal(panel.closed, true);
});

test("dock decorator registers the native screen with an identifiable icon", () => {
    const ui = uiHarness();
    let options;
    const icon = new ui.Element();
    const dock = ui.decorator({ addButton: input => { options = input; return { querySelector: () => icon }; } });
    dock.afterAttach();
    assert.equal(options.tooltip, "LOC_BIGWEST_VICTORY_WATCH_OPEN");
    assert.match(icon.style.backgroundImage, /VICTORY_CLASS_MILITARY/);
    options.callback();
    assert.equal(ui.opened(), "screen-bigwest-victory-watch");
});
