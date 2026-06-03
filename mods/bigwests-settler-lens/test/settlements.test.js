const test = require("node:test");
const assert = require("node:assert/strict");

const {
  shouldDrawExpansionRadiusPlayer,
  shouldIncludeSettlementPlayer
} = require("../ui/settler-lens-settlements.js");

test("includes major and independent settlement owners when they expose city data", () => {
  assert.equal(shouldIncludeSettlementPlayer({ isMajor: true, Cities: { getCities() {} } }), true);
  assert.equal(shouldIncludeSettlementPlayer({ isMajor: false, isIndependent: true, Cities: { getCities() {} } }), true);
  assert.equal(shouldIncludeSettlementPlayer({ isMajor: false, isMinor: true, Cities: { getCities() {} } }), true);
});

test("excludes non-settlement and barbarian players", () => {
  assert.equal(shouldIncludeSettlementPlayer(null), false);
  assert.equal(shouldIncludeSettlementPlayer({ isMajor: false }), false);
  assert.equal(shouldIncludeSettlementPlayer({ isBarbarian: true, Cities: { getCities() {} } }), false);
});

test("draws expansion radius only for major settlement owners", () => {
  assert.equal(shouldDrawExpansionRadiusPlayer({ isMajor: true, Cities: { getCities() {} } }), true);
  assert.equal(shouldDrawExpansionRadiusPlayer({ isMajor: false, isIndependent: true, Cities: { getCities() {} } }), false);
  assert.equal(shouldDrawExpansionRadiusPlayer({ isMajor: false, isMinor: true, Cities: { getCities() {} } }), false);
  assert.equal(shouldDrawExpansionRadiusPlayer({ isBarbarian: true, Cities: { getCities() {} } }), false);
});
