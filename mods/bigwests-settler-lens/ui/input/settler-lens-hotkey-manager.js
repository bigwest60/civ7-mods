import HotkeyManager from '/core/ui/input/hotkey-manager.js';

engine.whenReady.then(() => {
  const previousHandleInput = HotkeyManager.handleInput;

  HotkeyManager.handleInput = function (...args) {
    const [inputEvent] = args;
    if (inputEvent?.detail?.status === InputActionStatuses.FINISH && inputEvent.detail.name === 'bigwests-settler-lens-toggle') {
      HotkeyManager.sendHotkeyEvent(inputEvent.detail.name);
      return false;
    }

    return previousHandleInput.apply(this, args);
  };
});
