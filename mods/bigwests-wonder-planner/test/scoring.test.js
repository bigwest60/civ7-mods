const test = require("node:test");
const assert = require("node:assert/strict");

const { rankWonderPlots, resourcePenalty, scorePlot } = require("../ui/wonder-planner-scoring.js");

test("prefers low-yield outer plots over high-yield first-ring plots", () => {
  const lowCost = scorePlot({ yields: { YIELD_FOOD: 1 }, ring: 3, wonderCount: 1 });
  const highCost = scorePlot({ yields: { YIELD_FOOD: 3, YIELD_PRODUCTION: 2 }, ring: 1, wonderCount: 1 });

  assert.ok(lowCost.score > highCost.score, `${lowCost.score} should beat ${highCost.score}`);
  assert.equal(lowCost.tone, "strong");
  assert.ok(highCost.reasons.some(reason => reason.includes("First-ring")));
});

test("penalizes resource tiles by resource class", () => {
  assert.equal(resourcePenalty({ classType: "RESOURCECLASS_LUXURY" }), 24);
  assert.equal(resourcePenalty({ classType: "RESOURCECLASS_STRATEGIC" }), 24);
  assert.equal(resourcePenalty({ classType: "RESOURCECLASS_BONUS" }), 14);
  assert.equal(resourcePenalty({ classType: "" }), 18);
});

test("penalizes occupied candidate plots and keeps reasons explainable", () => {
  const clear = scorePlot({ yields: { YIELD_PRODUCTION: 1 }, ring: 2, wonderCount: 1 });
  const occupied = scorePlot({ yields: { YIELD_PRODUCTION: 1 }, ring: 2, wonderCount: 1, occupied: { district: true, improvement: true } });

  assert.ok(clear.score > occupied.score);
  assert.ok(occupied.reasons.some(reason => reason.includes("district/improvement")));
});

test("gives a small flexibility bonus to plots that fit multiple wonders", () => {
  const single = scorePlot({ yields: { YIELD_GOLD: 1 }, ring: 3, wonderCount: 1 });
  const multi = scorePlot({ yields: { YIELD_GOLD: 1 }, ring: 3, wonderCount: 3 });

  assert.ok(multi.score > single.score);
  assert.ok(multi.reasons.some(reason => reason.includes("Fits 3 wonders")));
});

test("ranks each wonder by its best available plot", () => {
  const plotScores = new Map([
    ["a", { score: 80, tone: "strong", reasons: [] }],
    ["b", { score: 55, tone: "mixed", reasons: [] }],
    ["c", { score: 90, tone: "strong", reasons: [] }]
  ]);
  const ranked = rankWonderPlots([
    { name: "Wonder B", type: "WONDER_B", turns: 10, plots: [{ key: "b" }] },
    { name: "Wonder A", type: "WONDER_A", turns: 3, plots: [{ key: "a" }, { key: "c" }] }
  ], plotScores);

  assert.equal(ranked[0].type, "WONDER_A");
  assert.equal(ranked[0].bestPlot.key, "c");
});

test("assigns different best plots when multiple wonders prefer the same tile", () => {
  const plotScores = new Map([
    ["shared", { score: 90, tone: "strong", reasons: [] }],
    ["oracle-alt", { score: 84, tone: "strong", reasons: [] }],
    ["army-alt", { score: 72, tone: "good", reasons: [] }]
  ]);
  const ranked = rankWonderPlots([
    { name: "Oracle", type: "WONDER_ORACLE", turns: 11, plots: [{ key: "shared" }, { key: "oracle-alt" }] },
    { name: "Terracotta Army", type: "WONDER_TERRACOTTA_ARMY", turns: 14, plots: [{ key: "shared" }, { key: "army-alt" }] }
  ], plotScores);

  const assignedKeys = ranked.map(wonder => wonder.bestPlot.key);
  assert.equal(new Set(assignedKeys).size, 2);
  assert.ok(assignedKeys.includes("shared"));
  assert.ok(assignedKeys.includes("oracle-alt") || assignedKeys.includes("army-alt"));
});

test("prevents duplicate best plots when alternatives are unavailable", () => {
  const plotScores = new Map([
    ["shared", { score: 90, tone: "strong", reasons: [] }]
  ]);
  const ranked = rankWonderPlots([
    { name: "Wonder A", type: "WONDER_A", turns: 10, plots: [{ key: "shared" }] },
    { name: "Wonder B", type: "WONDER_B", turns: 11, plots: [{ key: "shared" }] }
  ], plotScores);

  assert.equal(ranked[0].bestPlot?.key, "shared");
  assert.equal(ranked[1].bestPlot, null);
  assert.equal(ranked[1].skipReason, "No conflict-free legal plot available");
});
