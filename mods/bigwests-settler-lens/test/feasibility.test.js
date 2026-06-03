const test = require("node:test");
const assert = require("node:assert/strict");

const { FEASIBILITY, classifyCenter } = require("../ui/settler-lens-feasibility.js");

test("blocks center tiles that a settler should not be able to settle", () => {
  assert.equal(classifyCenter({ water: true }).status, FEASIBILITY.BLOCKED);
  assert.equal(classifyCenter({ mountain: true }).status, FEASIBILITY.BLOCKED);
  assert.equal(classifyCenter({ resource: true }).status, FEASIBILITY.BLOCKED);
  assert.equal(classifyCenter({ overlapped: true }).status, FEASIBILITY.BLOCKED);
});

test("marks settleable centers without fresh water separately", () => {
  const result = classifyCenter({ water: false, mountain: false, river: false });
  assert.equal(result.status, FEASIBILITY.NO_FRESH_WATER);
  assert.equal(result.blocked, false);
  assert.equal(result.freshWater, false);
});

test("marks fresh water centers when river, lake, oasis, or freshWater signal exists", () => {
  assert.equal(classifyCenter({ river: true }).status, FEASIBILITY.FRESH_WATER);
  assert.equal(classifyCenter({ lake: true }).status, FEASIBILITY.FRESH_WATER);
  assert.equal(classifyCenter({ oasis: true }).status, FEASIBILITY.FRESH_WATER);
  assert.equal(classifyCenter({ freshWater: true }).status, FEASIBILITY.FRESH_WATER);
});
