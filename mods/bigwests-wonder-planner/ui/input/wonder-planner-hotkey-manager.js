import HotkeyManager from '/core/ui/input/hotkey-manager.js';

function shouldHandleToggle(inputEvent) {
  const detail = inputEvent?.detail;
  if (!detail || detail.name !== 'bigwests-wonder-planner-toggle') return false;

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
