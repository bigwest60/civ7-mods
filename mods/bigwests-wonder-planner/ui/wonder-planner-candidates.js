(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BigWestsWonderPlannerCandidates = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function normalizeConstructibleType(constructible, fallback = "") {
    return String(constructible?.ConstructibleType || constructible?.Type || fallback || "");
  }

  function normalizeWonderName(constructible, compose = value => value) {
    const rawName = constructible?.Name || constructible?.ConstructibleType || constructible?.Type || "";
    return compose(rawName) || normalizeConstructibleType(constructible);
  }

  function parseFailureReason(result = {}) {
    if (result.Success) return "";
    if (result.InQueue) return "Already in construction queue";
    if (result.InsufficientFunds) return "Insufficient resources";
    if (result?.FailureReason) return String(result.FailureReason);
    if (result?.FailureReasonText) return String(result.FailureReasonText);
    if (result?.Error) return String(result.Error);
    if (result?.FailureText) return String(result.FailureText);
    if (result?.Reason) return String(result.Reason);
    if (result?.Message) return String(result.Message);
    return "Not buildable with current city state";
  }

  function isWonderConstructible(constructible) {
    return Boolean(constructible && constructible.ConstructibleClass === "WONDER");
  }

  function defaultPlotNormalizer(plot) {
    if (plot == null) return null;
    if (Number.isFinite(Number(plot))) {
      const plotIndex = Number(plot);
      return { plotIndex, key: String(plotIndex), raw: plot };
    }

    const x = Number(plot.x ?? plot.i ?? plot.location?.x ?? plot.location?.i);
    const y = Number(plot.y ?? plot.j ?? plot.location?.y ?? plot.location?.j);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      return { location: { x, y }, key: `${x},${y}`, raw: plot };
    }

    const plotIndex = Number(plot.plotIndex ?? plot.index ?? plot.PlotIndex);
    if (Number.isFinite(plotIndex)) {
      return { plotIndex, key: String(plotIndex), raw: plot };
    }

    return null;
  }

  function collectPlots(result, normalizePlot = defaultPlotNormalizer) {
    const seen = new Set();
    const plots = [];
    const sources = [
      { name: "Plots", values: result?.Plots || [] },
      { name: "ExpandUrbanPlots", values: result?.ExpandUrbanPlots || [] }
    ];

    for (const source of sources) {
      for (const rawPlot of source.values) {
        const plot = normalizePlot(rawPlot);
        if (!plot) continue;
        const key = plot.key || (plot.location ? `${plot.location.x},${plot.location.y}` : String(plot.plotIndex));
        if (!key || seen.has(key)) continue;
        seen.add(key);
        plots.push({ ...plot, key, source: source.name });
      }
    }

    return plots;
  }

  function normalizeWonderCandidates(queryResults = [], options = {}) {
    const lookupConstructible = options.lookupConstructible || (() => null);
    const normalizePlot = options.normalizePlot || defaultPlotNormalizer;
    const compose = options.compose || (value => value);
    const getTurnsLeft = options.getTurnsLeft || (() => null);
    const getIcon = options.getIcon || ((constructible, type) => type || "WONDER");
    const candidates = [];

    for (const entry of queryResults || []) {
      const result = entry?.result;
      if (!result || !result.Success || result.InQueue || result.InsufficientFunds) continue;

      const constructible = lookupConstructible(entry.index);
      if (!isWonderConstructible(constructible)) continue;

      const plots = collectPlots(result, normalizePlot);
      if (!plots.length) continue;

      const type = normalizeConstructibleType(constructible, entry.index);
      candidates.push({
        index: entry.index,
        type,
        name: normalizeWonderName(constructible, compose),
        icon: getIcon(constructible, type),
        description: constructible.Description || "",
        tooltip: constructible.Tooltip || "",
        cost: Number(constructible.Cost || 0),
        turns: getTurnsLeft(type),
        plots
      });
    }

    candidates.sort((a, b) => {
      const aTurns = Number.isFinite(Number(a.turns)) ? Number(a.turns) : 9999;
      const bTurns = Number.isFinite(Number(b.turns)) ? Number(b.turns) : 9999;
      if (aTurns !== bTurns) return aTurns - bTurns;
      return a.name.localeCompare(b.name);
    });

    return candidates;
  }

  function collectRejects(queryResults = [], options = {}) {
    const lookupConstructible = options.lookupConstructible || (() => null);
    const compose = options.compose || (value => value);
    const rejects = [];
    const seen = new Set();

    for (const entry of queryResults || []) {
      const result = entry?.result;
      if (!result) continue;
      if (result.Success && !result.InQueue && !result.InsufficientFunds) continue;

      const constructible = lookupConstructible(entry.index);
      if (!isWonderConstructible(constructible)) continue;

      const type = normalizeConstructibleType(constructible, entry.index);
      if (seen.has(type)) continue;

      const reason = parseFailureReason(result);
      if (!reason) continue;
      seen.add(type);
      rejects.push({
        index: entry.index,
        type,
        name: normalizeWonderName(constructible, compose),
        reason
      });
    }

    rejects.sort((a, b) => a.name.localeCompare(b.name));
    return rejects;
  }

  function groupWonderPlots(wonders = []) {
    const grouped = new Map();
    for (const wonder of wonders) {
      for (const plot of wonder.plots || []) {
        if (!plot?.key) continue;
        if (!grouped.has(plot.key)) {
          grouped.set(plot.key, {
            ...plot,
            wonders: []
          });
        }
        grouped.get(plot.key).wonders.push({
          type: wonder.type,
          name: wonder.name,
          icon: wonder.icon,
          turns: wonder.turns
        });
      }
    }
    return grouped;
  }

  return {
    collectPlots,
    defaultPlotNormalizer,
    collectRejects,
    groupWonderPlots,
    normalizeWonderCandidates
  };
});
