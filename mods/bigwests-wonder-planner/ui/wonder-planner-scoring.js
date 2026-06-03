(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BigWestsWonderPlannerScoring = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_YIELD_WEIGHTS = {
    YIELD_FOOD: 5,
    YIELD_PRODUCTION: 6,
    YIELD_GOLD: 3,
    YIELD_HAPPINESS: 4,
    YIELD_SCIENCE: 4,
    YIELD_CULTURE: 4,
    YIELD_DIPLOMACY: 4
  };
  const MAX_WEIGHT = 20;
  let activeYieldWeights = { ...DEFAULT_YIELD_WEIGHTS };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function amount(yields, yieldType) {
    return Number(yields?.[yieldType] || 0);
  }

  function resourcePenalty(resource) {
    if (!resource) return 0;
    const classType = String(resource.classType || resource.ResourceClassType || "").toUpperCase();
    if (classType.includes("LUXURY") || classType.includes("STRATEGIC") || classType.includes("TREASURE")) return 24;
    if (classType.includes("BONUS")) return 14;
    return 18;
  }

  function ringPenalty(ring) {
    const distance = Number(ring);
    if (distance <= 0) return 30;
    if (distance === 1) return 12;
    if (distance === 2) return 6;
    return 2;
  }

  function scoreToneFor(score) {
    if (score >= 80) return "strong";
    if (score >= 65) return "good";
    if (score >= 45) return "mixed";
    return "weak";
  }

  function scoreLabelFor(score) {
    if (score >= 80) return "Best";
    if (score >= 65) return "Good";
    if (score >= 45) return "Costly";
    return "Poor";
  }

  function scorePlot(plot = {}) {
    const reasons = [];
    let cost = 0;

    for (const [yieldType, weight] of Object.entries(activeYieldWeights)) {
      const value = amount(plot.yields, yieldType);
      if (!value) continue;
      cost += value * weight;
    }

    const totalYield = Object.keys(activeYieldWeights).reduce((total, yieldType) => total + amount(plot.yields, yieldType), 0);
    if (totalYield >= 7) reasons.push(`High current yield cost (${totalYield})`);
    else if (totalYield >= 4) reasons.push(`Moderate current yield cost (${totalYield})`);
    else reasons.push(`Low current yield cost (${totalYield})`);

    const resPenalty = resourcePenalty(plot.resource);
    if (resPenalty) {
      cost += resPenalty;
      reasons.push(`Resource tile: ${plot.resource.name || plot.resource.type || "resource"}`);
    }

    const occupiedParts = [];
    if (plot.occupied?.constructible) occupiedParts.push("constructible");
    if (plot.occupied?.district) occupiedParts.push("district");
    if (plot.occupied?.improvement) occupiedParts.push("improvement");
    if (plot.occupied === true && !occupiedParts.length) occupiedParts.push("occupied");
    if (occupiedParts.length) {
      cost += 32;
      reasons.push(`Already has ${occupiedParts.join("/")}`);
    }

    const ringCost = ringPenalty(plot.ring);
    cost += ringCost;
    if (Number(plot.ring) <= 1) reasons.push("First-ring city tile");
    else if (Number(plot.ring) === 2) reasons.push("Second-ring city tile");
    else reasons.push("Outer-radius tile");

    if (plot.hidden) {
      cost += 18;
      reasons.push("Hidden tile data");
    }

    const wonderCount = Number(plot.wonderCount || 0);
    const flexibilityBonus = Math.min(10, Math.max(0, wonderCount - 1) * 4);
    if (flexibilityBonus > 0) {
      cost -= flexibilityBonus;
      reasons.push(`Fits ${wonderCount} wonders`);
    }

    const score = clamp(Math.round(100 - cost), 0, 100);
    return {
      score,
      tone: scoreToneFor(score),
      label: scoreLabelFor(score),
      opportunityCost: Math.max(0, Math.round(cost)),
      reasons
    };
  }

  function normalizeWeights(nextWeights = {}) {
    const base = { ...DEFAULT_YIELD_WEIGHTS };
    for (const [yieldType, value] of Object.entries(nextWeights || {})) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_YIELD_WEIGHTS, yieldType)) continue;
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) continue;
      base[yieldType] = clamp(Math.round(parsed), 0, MAX_WEIGHT);
    }
    return base;
  }

  function setWeights(nextWeights = {}) {
    activeYieldWeights = normalizeWeights(nextWeights);
    return { ...activeYieldWeights };
  }

  function resetWeights() {
    activeYieldWeights = { ...DEFAULT_YIELD_WEIGHTS };
    return getWeights();
  }

  function getWeights() {
    return { ...activeYieldWeights };
  }

  function rankWonderPlots(wonders = [], plotScores = new Map()) {
    const ranked = wonders.map(wonder => {
      const scoredPlots = (wonder.plots || [])
        .map(plot => ({ ...plot, scoreInfo: plotScores.get(plot.key) || scorePlot(plot) }))
        .sort((a, b) => b.scoreInfo.score - a.scoreInfo.score || a.key.localeCompare(b.key));
      if (wonder.alreadyBuilt) {
        return {
          ...wonder,
          scoredPlots: [],
          bestPlot: null,
          skipReason: "Already built in city radius"
        };
      }
      return {
        ...wonder,
        scoredPlots,
        bestPlot: null
      };
    });

    const usedPlotKeys = new Set();
    const assignmentOrder = ranked.slice().sort((a, b) => {
      if (a.scoredPlots.length !== b.scoredPlots.length) return a.scoredPlots.length - b.scoredPlots.length;
      const aScore = a.scoredPlots[0]?.scoreInfo?.score ?? -1;
      const bScore = b.scoredPlots[0]?.scoreInfo?.score ?? -1;
      if (aScore !== bScore) return bScore - aScore;
      const aTurns = Number.isFinite(Number(a.turns)) ? Number(a.turns) : 9999;
      const bTurns = Number.isFinite(Number(b.turns)) ? Number(b.turns) : 9999;
      if (aTurns !== bTurns) return aTurns - bTurns;
      return a.name.localeCompare(b.name);
    });

    for (const wonder of assignmentOrder) {
      if (!wonder.scoredPlots.length) {
        wonder.skipReason = wonder.skipReason || "No available legal plots";
        continue;
      }
      const unusedPlot = wonder.scoredPlots.find(plot => !usedPlotKeys.has(plot.key));
      if (!unusedPlot) {
        wonder.bestPlot = null;
        wonder.skipReason = "No conflict-free legal plot available";
        continue;
      }
      wonder.bestPlot = unusedPlot;
      if (wonder.bestPlot?.key) usedPlotKeys.add(wonder.bestPlot.key);
    }

    return ranked.sort((a, b) => {
      const aScore = a.bestPlot?.scoreInfo?.score ?? -1;
      const bScore = b.bestPlot?.scoreInfo?.score ?? -1;
      if (aScore !== bScore) return bScore - aScore;
      const aTurns = Number.isFinite(Number(a.turns)) ? Number(a.turns) : 9999;
      const bTurns = Number.isFinite(Number(b.turns)) ? Number(b.turns) : 9999;
      if (aTurns !== bTurns) return aTurns - bTurns;
      const aReasonWeight = a.bestPlot ? 0 : 1;
      const bReasonWeight = b.bestPlot ? 0 : 1;
      if (aReasonWeight !== bReasonWeight) return aReasonWeight - bReasonWeight;
      return a.name.localeCompare(b.name);
    });
  }

  return {
    DEFAULT_YIELD_WEIGHTS,
    MAX_WEIGHT,
    rankWonderPlots,
    normalizeWeights,
    setWeights,
    getWeights,
    resetWeights,
    resourcePenalty,
    scorePlot,
    scoreToneFor
  };
});
