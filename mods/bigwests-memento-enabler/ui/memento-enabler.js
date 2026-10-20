(function () {
  "use strict";

  const MOD_ID = "bigwests-memento-enabler";
  const LOG_PREFIX = "[BigWest's Memento Enabler]";
  const PATCH_FLAG = "__bigwestsMementoEnablerPatched";
  const POLL_INTERVAL_MS = 100;
  const MAX_POLL_ATTEMPTS = 600;

  let pollAttempts = 0;
  let installed = false;

  function log(message, ...details) {
    if (details.length > 0) {
      console.log(LOG_PREFIX, message, ...details);
      return;
    }

    console.log(LOG_PREFIX, message);
  }

  function warn(message, ...details) {
    if (details.length > 0) {
      console.warn(LOG_PREFIX, message, ...details);
      return;
    }

    console.warn(LOG_PREFIX, message);
  }

  function getUnlockedDisplayType() {
    if (typeof DisplayType === "undefined") {
      return undefined;
    }

    if (DisplayType.DISPLAY_UNLOCKED !== undefined) {
      return DisplayType.DISPLAY_UNLOCKED;
    }

    return undefined;
  }

  function unlockEntry(entry, unlocked) {
    if (!entry || typeof entry !== "object") {
      return entry;
    }

    let mutated = true;
    try {
      if (entry.displayType !== unlocked) {
        entry.displayType = unlocked;
      }

      if (entry.unlockTitle) {
        entry.unlockTitle = "";
      }

      if (entry.unlockReason) {
        entry.unlockReason = "";
      }
    } catch (error) {
      mutated = false;
    }

    if (mutated && entry.displayType === unlocked && !entry.unlockTitle && !entry.unlockReason) {
      return entry;
    }

    try {
      return Object.assign({}, entry, {
        displayType: unlocked,
        unlockTitle: "",
        unlockReason: "",
      });
    } catch (error) {
      return entry;
    }
  }

  function unlockEntries(entries, unlocked) {
    if (!Array.isArray(entries)) {
      return 0;
    }

    let changed = 0;
    for (let index = 0; index < entries.length; index += 1) {
      const original = entries[index];
      const unlockedEntry = unlockEntry(original, unlocked);
      if (unlockedEntry !== original) {
        entries[index] = unlockedEntry;
        changed += 1;
      } else if (original && typeof original === "object" && original.displayType === unlocked) {
        changed += 1;
      }
    }

    return changed;
  }

  function readEntries(owner, methodName, args) {
    const method = owner && owner[methodName];
    if (typeof method !== "function") {
      return undefined;
    }

    try {
      return method.apply(owner, args);
    } catch (error) {
      warn(`${methodName} threw while reading memento data`, error);
      return undefined;
    }
  }

  function replaceMethod(owner, methodName, replacement) {
    if (!owner) {
      return false;
    }

    try {
      Object.defineProperty(owner, methodName, {
        configurable: true,
        enumerable: typeof owner[methodName] === "function",
        writable: true,
        value: replacement,
      });
      return true;
    } catch (error) {
      try {
        owner[methodName] = replacement;
        return owner[methodName] === replacement;
      } catch (assignError) {
        warn(`Unable to patch ${methodName}`, assignError);
        return false;
      }
    }
  }

  function wrapMementoDataMethod(owner, methodName, unlocked) {
    const original = owner && owner[methodName];
    if (typeof original !== "function") {
      return false;
    }

    const replacement = function (...args) {
      const result = original.apply(this, args);
      if (!Array.isArray(result)) {
        return result;
      }

      const unlockedEntries = result.map((entry) => unlockEntry(entry, unlocked));
      try {
        for (let index = 0; index < result.length; index += 1) {
          result[index] = unlockedEntries[index];
        }
        return result;
      } catch (error) {
        return unlockedEntries;
      }
    };

    replacement.__bigwestsMementoEnablerOriginal = original;
    return replaceMethod(owner, methodName, replacement);
  }

  function wrapRewardCheck(owner, methodName) {
    const original = owner && owner[methodName];
    if (typeof original !== "function") {
      return false;
    }

    const replacement = function () {
      return true;
    };

    replacement.__bigwestsMementoEnablerOriginal = original;
    return replaceMethod(owner, methodName, replacement);
  }

  function installPatches() {
    const metaprogression = typeof Online !== "undefined" ? Online.Metaprogression : undefined;
    const userProfile = typeof Online !== "undefined" ? Online.UserProfile : undefined;
    const unlocked = getUnlockedDisplayType();

    if (!metaprogression || unlocked === undefined) {
      return false;
    }

    if (metaprogression[PATCH_FLAG]) {
      installed = true;
      return true;
    }

    const patchedMementos = wrapMementoDataMethod(metaprogression, "getMementosData", unlocked);
    const patchedSlots = wrapMementoDataMethod(metaprogression, "getMementoSlotData", unlocked);

    if (typeof metaprogression.supportsMemento === "function") {
      const originalSupports = metaprogression.supportsMemento.bind(metaprogression);
      replaceMethod(metaprogression, "supportsMemento", function () {
        return true;
      });
      metaprogression.__bigwestsMementoEnablerOriginalSupportsMemento = originalSupports;
    }

    let patchedRewards = false;
    if (userProfile && typeof userProfile.isRewardUnlocked === "function") {
      patchedRewards = wrapRewardCheck(userProfile, "isRewardUnlocked");
    }

    metaprogression[PATCH_FLAG] = true;

    unlockEntries(readEntries(metaprogression, "getMementosData", []), unlocked);
    unlockEntries(readEntries(metaprogression, "getMementoSlotData", []), unlocked);

    installed = patchedMementos || patchedSlots;

    log("patched", {
      id: MOD_ID,
      mementos: patchedMementos,
      slots: patchedSlots,
      rewards: patchedRewards,
      displayTypeUnlocked: unlocked,
    });

    return installed;
  }

  function tryInstall() {
    if (installed) {
      return true;
    }

    try {
      if (installPatches()) {
        return true;
      }
    } catch (error) {
      warn("failed to install patches", error);
    }

    pollAttempts += 1;
    if (pollAttempts >= MAX_POLL_ATTEMPTS) {
      warn("gave up waiting for Online.Metaprogression/DisplayType");
      return false;
    }

    setTimeout(tryInstall, POLL_INTERVAL_MS);
    return false;
  }

  function startWatchdog() {
    if (startWatchdog.started) {
      return;
    }

    startWatchdog.started = true;
    setInterval(() => {
      const metaprogression = typeof Online !== "undefined" ? Online.Metaprogression : undefined;
      if (metaprogression && !metaprogression[PATCH_FLAG]) {
        installed = false;
        pollAttempts = 0;
        tryInstall();
      }
    }, 2000);
  }

  function onLoaded() {
    log("loaded", { id: MOD_ID, location: window.location?.href ?? "unknown" });

    startWatchdog();

    if (typeof engine !== "undefined" && engine.whenReady) {
      engine.whenReady.then(tryInstall);
    }

    tryInstall();
  }

  window.BigWestsMementoEnabler = {
    install: tryInstall,
    isInstalled: () => installed,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onLoaded, { once: true });
  } else {
    onLoaded();
  }
})();
