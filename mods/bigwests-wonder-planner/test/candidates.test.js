const test = require("node:test");
const assert = require("node:assert/strict");

const {
  collectPlots,
  collectRejects,
  groupWonderPlots,
  normalizeWonderCandidates
} = require("../ui/wonder-planner-candidates.js");

const constructibles = new Map([
  [1, { ConstructibleType: "WONDER_A", ConstructibleClass: "WONDER", Name: "Wonder A", Cost: 100 }],
  [2, { ConstructibleType: "BUILDING_A", ConstructibleClass: "BUILDING", Name: "Building A", Cost: 50 }],
  [3, { ConstructibleType: "WONDER_B", ConstructibleClass: "WONDER", Name: "Wonder B", Cost: 120 }]
]);

test("collects and deduplicates normal and expansion plots", () => {
  const plots = collectPlots({
    Plots: [{ x: 1, y: 2 }, { x: 1, y: 2 }],
    ExpandUrbanPlots: [{ x: 2, y: 3 }, 99]
  });

  assert.deepEqual(plots.map(plot => plot.key), ["1,2", "2,3", "99"]);
  assert.equal(plots[1].source, "ExpandUrbanPlots");
});

test("normalizes only buildable wonder query results with legal plots", () => {
  const candidates = normalizeWonderCandidates([
    { index: 1, result: { Success: true, Plots: [{ x: 1, y: 2 }], ExpandUrbanPlots: [{ x: 2, y: 3 }] } },
    { index: 2, result: { Success: true, Plots: [{ x: 3, y: 4 }] } },
    { index: 3, result: { Success: false, Plots: [{ x: 4, y: 5 }] } },
    { index: 3, result: { Success: true, InQueue: true, Plots: [{ x: 4, y: 5 }] } },
    { index: 3, result: { Success: true, Plots: [] } }
  ], {
    lookupConstructible: index => constructibles.get(index),
    getTurnsLeft: type => type === "WONDER_A" ? 5 : 9
  });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].type, "WONDER_A");
  assert.equal(candidates[0].turns, 5);
  assert.deepEqual(candidates[0].plots.map(plot => plot.key), ["1,2", "2,3"]);
});

test("groups legal plots by plot key and preserves fitting wonders", () => {
  const grouped = groupWonderPlots([
    { type: "WONDER_A", name: "Wonder A", icon: "ICON_A", turns: 5, plots: [{ key: "1,2" }, { key: "2,3" }] },
    { type: "WONDER_B", name: "Wonder B", icon: "ICON_B", turns: 7, plots: [{ key: "1,2" }] }
  ]);

  assert.equal(grouped.size, 2);
  assert.deepEqual(grouped.get("1,2").wonders.map(wonder => wonder.type), ["WONDER_A", "WONDER_B"]);
  assert.deepEqual(grouped.get("1,2").wonders.map(wonder => wonder.icon), ["ICON_A", "ICON_B"]);
});

test("collects rejected wonders with concise reasons", () => {
  const rejects = collectRejects([
    { index: 1, result: { Success: false, InQueue: true, Plots: [{ x: 1, y: 2 }] } },
    { index: 3, result: { Success: false, InsufficientFunds: true, Plots: [{ x: 3, y: 4 }] } },
    { index: 1, result: { Success: false, InQueue: true, Plots: [{ x: 5, y: 6 }] } },
    { index: 3, result: { Success: true, Plots: [{ x: 7, y: 8 }] } }
  ], {
    lookupConstructible: index => constructibles.get(index),
  });

  assert.equal(rejects.length, 2);
  assert.equal(rejects[0].type, "WONDER_A");
  assert.equal(rejects[0].reason, "Already in construction queue");
  assert.equal(rejects[1].type, "WONDER_B");
  assert.equal(rejects[1].reason, "Insufficient resources");
});
