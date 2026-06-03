const test = require("node:test");
const assert = require("node:assert/strict");

const { isToggleKeyboardEvent } = require("../ui/wonder-planner-hotkeys.js");

test("recognizes Ctrl+W fallback", () => {
  assert.equal(isToggleKeyboardEvent({ ctrlKey: true, key: "w", code: "KeyW" }), true);
  assert.equal(isToggleKeyboardEvent({ key: "w", code: "", getModifierState: (name) => name === "Control" }), true);
});

test("rejects modified or repeated key events", () => {
  assert.equal(isToggleKeyboardEvent({ altKey: true, ctrlKey: true, key: "w", code: "KeyW" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, key: "w", code: "KeyW" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, metaKey: true, key: "w", code: "KeyW" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, shiftKey: true, key: "w", code: "KeyW" }), false);
  assert.equal(isToggleKeyboardEvent({ altKey: true, repeat: true, key: "w", code: "KeyW" }), false);
  assert.equal(isToggleKeyboardEvent({ shiftKey: true, key: "w", code: "KeyW" }), false);
  assert.equal(isToggleKeyboardEvent({ ctrlKey: true, shiftKey: true, key: "w", code: "KeyW" }), false);
});
