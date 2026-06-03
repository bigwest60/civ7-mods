(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BigWestsSettlerLensSettlements = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function shouldIncludeSettlementPlayer(player) {
    if (!player) return false;
    if (player.isBarbarian === true) return false;
    return Boolean(player.Cities?.getCities || player.Cities?.getCityIds);
  }

  function shouldDrawExpansionRadiusPlayer(player) {
    if (!shouldIncludeSettlementPlayer(player)) return false;
    return player.isMajor === true;
  }

  return { shouldIncludeSettlementPlayer, shouldDrawExpansionRadiusPlayer };
});
