(function () {
  "use strict";

  const MOD_ID = "bigwests-starter-mod";
  const LOG_PREFIX = "[BigWest's Starter Mod]";

  function log(message, ...details) {
    if (details.length > 0) {
      console.log(LOG_PREFIX, message, ...details);
      return;
    }

    console.log(LOG_PREFIX, message);
  }

  function onLoaded() {
    log("loaded", {
      id: MOD_ID,
      location: window.location?.href ?? "unknown",
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onLoaded, { once: true });
  } else {
    onLoaded();
  }
})();
