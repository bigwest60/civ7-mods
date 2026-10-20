import HotkeyManager from '/core/ui/input/hotkey-manager.js';

const INPUT_TOGGLE = 'bigwests-map-tack-optimizer-toggle';

function shouldHandleToggle(inputEvent) {
  const detail = inputEvent?.detail;
  if (!detail || detail.name !== INPUT_TOGGLE) return false;

  const status = detail.status;
  if (status == null) return true;

  if (typeof InputActionStatuses === "undefined") {
    const statusText = String(status).toUpperCase();
    return statusText === "FINISH" || statusText === "PRESS" || statusText === "START" || statusText === "BEGIN";
  }

  return status === InputActionStatuses.FINISH
    || status === InputActionStatuses.PRESS
    || status === InputActionStatuses.START;
}

engine.whenReady.then(() => {
  const previousHandleInput = HotkeyManager.handleInput;

  HotkeyManager.handleInput = function (...args) {
    const [inputEvent] = args;
    if (shouldHandleToggle(inputEvent)) {
      HotkeyManager.sendHotkeyEvent(inputEvent.detail.name);
      return false;
    }

    return previousHandleInput.apply(this, args);
  };
});

(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BigWestsMapTackOptimizerHotkeys = api;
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
    const isT = code === "KeyT" || key === "t" || data === "t" || keyCode === 84;
    return isT && hasCtrl && !hasShift && !event.altKey && !event.getModifierState?.("Alt") && !event.getModifierState?.("Option");
  }

  return { isToggleKeyboardEvent };
});
