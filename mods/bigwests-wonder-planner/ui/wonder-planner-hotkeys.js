(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BigWestsWonderPlannerHotkeys = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function isToggleKeyboardEvent(event) {
    if (!event || event.repeat || event.metaKey) return false;
    const hasCtrl = Boolean(event.ctrlKey || event.getModifierState?.("Control") || event.getModifierState?.("Ctrl"));
    const hasShift = Boolean(event.shiftKey || event.getModifierState?.("Shift"));
    const key = String(event.key || "").toLowerCase();
    const code = String(event.code || "");
    const data = String(event.data || "").toLowerCase();
    const keyCode = Number(event.keyCode ?? event.which);
    const isW = code === "KeyW" || key === "w" || data === "w" || keyCode === 87;
    return isW && hasCtrl && !hasShift && !event.altKey && !event.getModifierState?.("Alt") && !event.getModifierState?.("Option");
  }

  return { isToggleKeyboardEvent };
});
