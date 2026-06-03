(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BigWestsSettlerLensFeasibility = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const FEASIBILITY = {
    BLOCKED: "blocked",
    NO_FRESH_WATER: "no-fresh-water",
    FRESH_WATER: "fresh-water"
  };

  function classifyCenter(center = {}) {
    const blockedReasons = [];
    if (center.hidden) blockedReasons.push("hidden");
    if (center.invalid) blockedReasons.push("invalid");
    if (center.water) blockedReasons.push("water");
    if (center.mountain) blockedReasons.push("mountain");
    if (center.impassable) blockedReasons.push("impassable");
    if (center.resource) blockedReasons.push("resource");
    if (center.overlapped) blockedReasons.push("too close to settlement");
    if (center.ownedByOther) blockedReasons.push("foreign territory");

    if (blockedReasons.length > 0) {
      return {
        status: FEASIBILITY.BLOCKED,
        label: "Settlement blocked",
        blocked: true,
        freshWater: false,
        blockedReasons
      };
    }

    const freshWater = Boolean(center.freshWater || center.river || center.lake || center.oasis);
    return {
      status: freshWater ? FEASIBILITY.FRESH_WATER : FEASIBILITY.NO_FRESH_WATER,
      label: freshWater ? "Fresh water available" : "No fresh water available",
      blocked: false,
      freshWater,
      blockedReasons: []
    };
  }

  return { FEASIBILITY, classifyCenter };
});
