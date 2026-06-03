const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const uiSource = fs.readFileSync(path.join(__dirname, "../ui/wonder-planner.js"), "utf8");

test("keeps the Wonder Planner dock medallion instead of Settler Lens dock style", () => {
  assert.match(uiSource, /bwwp-emblem/);
  assert.match(uiSource, /bwwp-radius-mark/);
  assert.match(uiSource, /bwwp-wonder-mark/);
  assert.doesNotMatch(uiSource, /bwwp-dock-emblem/);
  assert.doesNotMatch(uiSource, /bwwp-dock-settlement/);
});

test("renders Settler-style panel sections and tabs", () => {
  assert.match(uiSource, /bwwp-hotkey-reminder/);
  assert.equal(uiSource.includes("function createTabs("), true);
  assert.equal(uiSource.includes(`["plan", "Plan"]`), true);
  assert.equal(uiSource.includes(`["plots", "Plots"]`), true);
  assert.equal(uiSource.includes(`["built", "Built"]`), true);
  assert.equal(uiSource.includes(`createSection("Combined Plan")`), true);
  assert.equal(uiSource.includes(`createSection("Existing Wonders")`), true);
  assert.match(uiSource, /createDiagnosticSection/);
});

test("supports click pinning and explicit warning copy", () => {
  assert.equal(uiSource.includes("function selectWonderAndPlot("), true);
  assert.match(uiSource, /Pinned placement preview/);
  assert.match(uiSource, /Uses visible resource/);
  assert.match(uiSource, /Detection depends on visible map constructible data/);
});

test("keeps no-buildable state ahead of score tuning controls", () => {
  assert.equal(uiSource.includes(`function createNoBuildableSection(`), true);
  assert.equal(uiSource.includes(`createSection("No Buildable Wonders")`), true);
  assert.equal(uiSource.includes(`const hasLegalPlots = analysis.plotMap.size > 0;`), true);
  assert.equal(uiSource.includes(`if (hasLegalPlots) children.push(createWeightControlsSection(), createLegendSection());`), true);
});
