const test = require("node:test");
const assert = require("node:assert/strict");

const { isToggleKeyboardEvent } = require("../ui/settler-lens-hotkeys.js");

test("recognizes Ctrl+S", () => {
  assert.equal(isToggleKeyboardEvent({ ctrlKey: true, key: "s", code: "KeyS", repeat: false }), true);
  assert.equal(isToggleKeyboardEvent({ ctrlKey: true, key: "", code: "", keyCode: 83, repeat: false }), true);
  assert.equal(isToggleKeyboardEvent({ key: "s", code: "", getModifierState: (name) => name === "Control" }), true);
});

test("rejects modified or repeated key events", () => {
  assert.equal(isToggleKeyboardEvent({ altKey: true, ctrlKey: true, key: "s", code: "KeyS" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, key: "s", code: "KeyS" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, metaKey: true, key: "s", code: "KeyS" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, shiftKey: true, key: "s", code: "KeyS" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, repeat: true, key: "s", code: "KeyS" }), false);
  assert.equal(isToggleKeyboardEvent({ ctrlKey: true, shiftKey: true, key: "s", code: "KeyS" }), false);
  assert.equal(isToggleKeyboardEvent({ shiftKey: true, key: "s", code: "KeyS" }), false);
  assert.equal(isToggleKeyboardEvent({ ctrlKey: true, key: "d", code: "KeyD", repeat: false }), false);
});

const fs = require("node:fs");
const path = require("node:path");

test("wires the registered Civ hotkey event like Wonder Planner", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /const HOTKEY_EVENT = `hotkey-\$\{INPUT_TOGGLE\}`;/);
  assert.match(source, /if \(typeof detail === "string"\) return detail;/);
  assert.match(source, /function onHotkeyEvent\(event\) \{\s*toggleLensFromInput\(event\);\s*\}/);
  assert.match(source, /window\.addEventListener\(HOTKEY_EVENT, onHotkeyEvent\);/);
  assert.match(source, /window\.removeEventListener\(HOTKEY_EVENT, onHotkeyEvent\);/);
});


test("shows the Ctrl+S reminder in the popup title", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /className = "bwsl-hotkey-reminder font-body"/);
  assert.match(source, /hotkeyReminder\.textContent = "Ctrl\+S"/);
  assert.match(source, /title\.appendChild\(hotkeyReminder\)/);
});


test("renders a game-style dock emblem instead of text initials", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /\.bwsl-dock-emblem/);
  assert.match(source, /\.bwsl-dock-hex/);
  assert.match(source, /\.bwsl-dock-settlement/);
  assert.match(source, /emblem\.className = "bwsl-dock-emblem"/);
  assert.match(source, /settlement\.className = "bwsl-dock-settlement"/);
  assert.match(source, /icon\.setAttribute\("aria-label", "Settler Lens"\)/);
  assert.doesNotMatch(source, /icon\.textContent = "SL"/);
});


test("puts score breakdown and strengths on the verdict tooltip", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /function buildVerdictTooltip\(result\)/);
  assert.match(source, /function ensureVerdictTooltip\(\)/);
  assert.match(source, /function renderTooltipBreakdown\(breakdown\)/);
  assert.match(source, /function renderTooltipStrengths\(strengths\)/);
  assert.match(source, /className = "bwsl-tooltip-row font-body"/);
  assert.match(source, /className = "bwsl-tooltip-main"/);
  assert.match(source, /className = "bwsl-tooltip-detail"/);
  assert.match(source, /main\.appendChild\(label\)/);
  assert.match(source, /main\.appendChild\(points\)/);
  assert.match(source, /row\.appendChild\(main\)/);
  assert.match(source, /item\.weight != null/);
  assert.match(source, /% weight/);
  assert.match(source, /points\.textContent = formatBreakdownValue\(value, cap\)/);
  assert.match(source, /points\.dataset\.pointsTone = \["positive", "negative", "neutral"\]\.includes\(item\.tone\)/);
  assert.match(source, /bindVerdictTooltip\(verdict, result\)/);
  assert.match(source, /bindVerdictTooltip\(score, result\)/);
  assert.match(source, /closest\?\.\("#bwsl-root, #bwsl-verdict-tooltip"\)/);
  assert.doesNotMatch(source, /verdict\.setAttribute\("data-tooltip-content", buildVerdictTooltip\(result\)\)/);
  assert.doesNotMatch(source, /score\.setAttribute\("data-tooltip-content", buildVerdictTooltip\(result\)\)/);
  assert.doesNotMatch(source, /renderBreakdown\(result\.breakdown\)/);
  assert.doesNotMatch(source, /renderLineSection\("Strengths", result\.strengths\)/);
});


test("renders facts with the same chip system as resources and yields", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /fact\.className = "bwsl-chip bwsl-fact-chip font-body"/);
  assert.match(source, /valueElement\.className = "bwsl-chip-value font-title"/);
  assert.match(source, /labelElement\.className = "bwsl-chip-label font-body"/);
  assert.match(source, /facts\.className = "bwsl-list"/);
  assert.doesNotMatch(source, /className = "bwsl-facts"/);
  assert.doesNotMatch(source, /className = "bwsl-fact"/);
});


test("renders improvement candidates like the radius planner", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /function getImprovementIcon\(label\)/);
  assert.match(source, /function addCounts\(target, entries\)/);
  assert.match(source, /function classifyPotentialImprovements\(location, resource, terrain, feature\)/);
  assert.match(source, /const improvements = \{\};/);
  assert.match(source, /addCounts\(improvements, classifyPotentialImprovements\(location, resource, terrain, feature\)\)/);
  assert.match(source, /function renderImprovementChips\(improvements\)/);
  assert.match(source, /const section = createSection\("Improvements"\)/);
  assert.match(source, /No visible improvement candidates\./);
  assert.match(source, /section\.appendChild\(renderImprovementChips\(summary\.improvements\)\)/);
});


test("avoids repeating the detailed score summary in visible header and status", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /function buildDecisionSummary\(result\)/);
  assert.match(source, /summary\.textContent = buildDecisionSummary\(result\)/);
  assert.match(source, /state\.status\.textContent = "Hover verdict for score breakdown and strengths\."/);
  assert.match(source, /state\.titleMeta\.textContent = `Pinned Plot \$\{coords\.x\}, \$\{coords\.y\}`/);
  assert.match(source, /state\.titleMeta\.textContent = `Plot \$\{coords\.x\}, \$\{coords\.y\}`/);
  assert.doesNotMatch(source, /state\.status\.textContent = result\.summary/);
  assert.doesNotMatch(source, /summary\.textContent = result\.summary/);
  assert.doesNotMatch(source, /titleMeta\.textContent = `Plot \$\{coords\.x\}, \$\{coords\.y\} · \$\{result\.rating\}/);
});


test("shows selected settler status and evaluates the selected settler plot on open", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /unitStatus: null/);
  assert.match(source, /selectedUnitCanFoundCity: false/);
  assert.match(source, /selectedUnitCoords: null/);
  assert.match(source, /unitStatus\.className = "bwsl-unit-status font-body"/);
  assert.match(source, /function updateSelectedUnit\(data = null\)/);
  assert.match(source, /state\.selectedUnitCanFoundCity = Boolean\(unitDef\?\.FoundCity\)/);
  assert.match(source, /state\.selectedUnitCoords = state\.selectedUnitCanFoundCity \? getUnitLocation\(unit\) : null/);
  assert.match(source, /function updateUnitStatus\(\)/);
  assert.match(source, /state\.unitStatus\.textContent = state\.selectedUnitCanFoundCity \? "Settler selected" : "No settler selected"/);
  assert.match(source, /updateForCoords\(state\.selectedUnitCoords \|\| state\.lastCoords, true\)/);
  assert.match(source, /function onUnitSelectionChanged\(data\)/);
  assert.match(source, /engine\.on\("UnitSelectionChanged", onUnitSelectionChanged\)/);
  assert.match(source, /engine\.off\("UnitSelectionChanged", onUnitSelectionChanged\)/);
});


test("pins the hovered site on left map click", () => {
  const source = fs.readFileSync(path.join(__dirname, "../ui/settler-lens.js"), "utf8");

  assert.match(source, /pinnedCoords: null/);
  assert.match(source, /function pinCoords\(coords\)/);
  assert.match(source, /function releasePin\(coords = null\)/);
  assert.match(source, /function onMapClick\(event\)/);
  assert.match(source, /if \(state\.pinnedCoords\) return;/);
  assert.match(source, /if \(state\.pinnedCoords\) \{\s*releasePin\(coords\);\s*return;\s*\}/);
  assert.match(source, /window\.addEventListener\("click", onMapClick, true\);/);
  assert.match(source, /window\.removeEventListener\("click", onMapClick, true\);/);
  assert.match(source, /state\.titleMeta\.textContent = `Pinned Plot/);
});
