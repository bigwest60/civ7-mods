/**
 * BigWest's Wonder Planner
 *
 * Selected-city UI helper for ranking legal wonder plots by opportunity cost.
 */
(function () {
  "use strict";

  const MOD_ID = "bigwests-wonder-planner";
  const STORAGE_KEY = `${MOD_ID}:enabled`;
  const WEIGHTS_STORAGE_KEY = `${MOD_ID}:weights`;
  const INPUT_TOGGLE = "bigwests-wonder-planner-toggle";
  const HOTKEY_EVENT = `hotkey-${INPUT_TOGGLE}`;
  const DOCK_SLOT_ID = "panel-sub-system-dock-mod-slot";
  const RADIUS = 3;
  const STATUS_TEXT = "Select one of your cities. Ctrl+W toggles.";

  const RADIUS_FILL = { x: 0.08, y: 0.42, z: 0.7, w: 0.16 };
  const BEST_FILL = { x: 0.92, y: 0.78, z: 0.18, w: 0.62 };
  const FOCUS_FILL = { x: 1, y: 1, z: 1, w: 0.46 };
  const TONE_FILLS = {
    strong: { x: 0.12, y: 0.7, z: 0.22, w: 0.42 },
    good: { x: 0.82, y: 0.68, z: 0.2, w: 0.4 },
    mixed: { x: 0.84, y: 0.38, z: 0.12, w: 0.4 },
    weak: { x: 0.72, y: 0.08, z: 0.08, w: 0.38 }
  };
  const RADIUS_BORDER_STYLE = {
    style: "CultureBorder_Closed",
    primaryColor: { x: 0.25, y: 0.72, z: 1, w: 0.78 },
    secondaryColor: { x: 0.06, y: 0.2, z: 0.4, w: 0.64 }
  };
  const FOCUS_BORDER_STYLE = {
    style: "CultureBorder_Closed",
    primaryColor: { x: 1, y: 0.92, z: 0.3, w: 0.98 },
    secondaryColor: { x: 0.18, y: 0.95, z: 1, w: 0.82 }
  };
  const YIELD_ORDER = [
    { icon: "YIELD_FOOD", name: "Food" },
    { icon: "YIELD_PRODUCTION", name: "Production" },
    { icon: "YIELD_GOLD", name: "Gold" },
    { icon: "YIELD_HAPPINESS", name: "Happiness" },
    { icon: "YIELD_SCIENCE", name: "Science" },
    { icon: "YIELD_CULTURE", name: "Culture" },
    { icon: "YIELD_DIPLOMACY", name: "Influence" }
  ];

  const WEIGHT_PRESET_LABELS = {
    YIELD_FOOD: "Food Priority",
    YIELD_PRODUCTION: "Production Priority",
    YIELD_GOLD: "Gold Priority",
    YIELD_HAPPINESS: "Happiness Priority",
    YIELD_SCIENCE: "Science Priority",
    YIELD_CULTURE: "Culture Priority",
    YIELD_DIPLOMACY: "Diplomacy Priority"
  };

  const state = {
    enabled: localStorage.getItem(STORAGE_KEY) === "1",
    scoringWeights: globalThis.BigWestsWonderPlannerScoring.getWeights(),
    initialized: false,
    root: null,
    toggle: null,
    titleMeta: null,
    status: null,
    content: null,
    details: null,
    mapIconLayer: null,
    overlayGroup: null,
    radiusOverlay: null,
    radiusBorderOverlay: null,
    candidateOverlays: {},
    bestOverlay: null,
    focusOverlay: null,
    focusBorderOverlay: null,
    dockRetryTimer: null,
    dockRetryCount: 0,
    dockObserver: null,
    dockWatchTimer: null,
    refreshTimer: null,
    iconRefreshTimer: null,
    lastInputToggleAt: 0,
    lastCoords: null,
    analysis: null,
    focusedPlotKey: "",
    pinnedPlotKey: "",
    selectedWonderType: "",
    activeTab: "plan",
    lastRejections: [],
    pendingScoringWeights: {},
    weightDebounceTimer: null
  };

  function log(message, ...details) {
    console.log(`[${MOD_ID}] ${message}`, ...details);
  }

  function safe(fn, fallback = null) {
    try {
      return fn();
    } catch (error) {
      console.warn(`[${MOD_ID}]`, error);
      return fallback;
    }
  }

  function safeJsonParse(value, fallback = null) {
    try {
      if (typeof value !== "string") return fallback;
      return JSON.parse(value);
    } catch (error) {
      console.warn(`[${MOD_ID}]`, error);
      return fallback;
    }
  }

  function compose(tagOrText) {
    if (!tagOrText) return "";
    return safe(() => Locale?.compose ? Locale.compose(tagOrText) : tagOrText, tagOrText);
  }

  function stripIconMarkup(text) {
    return String(text || "")
      .replace(/\{icon:[^}]+\}\s*/gi, "")
      .replace(/\[icon:[^\]]+\]\s*/gi, "")
      .trim();
  }

  function formatWeightLabel(yieldType) {
    return WEIGHT_PRESET_LABELS[yieldType] || yieldType;
  }

  function setScoringWeights(nextWeights = {}) {
    state.scoringWeights = globalThis.BigWestsWonderPlannerScoring.setWeights(nextWeights);
    localStorage.setItem(WEIGHTS_STORAGE_KEY, JSON.stringify(state.scoringWeights));
    if (state.analysis) refreshNow(true);
  }

  function resetScoringWeights() {
    if (state.weightDebounceTimer != null) clearTimeout(state.weightDebounceTimer);
    state.weightDebounceTimer = null;
    state.pendingScoringWeights = {};
    state.scoringWeights = globalThis.BigWestsWonderPlannerScoring.resetWeights();
    localStorage.removeItem(WEIGHTS_STORAGE_KEY);
    if (state.analysis) refreshNow(true);
  }

  function loadScoringWeights() {
    const saved = safeJsonParse(localStorage.getItem(WEIGHTS_STORAGE_KEY), null);
    if (saved && typeof saved === "object") {
      state.scoringWeights = globalThis.BigWestsWonderPlannerScoring.setWeights(saved);
      return;
    }
    state.scoringWeights = globalThis.BigWestsWonderPlannerScoring.getWeights();
  }

  function normalizePlotCoords(value) {
    if (!value) return null;
    const x = Number(value.x ?? value.i ?? value.location?.x ?? value.location?.i);
    const y = Number(value.y ?? value.j ?? value.location?.y ?? value.location?.j);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  function plotKey(location) {
    const coords = normalizePlotCoords(location);
    return coords ? `${coords.x},${coords.y}` : "";
  }

  function getLocalPlayerID() {
    return typeof GameContext !== "undefined" ? GameContext.localPlayerID : -1;
  }

  function getPlotIndex(location) {
    if (!location || typeof GameplayMap === "undefined") return -1;
    return safe(() => {
      if (GameplayMap.getIndexFromLocation) return GameplayMap.getIndexFromLocation(location);
      if (GameplayMap.getIndexFromXY) return GameplayMap.getIndexFromXY(location.x, location.y);
      return -1;
    }, -1);
  }

  function getPlotLocation(plotIndex) {
    if (plotIndex == null || typeof GameplayMap === "undefined") return null;
    return normalizePlotCoords(safe(() => GameplayMap.getLocationFromIndex(plotIndex), null));
  }

  function getPlotIndexesInRadius(coords) {
    const location = normalizePlotCoords(coords);
    if (!location || typeof GameplayMap === "undefined") return [];
    return safe(() => GameplayMap.getPlotIndicesInRadius(location.x, location.y, RADIUS) || [], []);
  }

  function getDistanceFromCenter(center, location) {
    if (!center || !location || typeof GameplayMap === "undefined") return 99;
    const direct = safe(() => GameplayMap.getPlotDistance?.(center.x, center.y, location.x, location.y), null);
    if (Number.isFinite(direct)) return direct;
    const dx = location.x - center.x;
    const dy = location.y - center.y;
    return Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx + dy));
  }

  function lookupByIndex(collectionName, index) {
    return safe(() => {
      const collection = GameInfo?.[collectionName];
      return collection?.lookup ? collection.lookup(index) : null;
    }, null);
  }

  function createStyle() {
    if (document.getElementById(`${MOD_ID}-style`)) return;
    const style = document.createElement("style");
    style.id = `${MOD_ID}-style`;
    style.textContent = `
      #bwwp-root {
        position: absolute;
        right: 1.5rem;
        top: 8.25rem;
        width: 28rem;
        max-height: calc(100vh - 11rem);
        z-index: 9997;
        color: #f7f0df;
        font-size: 1rem;
        pointer-events: none;
      }
      #bwwp-root[data-docked="true"] {
        position: relative;
        right: auto;
        top: auto;
        width: 3.55rem;
        max-height: none;
        z-index: 20;
        pointer-events: auto;
      }
      #bwwp-toggle { pointer-events: auto; }
      #bwwp-toggle .ssb__button-icon.bwwp {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 2.15rem;
        height: 2.15rem;
        background-image: none;
        color: #f5d879;
        line-height: 1;
      }
      #bwwp-toggle .bwwp-emblem {
        position: relative;
        width: 1.72rem;
        height: 1.72rem;
        border: 0.08rem solid rgba(246, 211, 128, 0.96);
        border-radius: 50%;
        background:
          radial-gradient(circle at 50% 43%, rgba(76, 175, 188, 0.42), transparent 35%),
          linear-gradient(180deg, rgba(40, 53, 55, 0.98), rgba(9, 13, 16, 0.98));
        box-shadow:
          inset 0 0 0 0.08rem rgba(0, 0, 0, 0.6),
          inset 0 0.18rem 0.25rem rgba(255, 255, 255, 0.12),
          0 0 0.32rem rgba(246, 211, 128, 0.44);
        overflow: hidden;
      }
      #bwwp-toggle .bwwp-radius-mark {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 1.18rem;
        height: 1.18rem;
        border: 0.08rem solid rgba(120, 231, 224, 0.74);
        transform: translate(-50%, -50%) rotate(30deg);
        box-shadow: 0 0 0.26rem rgba(97, 225, 224, 0.38);
      }
      #bwwp-toggle .bwwp-radius-mark::before,
      #bwwp-toggle .bwwp-radius-mark::after {
        content: "";
        position: absolute;
        left: 50%;
        top: 50%;
        width: 0.18rem;
        height: 0.18rem;
        border-radius: 50%;
        background: rgba(255, 238, 164, 0.95);
        box-shadow: 0 0 0.16rem rgba(255, 219, 111, 0.7);
      }
      #bwwp-toggle .bwwp-radius-mark::before { transform: translate(-50%, -50%); }
      #bwwp-toggle .bwwp-radius-mark::after { transform: translate(0.43rem, -0.5rem); }
      #bwwp-toggle .bwwp-wonder-mark {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 1.12rem;
        height: 1.12rem;
        transform: translate(-50%, -46%);
        filter: drop-shadow(0 0.09rem 0.08rem rgba(0, 0, 0, 0.86));
      }
      #bwwp-toggle .bwwp-wonder-mark svg {
        display: block;
        width: 100%;
        height: 100%;
      }
      #bwwp-toggle .bwwp-svg-shadow { fill: rgba(0, 0, 0, 0.68); }
      #bwwp-toggle .bwwp-svg-gold { fill: #f5d879; }
      #bwwp-toggle[data-enabled="true"] .bwwp-emblem {
        border-color: rgba(168, 255, 255, 0.98);
        box-shadow:
          inset 0 0 0 0.08rem rgba(0, 0, 0, 0.6),
          inset 0 0.18rem 0.25rem rgba(255, 255, 255, 0.13),
          0 0 0.48rem rgba(105, 224, 225, 0.82);
      }
      #bwwp-toggle[data-enabled="true"] .bwwp-radius-mark {
        border-color: rgba(172, 255, 252, 0.92);
        box-shadow: 0 0 0.36rem rgba(103, 231, 230, 0.66);
      }
      #bwwp-panel {
        display: none;
        margin-top: 3.5rem;
        padding: 0.85rem 1rem 1rem;
        border: 0.0625rem solid rgba(228, 198, 128, 0.56);
        border-radius: 0.375rem;
        background: rgba(13, 17, 19, 0.92);
        box-shadow: 0 0.5rem 1.5rem rgba(0, 0, 0, 0.4);
        pointer-events: auto;
      }
      #bwwp-root[data-docked="true"] #bwwp-panel {
        position: absolute;
        top: 3.75rem;
        right: 0;
        width: 28rem;
        max-height: calc(100vh - 8rem);
        overflow-y: auto;
        margin-top: 0;
      }
      #bwwp-root[data-enabled="true"] #bwwp-panel { display: block; }
      .bwwp-title-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.75rem;
        margin-bottom: 0.45rem;
      }
      .bwwp-title {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        color: #f5d879;
        font-size: 1rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwwp-hotkey-reminder {
        display: inline-flex;
        align-items: center;
        min-height: 1.25rem;
        padding: 0 0.4rem;
        border: 0.0625rem solid rgba(245, 216, 121, 0.42);
        border-radius: 0.25rem;
        color: #f8df78;
        background: rgba(128, 97, 28, 0.26);
        font-size: 0.72rem;
        font-weight: 800;
        line-height: 1;
        text-transform: none;
        white-space: nowrap;
      }
      .bwwp-title-meta {
        color: #b9d7d9;
        font-size: 0.8rem;
        white-space: nowrap;
      }
      .bwwp-status {
        margin-bottom: 0.7rem;
        color: #c2d6d7;
        font-size: 0.875rem;
        line-height: 1.25;
      }
      .bwwp-facts, .bwwp-chip-list {
        display: flex;
        flex-wrap: wrap;
        gap: 0.45rem;
        margin-bottom: 0.65rem;
      }
      .bwwp-chip {
        display: flex;
        align-items: center;
        gap: 0.45em;
        min-width: 4.7em;
        min-height: 2.55em;
        padding: 0.3em 0.55em;
        border: 0.0625rem solid rgba(255, 255, 255, 0.14);
        border-radius: 0.3125rem;
        background: rgba(255, 255, 255, 0.08);
        font-size: 0.86rem;
      }
      .bwwp-fact { flex-direction: column; align-items: flex-start; justify-content: center; min-width: 7.25em; gap: 0.15em; }
      .bwwp-fact-value, .bwwp-chip-value {
        color: #f7e7a9;
        font-size: 1.25em;
        font-weight: 800;
        line-height: 1;
      }
      .bwwp-fact-label, .bwwp-chip-label {
        color: #b9d7d9;
        font-size: 0.74em;
        line-height: 1.1;
        text-transform: lowercase;
      }
      .bwwp-chip-icon-wrap { display: flex; width: 2em; height: 2em; flex: 0 0 2em; align-items: center; justify-content: center; }
      .bwwp-chip-icon { display: block; width: 100%; height: 100%; }
      .bwwp-chip > div:last-child { min-width: 0; }
      .bwwp-chip-value { max-width: 10.5rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bwwp-verdict {
        display: grid;
        grid-template-columns: 5.5rem 1fr;
        gap: 0.75rem;
        align-items: center;
      }
      .bwwp-verdict-score {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 4.5rem;
        border: 0.0625rem solid rgba(255, 255, 255, 0.16);
        border-radius: 0.375rem;
        color: #f7e7a9;
        background: rgba(255, 255, 255, 0.08);
        font-size: 2rem;
        font-weight: 800;
      }
      .bwwp-verdict-score[data-tone="strong"] { border-color: rgba(126, 220, 118, 0.78); color: #c6f6a8; background: rgba(48, 112, 52, 0.28); }
      .bwwp-verdict-score[data-tone="good"] { border-color: rgba(235, 203, 98, 0.76); color: #f8df78; background: rgba(128, 97, 28, 0.3); }
      .bwwp-verdict-score[data-tone="mixed"] { border-color: rgba(235, 149, 69, 0.76); color: #f2ad62; background: rgba(132, 73, 28, 0.3); }
      .bwwp-verdict-score[data-tone="weak"] { border-color: rgba(236, 102, 92, 0.78); color: #ff9288; background: rgba(124, 39, 35, 0.32); }
      .bwwp-verdict-title { margin-bottom: 0.25rem; color: #f5d879; font-size: 1.05rem; font-weight: 800; }
      .bwwp-verdict-summary { color: #e7dfca; font-size: 0.9rem; line-height: 1.25; }
      .bwwp-section {
        padding-top: 0.65rem;
        border-top: 0.0625rem solid rgba(255, 255, 255, 0.12);
      }
      .bwwp-section + .bwwp-section { margin-top: 0.65rem; }
      .bwwp-heading {
        margin-bottom: 0.4rem;
        color: #e9c96d;
        font-size: 0.88rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwwp-list {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
      }
      .bwwp-row {
        display: grid;
        grid-template-columns: 3.6rem 1fr 4.4rem;
        gap: 0.55rem;
        align-items: center;
        min-height: 3rem;
        padding: 0.38rem 0.5rem;
        border: 0.0625rem solid rgba(255, 255, 255, 0.13);
        border-radius: 0.3125rem;
        background: rgba(255, 255, 255, 0.07);
      }
      .bwwp-row:hover, .bwwp-row[data-focused="true"] {
        border-color: rgba(245, 216, 121, 0.7);
        background: rgba(245, 216, 121, 0.12);
      }
      .bwwp-score {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 2.3rem;
        border-radius: 0.25rem;
        color: #f9f1d8;
        font-size: 1.18rem;
        font-weight: 800;
        background: rgba(255, 255, 255, 0.09);
      }
      .bwwp-score[data-tone="strong"] { color: #c6f6a8; background: rgba(48, 112, 52, 0.35); }
      .bwwp-score[data-tone="good"] { color: #f8df78; background: rgba(128, 97, 28, 0.35); }
      .bwwp-score[data-tone="mixed"] { color: #f2ad62; background: rgba(132, 73, 28, 0.35); }
      .bwwp-score[data-tone="weak"] { color: #ff9288; background: rgba(124, 39, 35, 0.36); }
      .bwwp-name {
        color: #f4ead0;
        font-size: 0.9rem;
        font-weight: 800;
        line-height: 1.15;
      }
      .bwwp-meta {
        color: #b9d7d9;
        font-size: 0.76rem;
        line-height: 1.15;
      }
      .bwwp-plot {
        color: #f7e7a9;
        font-size: 0.78rem;
        font-weight: 800;
        text-align: right;
      }
      .bwwp-lines {
        display: flex;
        flex-direction: column;
        gap: 0.28rem;
      }
      .bwwp-line {
        color: #ede4cf;
        font-size: 0.875rem;
        line-height: 1.2;
      }
      .bwwp-muted {
        color: #b7b0a0;
        font-size: 0.875rem;
      }
      .bwwp-empty-state {
        padding: 0.48rem 0.58rem;
        border: 0.0625rem solid rgba(242, 173, 98, 0.38);
        border-radius: 0.3125rem;
        color: #f2d1a7;
        background: rgba(132, 73, 28, 0.2);
        font-size: 0.86rem;
        line-height: 1.25;
      }
      .bwwp-yields {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
      }
      .bwwp-yield {
        display: flex;
        align-items: center;
        gap: 0.2rem;
        min-width: 2.6rem;
        padding: 0.2rem 0.32rem;
        border-radius: 0.25rem;
        background: rgba(255, 255, 255, 0.08);
        color: #f7e7a9;
        font-size: 0.78rem;
        font-weight: 800;
      }
      .bwwp-yield fxs-icon {
        width: 1.2rem;
        height: 1.2rem;
      }
      .bwwp-tabs {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.35rem;
        margin: 0.55rem 0 0.7rem;
      }
      .bwwp-controls {
        display: flex;
        gap: 0.4rem;
      }
      .bwwp-action-btn {
        min-height: 1.8rem;
        padding: 0 0.65rem;
        border: 0.0625rem solid rgba(255, 255, 255, 0.16);
        border-radius: 0.25rem;
        color: #cce6e8;
        background: rgba(255, 255, 255, 0.06);
        font-size: 0.76rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwwp-tab {
        min-height: 1.8rem;
        border: 0.0625rem solid rgba(255, 255, 255, 0.14);
        border-radius: 0.25rem;
        color: #c9d6d4;
        background: rgba(255, 255, 255, 0.06);
        font-size: 0.78rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwwp-tab[data-active="true"] {
        border-color: rgba(168, 255, 255, 0.5);
        color: #a8ffff;
        background: rgba(37, 104, 109, 0.28);
      }
      .bwwp-diagnostic {
        margin-top: 0.55rem;
        padding-top: 0.45rem;
        border-top: 0.0625rem solid rgba(255, 255, 255, 0.1);
        color: #8ea4a5;
        font-size: 0.72rem;
        line-height: 1.15;
      }
      .bwwp-legend-list {
        display: grid;
        gap: 0.28rem;
        margin-top: 0.35rem;
      }
      .bwwp-legend-item {
        display: grid;
        grid-template-columns: 0.92rem 1fr;
        gap: 0.36rem;
        align-items: center;
        color: #dce7e8;
        font-size: 0.75rem;
      }
      .bwwp-legend-swatch {
        width: 0.78rem;
        height: 0.78rem;
        border-radius: 0.5rem;
        border: 0.0625rem solid rgba(255, 255, 255, 0.2);
      }
      .bwwp-slider-list {
        display: grid;
        gap: 0.45rem;
        margin-top: 0.45rem;
      }
      .bwwp-slider-row {
        display: grid;
        grid-template-columns: 7.4rem 1fr 2.5rem;
        gap: 0.45rem;
        align-items: center;
      }
      .bwwp-slider-row label {
        color: #c9d6d4;
        font-size: 0.77rem;
      }
      .bwwp-slider-row input {
        width: 100%;
      }
      .bwwp-slider-row span {
        color: #f7e7a9;
        font-size: 0.82rem;
        font-weight: 800;
        text-align: right;
      }
      .bwwp-help {
        margin-top: 0.35rem;
        padding-top: 0.4rem;
        border-top: 0.0625rem solid rgba(255, 255, 255, 0.1);
        color: #bed3d4;
        font-size: 0.76rem;
        line-height: 1.2;
      }
      .bwwp-help ul {
        padding-left: 1rem;
      }
      .bwwp-warning-list {
        display: flex;
        flex-direction: column;
        gap: 0.28rem;
      }
      .bwwp-warning {
        padding: 0.28rem 0.42rem;
        border: 0.0625rem solid rgba(242, 173, 98, 0.36);
        border-radius: 0.25rem;
        color: #f2d1a7;
        background: rgba(132, 73, 28, 0.18);
        font-size: 0.78rem;
        line-height: 1.2;
      }
      .bwwp-row[data-selected="true"] {
        border-color: rgba(168, 255, 255, 0.74);
        background: rgba(37, 104, 109, 0.22);
      }
      .bwwp-row[data-pinned="true"] {
        box-shadow: inset 0 0 0 0.0625rem rgba(255, 230, 112, 0.72);
      }
      #bwwp-map-icons {
        position: fixed;
        inset: 0;
        z-index: 9996;
        pointer-events: none;
      }
      .bwwp-map-icon {
        position: absolute;
        display: flex;
        width: 2.65rem;
        height: 2.65rem;
        align-items: center;
        justify-content: center;
        transform: translate(-50%, -50%);
        border: 0.125rem solid rgba(255, 230, 112, 0.98);
        border-radius: 50%;
        background: rgba(10, 12, 14, 0.82);
        box-shadow: 0 0 0.65rem rgba(255, 220, 80, 0.72), 0 0.125rem 0.35rem rgba(0, 0, 0, 0.7);
      }
      .bwwp-map-icon fxs-icon {
        width: 2rem;
        height: 2rem;
      }
      .bwwp-map-icon-count {
        position: absolute;
        right: -0.25rem;
        bottom: -0.25rem;
        min-width: 1.1rem;
        height: 1.1rem;
        padding: 0 0.18rem;
        border-radius: 0.55rem;
        background: #f5d879;
        color: #111417;
        font-size: 0.7rem;
        font-weight: 800;
        line-height: 1.1rem;
        text-align: center;
      }
    `;
    document.head.appendChild(style);
  }

  function setChildren(parent, children = []) {
    if (!parent) return;
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    for (const child of children) parent.appendChild(child);
  }

  function ensureMapIconLayer() {
    if (state.mapIconLayer?.isConnected) return state.mapIconLayer;
    let layer = document.getElementById("bwwp-map-icons");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "bwwp-map-icons";
      layer.setAttribute("data-pointer-passthrough", "true");
      document.body.appendChild(layer);
    }
    state.mapIconLayer = layer;
    return layer;
  }

  function clearMapIcons() {
    if (!state.mapIconLayer) return;
    while (state.mapIconLayer.firstChild) state.mapIconLayer.removeChild(state.mapIconLayer.firstChild);
  }

  function createUI() {
    if (state.root) return;
    createStyle();
    const staleRoot = document.getElementById("bwwp-root");
    if (staleRoot?.parentElement) staleRoot.parentElement.removeChild(staleRoot);

    const root = document.createElement("div");
    root.id = "bwwp-root";
    root.className = "font-body";
    root.dataset.enabled = String(state.enabled);
    root.setAttribute("data-pointer-passthrough", "true");

    const toggle = document.createElement("fxs-activatable");
    toggle.id = "bwwp-toggle";
    toggle.title = "BigWest's Wonder Planner";
    toggle.setAttribute("data-tooltip-content", "BigWest's Wonder Planner (Ctrl+W)");
    toggle.setAttribute("data-audio-group-ref", "audio-panel-sub-system-dock");
    toggle.setAttribute("data-audio-focus-ref", "data-audio-focus-small");
    toggle.setAttribute("data-audio-press-ref", "data-audio-press-small");
    toggle.setAttribute("data-audio-activate-ref", "none");
    toggle.className = "ssb__button ssb__element bwwp";
    toggle.dataset.enabled = String(state.enabled);
    toggle.addEventListener("action-activate", () => setEnabled(!state.enabled));

    const iconBg = document.createElement("div");
    iconBg.className = "ssb__button-iconbg bwwp";
    const iconBgHover = iconBg.cloneNode();
    iconBgHover.classList.add("ssb__button-iconbg--hover");
    const iconBgActive = iconBg.cloneNode();
    iconBgActive.classList.add("ssb__button-iconbg--active");
    const iconBgDisabled = iconBg.cloneNode();
    iconBgDisabled.classList.add("ssb__button-iconbg--disabled");
    const icon = document.createElement("div");
    icon.className = "ssb__button-icon bwwp";
    icon.setAttribute("aria-label", "Wonder Planner");
    const emblem = document.createElement("div");
    emblem.className = "bwwp-emblem";
    const radiusMark = document.createElement("div");
    radiusMark.className = "bwwp-radius-mark";
    const wonderMark = document.createElement("div");
    wonderMark.className = "bwwp-wonder-mark";
    wonderMark.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path class="bwwp-svg-shadow" d="M7 24h18v3H7zM8 21h16v3H8zM10 12h4v9h-4zM16 12h4v9h-4zM22 12h4v9h-4zM6 10l10-6 10 6v3H6z"/><path class="bwwp-svg-gold" d="M7 23h18v3H7zM9 20h14v3H9zM10 12h3v8h-3zM16 12h3v8h-3zM22 12h3v8h-3zM6 10l10-6 10 6v2H6z"/></svg>';
    emblem.appendChild(radiusMark);
    emblem.appendChild(wonderMark);
    icon.appendChild(emblem);
    toggle.appendChild(iconBg);
    toggle.appendChild(iconBgHover);
    toggle.appendChild(iconBgActive);
    toggle.appendChild(iconBgDisabled);
    toggle.appendChild(icon);

    const panel = document.createElement("div");
    panel.id = "bwwp-panel";
    const titleRow = document.createElement("div");
    titleRow.className = "bwwp-title-row";
    const title = document.createElement("div");
    title.className = "bwwp-title font-title";
    title.textContent = "Wonder Planner";
    const hotkeyReminder = document.createElement("span");
    hotkeyReminder.className = "bwwp-hotkey-reminder font-body";
    hotkeyReminder.textContent = "Ctrl+W";
    title.appendChild(hotkeyReminder);
    const titleMeta = document.createElement("div");
    titleMeta.className = "bwwp-title-meta font-body";
    titleRow.appendChild(title);
    titleRow.appendChild(titleMeta);
    const controls = document.createElement("div");
    controls.className = "bwwp-controls";
    const recompute = document.createElement("button");
    recompute.className = "bwwp-action-btn font-body";
    recompute.type = "button";
    recompute.textContent = "Recompute";
    recompute.addEventListener("click", () => refreshNow(true));
    const clear = document.createElement("button");
    clear.className = "bwwp-action-btn font-body";
    clear.type = "button";
    clear.textContent = "Clear";
    clear.addEventListener("click", clearPlannerData);
    controls.appendChild(recompute);
    controls.appendChild(clear);
    panel.appendChild(controls);
    const status = document.createElement("div");
    status.className = "bwwp-status font-body";
    const content = document.createElement("div");
    content.className = "bwwp-content";
    const details = document.createElement("div");
    details.className = "bwwp-details";
    panel.appendChild(titleRow);
    panel.appendChild(status);
    panel.appendChild(content);
    panel.appendChild(details);
    root.appendChild(toggle);
    root.appendChild(panel);

    state.root = root;
    state.toggle = toggle;
    state.titleMeta = titleMeta;
    state.status = status;
    state.content = content;
    state.details = details;
    attachRoot(root);
    observeDockSlot();
    renderEmpty(STATUS_TEXT);
  }

  function getDockSlot() {
    return document.getElementById(DOCK_SLOT_ID);
  }

  function attachRoot(root) {
    const dockSlot = getDockSlot();
    if (dockSlot) {
      dockSlot.appendChild(root);
      root.dataset.docked = "true";
      return true;
    }
    root.dataset.docked = "false";
    document.body.appendChild(root);
    scheduleDockAttach();
    return false;
  }

  function isAttachedToCurrentDock() {
    const dockSlot = getDockSlot();
    return Boolean(state.root && dockSlot && state.root.isConnected && state.root.parentElement === dockSlot);
  }

  function scheduleDockAttach() {
    if (state.dockRetryTimer != null || state.dockRetryCount >= 60 || isAttachedToCurrentDock()) return;
    state.dockRetryTimer = setTimeout(() => {
      state.dockRetryTimer = null;
      state.dockRetryCount += 1;
      tryAttachToDock();
      if (!isAttachedToCurrentDock()) scheduleDockAttach();
    }, 500);
  }

  function tryAttachToDock() {
    if (!state.root) return;
    const dockSlot = getDockSlot();
    if (dockSlot) {
      if (state.root.parentElement !== dockSlot) dockSlot.appendChild(state.root);
      state.root.dataset.docked = "true";
      state.dockRetryCount = 0;
      return;
    }
    if (!state.root.parentElement) document.body.appendChild(state.root);
    state.root.dataset.docked = "false";
    scheduleDockAttach();
  }

  function observeDockSlot() {
    if (state.dockObserver || typeof MutationObserver === "undefined") return;
    state.dockObserver = new MutationObserver(() => tryAttachToDock());
    state.dockObserver.observe(document.body, { childList: true, subtree: true });
    startDockWatch();
  }

  function startDockWatch() {
    if (state.dockWatchTimer != null) return;
    state.dockWatchTimer = setInterval(() => {
      if (!isAttachedToCurrentDock()) tryAttachToDock();
    }, 2000);
  }

  function cancelDockAttach() {
    if (state.dockRetryTimer != null) {
      clearTimeout(state.dockRetryTimer);
      state.dockRetryTimer = null;
    }
    if (state.dockWatchTimer != null) {
      clearInterval(state.dockWatchTimer);
      state.dockWatchTimer = null;
    }
    safe(() => state.dockObserver?.disconnect());
    state.dockObserver = null;
  }

  function ensureOverlay() {
    if (state.overlayGroup || typeof WorldUI === "undefined") return;
    state.overlayGroup = WorldUI.createOverlayGroup("BigWestsWonderPlannerOverlay", 1);
    state.radiusOverlay = state.overlayGroup?.addPlotOverlay();
    state.radiusBorderOverlay = state.overlayGroup?.addBorderOverlay(RADIUS_BORDER_STYLE);
    state.candidateOverlays.weak = state.overlayGroup?.addPlotOverlay();
    state.candidateOverlays.mixed = state.overlayGroup?.addPlotOverlay();
    state.candidateOverlays.good = state.overlayGroup?.addPlotOverlay();
    state.candidateOverlays.strong = state.overlayGroup?.addPlotOverlay();
    state.bestOverlay = state.overlayGroup?.addPlotOverlay();
    state.focusOverlay = state.overlayGroup?.addPlotOverlay();
    state.focusBorderOverlay = state.overlayGroup?.addBorderOverlay(FOCUS_BORDER_STYLE);
  }

  function clearOverlay() {
    safe(() => state.overlayGroup?.clearAll());
    safe(() => state.radiusOverlay?.clear());
    safe(() => state.radiusBorderOverlay?.clear());
    Object.values(state.candidateOverlays).forEach(overlay => safe(() => overlay?.clear()));
    safe(() => state.bestOverlay?.clear());
    clearFocusOverlay();
    clearMapIcons();
  }

  function clearFocusOverlay() {
    safe(() => state.focusOverlay?.clear());
    safe(() => state.focusBorderOverlay?.clear());
  }

  function updateBorderThickness(cameraState = null) {
    const zoomLevel = safe(() => cameraState?.zoomLevel ?? Camera?.zoomLevel, 1) || 1;
    safe(() => state.radiusBorderOverlay?.setThicknessScale(Math.max(0.55, zoomLevel * 1.12)));
    safe(() => state.focusBorderOverlay?.setThicknessScale(Math.max(0.75, zoomLevel * 1.55)));
  }

  function drawAnalysis(analysis) {
    if (!state.enabled) return;
    ensureOverlay();
    if (!state.overlayGroup) return;
    clearOverlay();
    updateBorderThickness();

    if (analysis.radiusPlotIndexes.length) {
      state.radiusOverlay?.addPlots(analysis.radiusPlotIndexes, { fillColor: RADIUS_FILL });
      state.radiusBorderOverlay?.setPlotGroups(analysis.radiusPlotIndexes, 0);
    }

    const toneGroups = { strong: [], good: [], mixed: [], weak: [] };
    const bestPlotIndexes = new Set();
    for (const plot of analysis.plotMap.values()) {
      if (!Number.isFinite(plot.plotIndex)) continue;
      toneGroups[plot.scoreInfo.tone]?.push(plot.plotIndex);
    }
    for (const wonder of analysis.wonders) {
      if (Number.isFinite(wonder.bestPlot?.plotIndex)) bestPlotIndexes.add(wonder.bestPlot.plotIndex);
    }
    for (const tone of Object.keys(toneGroups)) {
      if (toneGroups[tone].length) state.candidateOverlays[tone]?.addPlots(toneGroups[tone], { fillColor: TONE_FILLS[tone] });
    }
    if (bestPlotIndexes.size) state.bestOverlay?.addPlots([...bestPlotIndexes], { fillColor: BEST_FILL });
    drawBestWonderIcons(analysis);
  }

  function getBestWonderPlacements(analysis) {
    const placements = new Map();
    for (const wonder of analysis?.wonders || []) {
      const plot = wonder.bestPlot;
      if (!plot?.key || !plot.location) continue;
      if (!placements.has(plot.key)) {
        placements.set(plot.key, {
          key: plot.key,
          location: plot.location,
          plotIndex: plot.plotIndex,
          wonders: []
        });
      }
      placements.get(plot.key).wonders.push({
        type: wonder.type,
        name: wonder.name,
        icon: wonder.icon || wonder.type || "WONDER",
        score: plot.scoreInfo?.score ?? 0
      });
    }
    return [...placements.values()];
  }

  function findPlotScreenCenter(location) {
    if (!location || typeof Camera === "undefined" || !Camera.pickPlotFromPoint) return null;
    const targetKey = plotKey(location);
    if (!targetKey) return null;
    const width = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    const height = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
    const coarseStep = Math.max(18, Math.min(34, Math.round(Math.min(width, height) / 34)));
    let bounds = null;

    function includePoint(x, y) {
      if (!bounds) bounds = { minX: x, maxX: x, minY: y, maxY: y, count: 0 };
      bounds.minX = Math.min(bounds.minX, x);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y);
      bounds.maxY = Math.max(bounds.maxY, y);
      bounds.count += 1;
    }

    function sampleArea(minX, maxX, minY, maxY, step) {
      for (let y = minY; y <= maxY; y += step) {
        for (let x = minX; x <= maxX; x += step) {
          const coords = normalizePlotCoords(safe(() => Camera.pickPlotFromPoint(x, y), null));
          if (plotKey(coords) === targetKey) includePoint(x, y);
        }
      }
    }

    sampleArea(0, width, 0, height, coarseStep);
    if (!bounds) return null;

    const roughBounds = bounds;
    const pad = coarseStep * 2;
    bounds = null;
    sampleArea(
      Math.max(0, roughBounds.minX - pad),
      Math.min(width, roughBounds.maxX + pad),
      Math.max(0, roughBounds.minY - pad),
      Math.min(height, roughBounds.maxY + pad),
      Math.max(6, Math.round(coarseStep / 3))
    );
    if (!bounds) bounds = roughBounds;
    return {
      x: Math.round((bounds.minX + bounds.maxX) / 2),
      y: Math.round((bounds.minY + bounds.maxY) / 2),
      count: bounds.count
    };
  }

  function drawBestWonderIcons(analysis) {
    const layer = ensureMapIconLayer();
    clearMapIcons();
    const placements = getBestWonderPlacements(analysis);
    for (const placement of placements) {
      const center = findPlotScreenCenter(placement.location);
      if (!center) continue;
      const primaryWonder = placement.wonders
        .slice()
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))[0];
      const marker = document.createElement("div");
      marker.className = "bwwp-map-icon";
      marker.style.left = `${center.x}px`;
      marker.style.top = `${center.y}px`;
      marker.setAttribute("aria-label", `Best wonder tile: ${placement.wonders.map(wonder => wonder.name).join(", ")}`);
      marker.setAttribute("data-tooltip-content", `${placement.wonders.map(wonder => wonder.name).join(", ")} best tile`);
      const icon = document.createElement("fxs-icon");
      icon.setAttribute("data-icon-id", primaryWonder.icon || "WONDER");
      icon.setAttribute("data-icon-context", "DEFAULT");
      marker.appendChild(icon);
      if (placement.wonders.length > 1) {
        const count = document.createElement("div");
        count.className = "bwwp-map-icon-count font-title";
        count.textContent = String(placement.wonders.length);
        marker.appendChild(count);
      }
      layer.appendChild(marker);
    }
  }

  function drawFocus(plot) {
    ensureOverlay();
    clearFocusOverlay();
    if (!plot || !Number.isFinite(plot.plotIndex)) return;
    state.focusOverlay?.addPlots([plot.plotIndex], { fillColor: FOCUS_FILL });
    state.focusBorderOverlay?.setPlotGroups([plot.plotIndex], 0);
  }

  function setEnabled(enabled) {
    state.enabled = enabled;
    localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
    if (state.root) state.root.dataset.enabled = String(enabled);
    if (state.toggle) state.toggle.dataset.enabled = String(enabled);
    if (!enabled) {
      cancelRefresh();
      cancelIconRefresh();
      clearOverlay();
      renderEmpty(STATUS_TEXT);
      return;
    }
    refreshNow(true);
  }

  function clearPlannerData() {
    if (!state.analysis && !state.enabled) return;
    state.analysis = null;
    state.pinnedPlotKey = "";
    state.selectedWonderType = "";
    clearOverlay();
    renderEmpty("Planner cleared. Select a city to analyze.");
  }

  function normalizeCityContext(cityID, source) {
    if (!cityID) return null;
    const city = safe(() => Cities?.get?.(cityID), null);
    if (!city) return null;
    const owner = city.owner ?? city.id?.owner ?? cityID.owner;
    if (owner !== getLocalPlayerID()) return { error: source === "selected" ? "Select one of your own cities." : "City is not yours." };
    if (city.isTown) return { error: "Select a full city, not a town." };
    const location = normalizePlotCoords(city.location);
    if (!location) return { error: "City has no map location." };
    return {
      city,
      cityID,
      cityName: compose(city.name) || "Selected City",
      location,
      source
    };
  }

  function getCityContextFromPlot(location) {
    const coords = normalizePlotCoords(location);
    if (!coords || typeof GameplayMap === "undefined") return null;
    const cityID = safe(() => GameplayMap.getOwningCityFromXY?.(coords.x, coords.y), null);
    return normalizeCityContext(cityID, "hovered");
  }

  function cityContextKey(context) {
    const id = context?.cityID || context?.city?.id;
    const owner = id?.owner ?? context?.city?.owner ?? "";
    const idValue = id?.id ?? id?.index ?? id?.cityID ?? id?.value ?? id;
    if (idValue != null && typeof idValue !== "object") return `${owner}:${idValue}`;
    return context?.location ? `${owner}:${context.location.x},${context.location.y}` : "";
  }

  function getSelectedCityContext() {
    if (typeof GameContext !== "undefined") {
      const noPlayer = typeof PlayerIds !== "undefined" ? PlayerIds.NO_PLAYER : -1;
      const observer = typeof PlayerIds !== "undefined" ? PlayerIds.OBSERVER_ID : -2;
      const autoplayActive = typeof Autoplay !== "undefined" && Autoplay.isActive;
      if (GameContext.localObserverID === noPlayer || GameContext.localObserverID === observer || autoplayActive) {
        return { error: "Observer or autoplay mode." };
      }
    }

    const hoveredContext = getCityContextFromPlot(state.lastCoords);
    const selectedCityID = safe(() => UI?.Player?.getHeadSelectedCity?.(), null);
    const selectedContext = normalizeCityContext(selectedCityID, "selected");

    if (hoveredContext?.city) return hoveredContext;
    if (selectedContext?.city) return selectedContext;

    if (hoveredContext?.error) return hoveredContext;
    return selectedContext?.error ? selectedContext : { error: "Select one of your cities." };
  }

  function normalizeQueryPlot(rawPlot) {
    const base = globalThis.BigWestsWonderPlannerCandidates.defaultPlotNormalizer(rawPlot);
    if (!base) return null;
    const location = normalizePlotCoords(base.location) || getPlotLocation(base.plotIndex);
    const plotIndex = Number.isFinite(Number(base.plotIndex)) ? Number(base.plotIndex) : getPlotIndex(location);
    if (!location && !Number.isFinite(plotIndex)) return null;
    return {
      ...base,
      plotIndex,
      location,
      key: location ? plotKey(location) : String(plotIndex)
    };
  }

  function getBuildableWonders(city) {
    const queryResults = safe(() => Game.CityOperations.canStartQuery(city.id, CityOperationTypes.BUILD, CityQueryType.Constructible), []);
    const lookup = index => safe(() => GameInfo.Constructibles.lookup(index), null);
    state.lastRejections = globalThis.BigWestsWonderPlannerCandidates.collectRejects(queryResults, {
      lookupConstructible: lookup,
      compose
    });
    return globalThis.BigWestsWonderPlannerCandidates.normalizeWonderCandidates(queryResults, {
      lookupConstructible: lookup,
      normalizePlot: normalizeQueryPlot,
      compose,
      getIcon: constructible => safe(() => Icon?.getConstructibleIconFromDefinition?.(constructible), null) || constructible?.ConstructibleType || "WONDER",
      getTurnsLeft: type => safe(() => city.BuildQueue?.getTurnsLeft?.(type), null)
    });
  }

  function getRevealedState(location) {
    if (!location || typeof GameplayMap === "undefined") return null;
    return safe(() => GameplayMap.getRevealedState(getLocalPlayerID(), location.x, location.y), null);
  }

  function isHiddenLocation(location) {
    const revealed = getRevealedState(location);
    return typeof RevealedStates !== "undefined" && revealed === RevealedStates.HIDDEN;
  }

  function isNoResource(resourceType) {
    if (typeof ResourceTypes !== "undefined" && resourceType === ResourceTypes.NO_RESOURCE) return true;
    return resourceType === -1 || resourceType == null;
  }

  function getResource(location) {
    const resourceType = safe(() => GameplayMap.getResourceType(location.x, location.y), null);
    if (isNoResource(resourceType)) return null;
    const def = lookupByIndex("Resources", resourceType);
    if (!def) return null;
    return {
      type: def.ResourceType || String(resourceType),
      classType: def.ResourceClassType || "",
      name: compose(def.Name) || def.ResourceType || String(resourceType)
    };
  }

  function getYields(plotIndex) {
    const raw = safe(() => GameplayMap.getYields(plotIndex, getLocalPlayerID()), []);
    const totals = {};
    for (const [yieldType, amount] of raw || []) {
      if (!amount) continue;
      const def = lookupByIndex("Yields", yieldType);
      const icon = def?.YieldType || String(yieldType);
      totals[icon] = (totals[icon] || 0) + Number(amount || 0);
    }
    return totals;
  }

  function hasImprovement(location) {
    const improvementType = safe(() => GameplayMap.getImprovementType?.(location.x, location.y), null);
    if (typeof ImprovementTypes !== "undefined" && improvementType === ImprovementTypes.NO_IMPROVEMENT) return false;
    return improvementType != null && improvementType !== -1;
  }

  function hasDistrict(location) {
    const districtType = safe(() => GameplayMap.getDistrictType?.(location.x, location.y), null);
    if (typeof DistrictTypes !== "undefined" && districtType === DistrictTypes.NO_DISTRICT) return false;
    if (districtType != null && districtType !== -1) return true;
    return Boolean(safe(() => MapDistricts?.getDistrict?.(location.x, location.y), null));
  }

  function hasConstructible(location) {
    const constructibles = safe(() => MapConstructibles?.getConstructibles?.(location.x, location.y) || [], []);
    return constructibles.length > 0;
  }

  function getConstructibleDefinition(value) {
    if (value == null) return null;
    if (typeof value === "number") return safe(() => GameInfo?.Constructibles?.lookup?.(value), null);
    const index = Number(value.constructibleType ?? value.ConstructibleType ?? value.type ?? value.Type ?? value.index ?? value.Index);
    if (Number.isFinite(index)) return safe(() => GameInfo?.Constructibles?.lookup?.(index), null) || value;
    const type = String(value.ConstructibleType || value.constructibleType || value.Type || value.type || "");
    if (type && GameInfo?.Constructibles) {
      const byType = safe(() => GameInfo.Constructibles.lookup?.(type), null)
        || safe(() => GameInfo.Constructibles.find?.(entry => entry.ConstructibleType === type), null);
      if (byType) return byType;
    }
    return value.ConstructibleType || value.ConstructibleClass ? value : null;
  }

  function getConstructiblesAt(location) {
    if (!location) return [];
    const values = safe(() => MapConstructibles?.getConstructibles?.(location.x, location.y) || [], []);
    return Array.from(values || []).map(getConstructibleDefinition).filter(Boolean);
  }

  function getExistingWonders(radiusPlotIndexes) {
    const wonders = [];
    const seen = new Set();
    for (const plotIndex of radiusPlotIndexes || []) {
      const location = getPlotLocation(plotIndex);
      if (!location) continue;
      for (const constructible of getConstructiblesAt(location)) {
        if (constructible?.ConstructibleClass !== "WONDER") continue;
        const type = String(constructible.ConstructibleType || constructible.Type || "WONDER");
        const key = type + ":" + plotKey(location);
        if (seen.has(key)) continue;
        seen.add(key);
        wonders.push({
          type,
          name: compose(constructible.Name) || type,
          icon: safe(() => Icon?.getConstructibleIconFromDefinition?.(constructible), null) || type,
          location
        });
      }
    }
    return wonders.sort((a, b) => a.name.localeCompare(b.name));
  }

  function analyzeCandidatePlot(center, groupedPlot) {
    const location = normalizePlotCoords(groupedPlot.location) || getPlotLocation(groupedPlot.plotIndex);
    const plotIndex = Number.isFinite(Number(groupedPlot.plotIndex)) ? Number(groupedPlot.plotIndex) : getPlotIndex(location);
    const key = location ? plotKey(location) : groupedPlot.key;
    const hidden = location ? isHiddenLocation(location) : true;
    const yields = Number.isFinite(plotIndex) ? getYields(plotIndex) : {};
    const resource = location && !hidden ? getResource(location) : null;
    const occupied = location ? {
      constructible: hasConstructible(location),
      district: hasDistrict(location),
      improvement: hasImprovement(location)
    } : {};
    const ring = location ? getDistanceFromCenter(center, location) : 99;
    const scoringInput = {
      yields,
      resource,
      occupied,
      ring,
      hidden,
      wonderCount: groupedPlot.wonders.length
    };
    const scoreInfo = globalThis.BigWestsWonderPlannerScoring.scorePlot(scoringInput);
    return {
      ...groupedPlot,
      key,
      location,
      plotIndex,
      yields,
      resource,
      occupied,
      ring,
      hidden,
      scoreInfo
    };
  }

  function buildAnalysis(context) {
    const rawWonders = getBuildableWonders(context.city);
    const radiusPlotIndexes = getPlotIndexesInRadius(context.location);
    const existingWonders = getExistingWonders(radiusPlotIndexes);
    const existingWonderTypes = new Set(existingWonders.map(wonder => wonder.type));

    const groupedRawPlots = globalThis.BigWestsWonderPlannerCandidates.groupWonderPlots(rawWonders);
    const plotMap = new Map();
    for (const [key, groupedPlot] of groupedRawPlots.entries()) {
      plotMap.set(key, analyzeCandidatePlot(context.location, groupedPlot));
    }

    const plotScores = new Map([...plotMap.entries()].map(([key, plot]) => [key, plot.scoreInfo]));
    const rankableWonders = rawWonders.map(wonder => existingWonderTypes.has(wonder.type) ? { ...wonder, alreadyBuilt: true } : wonder);
    const rankedWonders = globalThis.BigWestsWonderPlannerScoring.rankWonderPlots(rankableWonders, plotScores);
    for (const wonder of rankedWonders) {
      wonder.scoredPlots = wonder.scoredPlots.map(plot => ({ ...plot, ...(plotMap.get(plot.key) || {}) }));
      wonder.bestPlot = wonder.bestPlot?.key
        ? (wonder.scoredPlots.find(plot => plot.key === wonder.bestPlot.key) || wonder.bestPlot)
        : null;
    }

    return {
      ...context,
      radiusPlotIndexes,
      wonders: rankedWonders,
      plotMap,
      existingWonders,
      rejections: state.lastRejections
    };
  }

  function createFact(value, label) {
    const fact = document.createElement("div");
    fact.className = "bwwp-chip bwwp-fact font-body";
    fact.setAttribute("aria-label", label + ": " + value);
    const valueElement = document.createElement("div");
    valueElement.className = "bwwp-fact-value font-title";
    valueElement.textContent = String(value);
    const labelElement = document.createElement("div");
    labelElement.className = "bwwp-fact-label font-body";
    labelElement.textContent = label;
    fact.appendChild(valueElement);
    fact.appendChild(labelElement);
    return fact;
  }

  function createWonderChip(wonder) {
    const chip = document.createElement("div");
    chip.className = "bwwp-chip font-body";
    chip.setAttribute("aria-label", wonder.name || wonder.type || "Wonder");
    const iconWrap = document.createElement("div");
    iconWrap.className = "bwwp-chip-icon-wrap";
    const icon = document.createElement("fxs-icon");
    icon.className = "bwwp-chip-icon";
    icon.setAttribute("data-icon-id", wonder.icon || wonder.type || "WONDER");
    icon.setAttribute("data-icon-context", "DEFAULT");
    iconWrap.appendChild(icon);
    const text = document.createElement("div");
    const value = document.createElement("div");
    value.className = "bwwp-chip-value font-title";
    value.textContent = wonder.name || wonder.type || "Wonder";
    const label = document.createElement("div");
    label.className = "bwwp-chip-label font-body";
    label.textContent = formatPlot(wonder);
    text.appendChild(value);
    text.appendChild(label);
    chip.appendChild(iconWrap);
    chip.appendChild(text);
    return chip;
  }

  function createSection(title) {
    const section = document.createElement("div");
    section.className = "bwwp-section";
    const heading = document.createElement("div");
    heading.className = "bwwp-heading font-title";
    heading.textContent = title;
    section.appendChild(heading);
    return section;
  }

  function createWeightControlsSection() {
    const section = createSection("Score Weights");
    const list = document.createElement("div");
    list.className = "bwwp-slider-list";

    for (const [yieldType, defaultWeight] of Object.entries(globalThis.BigWestsWonderPlannerScoring.DEFAULT_YIELD_WEIGHTS || {})) {
      const row = document.createElement("div");
      row.className = "bwwp-slider-row";
      const label = document.createElement("label");
      label.textContent = formatWeightLabel(yieldType);
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = String(globalThis.BigWestsWonderPlannerScoring.MAX_WEIGHT || 20);
      slider.value = String(state.scoringWeights[yieldType] ?? defaultWeight ?? 0);
      const output = document.createElement("span");
      output.textContent = String(slider.value);

      slider.addEventListener("input", () => {
        output.textContent = String(slider.value);
        state.pendingScoringWeights = { ...state.pendingScoringWeights, [yieldType]: Number(slider.value) };
        if (state.weightDebounceTimer != null) clearTimeout(state.weightDebounceTimer);
        state.weightDebounceTimer = setTimeout(() => {
          const pendingScoringWeights = state.pendingScoringWeights;
          state.weightDebounceTimer = null;
          state.pendingScoringWeights = {};
          setScoringWeights({ ...state.scoringWeights, ...pendingScoringWeights });
        }, 125);
      });

      row.appendChild(label);
      row.appendChild(slider);
      row.appendChild(output);
      list.appendChild(row);
    }

    const actions = document.createElement("div");
    actions.className = "bwwp-controls";
    actions.style.marginTop = "0.4rem";
    const reset = document.createElement("button");
    reset.className = "bwwp-action-btn font-body";
    reset.type = "button";
    reset.textContent = "Reset Weights";
    reset.addEventListener("click", resetScoringWeights);
    actions.appendChild(reset);

    section.appendChild(list);
    section.appendChild(actions);
    return section;
  }

  function createLegendSection() {
    const section = createSection("Legend");
    const items = document.createElement("div");
    items.className = "bwwp-legend-list";
    const legend = [
      { key: "strong", label: "Best (highly preferred)" , color: "rgb(118,220,118)" },
      { key: "good", label: "Good" , color: "rgb(248,223,120)" },
      { key: "mixed", label: "Mixed" , color: "rgb(242,173,98)" },
      { key: "weak", label: "Weak (high cost)" , color: "rgb(255,146,136)" }
    ];
    for (const entry of legend) {
      const item = document.createElement("div");
      item.className = "bwwp-legend-item font-body";
      const swatch = document.createElement("span");
      swatch.className = "bwwp-legend-swatch";
      swatch.style.background = entry.color;
      const label = document.createElement("span");
      label.textContent = entry.label;
      item.appendChild(swatch);
      item.appendChild(label);
      items.appendChild(item);
    }
    const confidence = document.createElement("div");
    confidence.className = "bwwp-muted font-body";
    confidence.textContent = "Confidence: Revealed city-radius tiles include exact map data; hidden tiles use revealed-state limits.";
    section.appendChild(items);
    section.appendChild(confidence);
    return section;
  }

  function createHelpSection() {
    const section = document.createElement("div");
    section.className = "bwwp-help font-body";
    const title = document.createElement("div");
    title.className = "bwwp-meta font-title";
    title.textContent = "Planner notes";
    const ul = document.createElement("ul");
    const points = [
      "Uses selected-city legal city-build queries from the game engine.",
      "Conflicts are resolved by reserving the highest-value plot so multiple wonders do not reuse the same tile.",
      "Existing wonders are detected only when constructible data is visible in the city radius.",
      "Reason lists and reject list are limited to currently known game state; unknown plots are marked as incomplete."
    ];
    for (const point of points) {
      const item = document.createElement("li");
      item.textContent = point;
      ul.appendChild(item);
    }
    section.appendChild(title);
    section.appendChild(ul);
    return section;
  }

  function renderEmpty(message) {
    if (state.titleMeta) state.titleMeta.textContent = "";
    if (state.status) state.status.textContent = message;
    setChildren(state.content);
    setChildren(state.details);
  }

  function formatTurns(turns) {
    const value = Number(turns);
    return Number.isFinite(value) && value >= 0 ? `${value} turns` : "turns unknown";
  }

  function formatPlot(plot) {
    return plot?.location ? `${plot.location.x},${plot.location.y}` : "plot";
  }

  function warningLinesForPlot(plot) {
    const warnings = [];
    if (!plot) return warnings;
    if (plot.resource) warnings.push("Uses visible resource: " + plot.resource.name);
    if (plot.occupied?.constructible) warnings.push("Plot already has a constructible");
    if (plot.occupied?.district) warnings.push("Plot already has a district");
    if (plot.occupied?.improvement) warnings.push("Removes an existing improvement");
    if (plot.hidden) warnings.push("Tile data is hidden or incomplete");
    if (Number(plot.ring) <= 1) warnings.push("High-value inner city tile");
    if ((plot.scoreInfo?.score ?? 0) < 65) warnings.push("Placement has meaningful opportunity cost");
    return warnings;
  }

  function createWarningList(warnings) {
    const list = document.createElement("div");
    list.className = "bwwp-warning-list";
    for (const warning of warnings) {
      const item = document.createElement("div");
      item.className = "bwwp-warning font-body";
      item.textContent = warning;
      list.appendChild(item);
    }
    if (!list.childElementCount) {
      const empty = document.createElement("div");
      empty.className = "bwwp-muted font-body";
      empty.textContent = "No major visible warnings.";
      list.appendChild(empty);
    }
    return list;
  }

  function getSelectedWonder(analysis = state.analysis) {
    if (!analysis?.wonders?.length) return null;
    return analysis.wonders.find(wonder => wonder.type === state.selectedWonderType) || analysis.wonders[0];
  }

  function createWonderRow(wonder, options = {}) {
    const plot = options.plot || wonder.bestPlot;
    const isPinned = plot?.key && state.pinnedPlotKey === plot.key;
    const tone = plot?.scoreInfo?.tone || "weak";
    const scoreValue = String(plot?.scoreInfo?.score ?? 0);
    const row = document.createElement("div");
    row.className = "bwwp-row";
    row.dataset.plotKey = plot?.key || "";
    row.dataset.wonderType = wonder.type || "";
    row.dataset.selected = String(Boolean(options.selected));
    row.dataset.pinned = String(Boolean(isPinned));
    row.addEventListener("mouseenter", () => focusPlotKey(row.dataset.plotKey));
    row.addEventListener("focus", () => focusPlotKey(row.dataset.plotKey));
    row.addEventListener("click", () => selectWonderAndPlot(row.dataset.wonderType, row.dataset.plotKey, true));
    row.tabIndex = 0;

    const score = document.createElement("div");
    score.className = "bwwp-score font-title";
    score.dataset.tone = tone;
    score.textContent = scoreValue;

    const main = document.createElement("div");
    const name = document.createElement("div");
    name.className = "bwwp-name font-title";
    name.textContent = compose(wonder.name) || wonder.type;
    const meta = document.createElement("div");
    meta.className = "bwwp-meta font-body";
    const plotCount = wonder.scoredPlots?.length ?? wonder.plots?.length ?? 0;
    const label = plot?.scoreInfo?.label || "No score";
    meta.textContent = `${formatTurns(wonder.turns)} | ${plotCount} plots | ${label}${wonder.alreadyBuilt ? " | already built" : ""}`;
    if (wonder.skipReason) {
      meta.textContent += ` | ${wonder.skipReason}`;
    }
    main.appendChild(name);
    main.appendChild(meta);

    const plotLabel = document.createElement("div");
    plotLabel.className = "bwwp-plot font-body";
    plotLabel.textContent = plot?.key ? formatPlot(plot) : "unassigned";

    row.appendChild(score);
    row.appendChild(main);
    row.appendChild(plotLabel);
    return row;
  }

  function createBestPlacementSection(analysis) {
    const bestWonder = getSelectedWonder(analysis) || analysis.wonders.find(wonder => wonder.bestPlot);
    const section = createSection("Best Placement");
    if (!bestWonder?.bestPlot) {
      const empty = document.createElement("div");
      empty.className = "bwwp-muted font-body";
      if (bestWonder?.alreadyBuilt) {
        empty.textContent = `${compose(bestWonder.name) || bestWonder.type} is already built in this city radius.`;
      } else {
        const reason = bestWonder?.skipReason || "No conflict-free legal plot is available right now.";
        empty.textContent = reason;
      }
      section.appendChild(empty);
      return section;
    }
    const plot = bestWonder.bestPlot;
    const tone = plot?.scoreInfo?.tone || "weak";
    const verdict = document.createElement("div");
    verdict.className = "bwwp-verdict";
    verdict.addEventListener("click", () => selectWonderAndPlot(bestWonder.type, plot.key, true));
    const score = document.createElement("div");
    score.className = "bwwp-verdict-score font-title";
    score.dataset.tone = tone;
    score.textContent = String(plot?.scoreInfo?.score ?? 0);
    const text = document.createElement("div");
    const title = document.createElement("div");
    title.className = "bwwp-verdict-title font-title";
    title.textContent = compose(bestWonder.name) || bestWonder.type;
    const summary = document.createElement("div");
    summary.className = "bwwp-verdict-summary font-body";
    const pinned = state.pinnedPlotKey === plot.key ? " Pinned." : " Click to pin.";
    summary.textContent = "Best at " + formatPlot(plot) + ". " + (plot?.scoreInfo?.label || "Review placement details") + ". " + formatTurns(bestWonder.turns) + "." + pinned;
    text.appendChild(title);
    text.appendChild(summary);
    verdict.appendChild(score);
    verdict.appendChild(text);
    section.appendChild(verdict);
    const warnings = warningLinesForPlot(plot);
    const warningSection = createSection("Warnings");
    warningSection.appendChild(createWarningList(warnings));
    section.appendChild(warningSection);
    return section;
  }

  function createNoBuildableSection(analysis) {
    const section = createSection("No Buildable Wonders");
    const empty = document.createElement("div");
    empty.className = "bwwp-empty-state font-body";
    const rejectedCount = analysis?.rejections?.length || 0;
    if (rejectedCount) {
      empty.textContent = `${analysis.cityName} has no currently buildable wonders. ${rejectedCount} wonder${rejectedCount === 1 ? " is" : "s are"} rejected by the game query; see Not Buildable below.`;
    } else {
      empty.textContent = `${analysis.cityName} has no currently buildable wonders or legal wonder plots.`;
    }
    section.appendChild(empty);
    return section;
  }

  function createCombinedPlanSection(analysis) {
    const section = createSection("Combined Plan");
    if (!analysis.wonders.length) {
      const empty = document.createElement("div");
      empty.className = "bwwp-muted font-body";
      empty.textContent = "No currently buildable wonders to assign.";
      section.appendChild(empty);
      return section;
    }
    const list = document.createElement("div");
    list.className = "bwwp-list";
    for (const wonder of analysis.wonders) list.appendChild(createWonderRow(wonder, { selected: wonder.type === (getSelectedWonder(analysis)?.type || "") }));
    section.appendChild(list);
    return section;
  }

  function createRejectionSection(analysis) {
    const section = createSection("Not Buildable");
    const rejects = analysis?.rejections || [];
    if (!rejects.length) {
      const none = document.createElement("div");
      none.className = "bwwp-muted font-body";
      none.textContent = "No wonders currently rejected by query state.";
      section.appendChild(none);
      return section;
    }
    const list = document.createElement("div");
    list.className = "bwwp-lines";
    for (const reject of rejects) {
      const line = document.createElement("div");
      line.className = "bwwp-line font-body";
      line.textContent = `${compose(reject.name)} · ${reject.reason}`;
      list.appendChild(line);
    }
    section.appendChild(list);
    return section;
  }

  function createPlotAlternativesSection(analysis) {
    const wonder = getSelectedWonder(analysis);
    const section = createSection(wonder ? "Plots For " + (compose(wonder.name) || wonder.type) : "Plots");
    if (wonder?.alreadyBuilt) {
      const locked = document.createElement("div");
      locked.className = "bwwp-muted font-body";
      locked.textContent = "Wonder already detected in this city radius.";
      section.appendChild(locked);
      return section;
    }
    if (!wonder?.scoredPlots?.length) {
      const empty = document.createElement("div");
      empty.className = "bwwp-muted font-body";
      empty.textContent = "Select a buildable wonder to compare its legal plots.";
      section.appendChild(empty);
      return section;
    }
    const list = document.createElement("div");
    list.className = "bwwp-list";
    for (const plot of wonder.scoredPlots) list.appendChild(createWonderRow(wonder, { plot, selected: plot.key === wonder.bestPlot?.key }));
    section.appendChild(list);
    return section;
  }

  function createExistingWondersSection(analysis) {
    const section = createSection("Existing Wonders");
    const wonders = analysis.existingWonders || [];
    if (!wonders.length) {
      const empty = document.createElement("div");
      empty.className = "bwwp-muted font-body";
      empty.textContent = "No completed wonders detected in this city radius. Detection depends on visible map constructible data.";
      section.appendChild(empty);
      return section;
    }
    const list = document.createElement("div");
    list.className = "bwwp-chip-list";
    for (const wonder of wonders) list.appendChild(createWonderChip(wonder));
    section.appendChild(list);
    const note = document.createElement("div");
    note.className = "bwwp-muted font-body";
    note.textContent = "Detected from visible constructibles in the selected city radius.";
    section.appendChild(note);
    return section;
  }

  function createTabs() {
    const tabs = document.createElement("div");
    tabs.className = "bwwp-tabs";
    for (const [key, label] of [["plan", "Plan"], ["plots", "Plots"], ["built", "Built"]]) {
      const tab = document.createElement("button");
      tab.className = "bwwp-tab font-body";
      tab.type = "button";
      tab.dataset.active = String(state.activeTab === key);
      tab.textContent = label;
      tab.addEventListener("click", () => { state.activeTab = key; renderAnalysis(state.analysis); });
      tabs.appendChild(tab);
    }
    return tabs;
  }

  function createDiagnosticSection(analysis) {
    const diagnostic = document.createElement("div");
    diagnostic.className = "bwwp-diagnostic font-body";
    const selected = getSelectedWonder(analysis);
    diagnostic.textContent = "Source " + analysis.source + " | City " + analysis.cityName + " | Buildable wonders " + analysis.wonders.length + " | Rejected wonders " + (analysis.rejections?.length || 0) + " | Legal plots " + analysis.plotMap.size + " | Selected " + (selected?.type || "none") + " | Pinned " + (state.pinnedPlotKey || "none");
    return diagnostic;
  }

  function renderAnalysis(analysis) {
    if (!analysis) return;
    if (!analysis.wonders.find(wonder => wonder.type === state.selectedWonderType)) state.selectedWonderType = analysis.wonders[0]?.type || "";
    if (state.pinnedPlotKey && !analysis.plotMap.has(state.pinnedPlotKey)) state.pinnedPlotKey = "";
    if (state.titleMeta) state.titleMeta.textContent = `${analysis.cityName}${analysis.source === "hovered" ? " (hovered)" : ""}`;
    if (state.status) state.status.textContent = `${analysis.wonders.length} buildable | ${analysis.rejections?.length || 0} rejected | ${analysis.plotMap.size} legal plots | ${analysis.existingWonders?.length || 0} built`;

    const facts = document.createElement("div");
    facts.className = "bwwp-facts";
    facts.appendChild(createFact(analysis.radiusPlotIndexes.length, "radius tiles"));
    facts.appendChild(createFact(analysis.wonders.length, "buildable wonders"));
    facts.appendChild(createFact(analysis.plotMap.size, "legal plots"));
    facts.appendChild(createFact(analysis.existingWonders?.length || 0, "built wonders"));

    const hasLegalPlots = analysis.plotMap.size > 0;
    const hasBuildableWonders = analysis.wonders.length > 0;
    const children = [createTabs(), facts];
    if (state.activeTab === "plots") {
      children.push(hasLegalPlots ? createPlotAlternativesSection(analysis) : createNoBuildableSection(analysis));
    } else if (state.activeTab === "built") {
      children.push(createExistingWondersSection(analysis));
    } else if (!hasBuildableWonders || !hasLegalPlots) {
      children.push(createNoBuildableSection(analysis), createRejectionSection(analysis), createExistingWondersSection(analysis));
    } else {
      children.push(createBestPlacementSection(analysis), createCombinedPlanSection(analysis), createRejectionSection(analysis));
    }
    if (hasLegalPlots) children.push(createWeightControlsSection(), createLegendSection());
    children.push(createDiagnosticSection(analysis));
    children.push(createHelpSection());
    setChildren(state.content, children);

    const selected = getSelectedWonder(analysis);
    const focused = state.pinnedPlotKey ? analysis.plotMap.get(state.pinnedPlotKey) : selected?.bestPlot ? analysis.plotMap.get(selected.bestPlot.key) : null;
    renderPlotDetails(focused || null);
  }

  function renderYieldChips(yields) {
    const list = document.createElement("div");
    list.className = "bwwp-yields";
    for (const yieldDef of YIELD_ORDER) {
      const amount = Number(yields?.[yieldDef.icon] || 0);
      if (!amount) continue;
      const chip = document.createElement("div");
      chip.className = "bwwp-yield";
      const icon = document.createElement("fxs-icon");
      icon.setAttribute("data-icon-id", yieldDef.icon);
      icon.setAttribute("data-icon-context", "DEFAULT");
      const value = document.createElement("span");
      value.textContent = String(amount);
      chip.appendChild(icon);
      chip.appendChild(value);
      list.appendChild(chip);
    }
    if (!list.childElementCount) {
      const empty = document.createElement("div");
      empty.className = "bwwp-muted font-body";
      empty.textContent = "No current yields.";
      list.appendChild(empty);
    }
    return list;
  }

  function createLine(text) {
    const line = document.createElement("div");
    line.className = "bwwp-line font-body";
    line.textContent = text;
    return line;
  }

  function renderPlotDetails(plot) {
    if (!state.details) return;
    state.focusedPlotKey = plot?.key || "";
    updateFocusedRows();
    drawFocus(plot);

    const section = createSection("Plot Detail");
    if (!plot) {
      const empty = document.createElement("div");
      empty.className = "bwwp-muted font-body";
      empty.textContent = "Hover a highlighted plot.";
      section.appendChild(empty);
      setChildren(state.details, [section]);
      return;
    }

    const lines = document.createElement("div");
    lines.className = "bwwp-lines";
    lines.appendChild(createLine(`Plot ${formatPlot(plot)} | score ${plot.scoreInfo.score} | cost ${plot.scoreInfo.opportunityCost}`));
    if (state.pinnedPlotKey === plot.key) lines.appendChild(createLine("Pinned placement preview"));
    if (plot.resource) lines.appendChild(createLine(`Resource: ${plot.resource.name}`));
    const occupiedParts = [];
    if (plot.occupied?.constructible) occupiedParts.push("constructible");
    if (plot.occupied?.district) occupiedParts.push("district");
    if (plot.occupied?.improvement) occupiedParts.push("improvement");
    if (occupiedParts.length) lines.appendChild(createLine(`Occupied: ${occupiedParts.join(", ")}`));
    lines.appendChild(createLine(`Fits: ${plot.wonders.map(wonder => wonder.name).join(", ")}`));
    for (const reason of plot.scoreInfo.reasons.slice(0, 4)) lines.appendChild(createLine(reason));
    section.appendChild(lines);

    const yieldSection = createSection("Current Yields");
    yieldSection.appendChild(renderYieldChips(plot.yields));
    setChildren(state.details, [section, yieldSection]);
  }

  function updateFocusedRows() {
    if (!state.content) return;
    const rows = state.content.querySelectorAll(".bwwp-row");
    rows.forEach(row => {
      row.dataset.focused = String(Boolean(state.focusedPlotKey && row.dataset.plotKey === state.focusedPlotKey));
    });
  }

  function focusPlotKey(key) {
    if (!key || !state.analysis?.plotMap?.has(key)) return;
    if (state.pinnedPlotKey && state.pinnedPlotKey !== key) return;
    renderPlotDetails(state.analysis.plotMap.get(key));
  }

  function selectWonderAndPlot(wonderType, plotKey, pin = false) {
    if (wonderType) state.selectedWonderType = wonderType;
    if (pin && plotKey) state.pinnedPlotKey = state.pinnedPlotKey === plotKey ? "" : plotKey;
    if (plotKey && state.analysis?.plotMap?.has(plotKey)) renderPlotDetails(state.analysis.plotMap.get(plotKey));
    if (state.analysis) renderAnalysis(state.analysis);
  }

  function cancelRefresh() {
    if (state.refreshTimer == null) return;
    clearTimeout(state.refreshTimer);
    state.refreshTimer = null;
  }

  function cancelIconRefresh() {
    if (state.iconRefreshTimer == null) return;
    clearTimeout(state.iconRefreshTimer);
    state.iconRefreshTimer = null;
  }

  function scheduleRefresh() {
    if (!state.enabled || state.refreshTimer != null) return;
    state.refreshTimer = setTimeout(() => {
      state.refreshTimer = null;
      refreshNow(true);
    }, 100);
  }

  function scheduleIconRefresh() {
    if (!state.enabled || !state.analysis || state.iconRefreshTimer != null) return;
    state.iconRefreshTimer = setTimeout(() => {
      state.iconRefreshTimer = null;
      if (state.enabled && state.analysis) drawBestWonderIcons(state.analysis);
    }, 120);
  }

  function shouldRefreshForCoords(coords) {
    if (!state.enabled) return false;
    if (!state.analysis) return true;
    const selectedContext = getSelectedCityContext();
    if (!selectedContext?.city) return false;
    return cityContextKey(selectedContext) !== cityContextKey(state.analysis);
  }

  function onCameraChanged(cameraState) {
    updateBorderThickness(cameraState);
    scheduleIconRefresh();
  }

  function refreshNow(force = false) {
    if (!state.enabled && !force) return;
    const context = getSelectedCityContext();
    if (context.error) {
      state.analysis = null;
      clearOverlay();
      renderEmpty(context.error);
      return;
    }

    const analysis = buildAnalysis(context);
    state.analysis = analysis;
    drawAnalysis(analysis);
    renderAnalysis(analysis);
  }

  function isPlannerUiTarget(target) {
    return Boolean(target?.closest?.("#bwwp-root"));
  }

  function onMouseMove(event) {
    if (typeof Camera === "undefined" || !Camera.pickPlotFromPoint) return;
    if (isPlannerUiTarget(event.target)) return;
    const coords = normalizePlotCoords(safe(() => Camera.pickPlotFromPoint(event.clientX, event.clientY), null));
    if (coords) state.lastCoords = coords;
    if (!coords) return;
    if (shouldRefreshForCoords(coords)) {
      scheduleRefresh();
      return;
    }
    if (!state.enabled || !state.analysis) return;
    const key = plotKey(coords);
    if (key && state.analysis.plotMap.has(key)) focusPlotKey(key);
  }

  function onPlotCursorCoordsUpdated(event) {
    const coords = normalizePlotCoords(event?.detail?.plotCoords || event?.detail?.plotCoord || event?.detail?.location || null);
    if (!coords) return;
    state.lastCoords = coords;
    if (shouldRefreshForCoords(coords)) scheduleRefresh();
  }

  function onCursorUpdated(event) {
    const coords = normalizePlotCoords(event?.detail?.plot || event?.detail?.plotCoords || event?.detail?.location || null);
    if (!coords) return;
    state.lastCoords = coords;
    if (shouldRefreshForCoords(coords)) scheduleRefresh();
  }

  function togglePlannerFromInput(event = null) {
    const now = Date.now();
    if (now - state.lastInputToggleAt < 250) return;
    state.lastInputToggleAt = now;
    setEnabled(!state.enabled);
    safe(() => event?.preventDefault?.());
    safe(() => event?.stopPropagation?.());
  }

  function isInputFinish(status) {
    if (typeof InputActionStatuses !== "undefined") {
      return status === InputActionStatuses.FINISH || status === InputActionStatuses.PRESS || status === InputActionStatuses.START;
    }
    return status === "FINISH" || status === "RELEASED" || status === "PRESS" || status === "START" || status === 1 || status === 0;
  }

  function getInputActionName(detail) {
    if (typeof detail === "string") return detail;
    return String(detail?.name || detail?.actionName || detail?.action || detail?.inputActionName || "");
  }

  function onKeyDown(event) {
    if (globalThis.BigWestsWonderPlannerHotkeys.isToggleKeyboardEvent(event)) togglePlannerFromInput(event);
  }

  function onKeyPress(event) {
    if (globalThis.BigWestsWonderPlannerHotkeys.isToggleKeyboardEvent(event)) togglePlannerFromInput(event);
  }

  function onKeyUp(event) {
    if (globalThis.BigWestsWonderPlannerHotkeys.isToggleKeyboardEvent(event)) togglePlannerFromInput(event);
  }

  function onEngineInput(event) {
    const detail = event?.detail;
    if (getInputActionName(detail) === INPUT_TOGGLE && isInputFinish(detail?.status)) togglePlannerFromInput(event);
  }

  function onHotkeyEvent(event) {
    togglePlannerFromInput(event);
  }

  function getKeyboardTargets() {
    return [window, document, document.documentElement, document.body].filter(Boolean);
  }

  function addKeyboardListeners() {
    for (const target of getKeyboardTargets()) {
      target.addEventListener("keydown", onKeyDown, true);
      target.addEventListener("keypress", onKeyPress, true);
      target.addEventListener("keyup", onKeyUp, true);
    }
  }

  function removeKeyboardListeners() {
    for (const target of getKeyboardTargets()) {
      target.removeEventListener("keydown", onKeyDown, true);
      target.removeEventListener("keypress", onKeyPress, true);
      target.removeEventListener("keyup", onKeyUp, true);
    }
  }

  function initialize() {
    if (state.initialized) return;
    state.initialized = true;
    loadScoringWeights();
    createUI();
    window.addEventListener("plot-cursor-coords-updated", onPlotCursorCoordsUpdated);
    window.addEventListener("cursor-updated", onCursorUpdated);
    window.addEventListener("mousemove", onMouseMove, true);
    addKeyboardListeners();
    window.addEventListener("engine-input", onEngineInput);
    document.addEventListener("engine-input", onEngineInput);
    window.addEventListener(HOTKEY_EVENT, onHotkeyEvent);
    safe(() => engine.on("CitySelectionChanged", scheduleRefresh));
    safe(() => engine.on("CityProductionChanged", scheduleRefresh));
    safe(() => engine.on("CityProductionQueueChanged", scheduleRefresh));
    safe(() => engine.on("CityTileOwnershipChanged", scheduleRefresh));
    safe(() => engine.on("ConstructibleAddedToMap", scheduleRefresh));
    safe(() => engine.on("ConstructibleVisibilityChanged", scheduleRefresh));
    safe(() => engine.on("WonderCompleted", scheduleRefresh));
    safe(() => engine.on("CameraChanged", onCameraChanged));
    safe(() => engine.on("BeforeUnload", shutdown));
    window.addEventListener("resize", scheduleIconRefresh);
    if (state.enabled) refreshNow(true);
    log("loaded");
  }

  function shutdown() {
    cancelDockAttach();
    cancelRefresh();
    cancelIconRefresh();
    clearOverlay();
    window.removeEventListener("plot-cursor-coords-updated", onPlotCursorCoordsUpdated);
    window.removeEventListener("cursor-updated", onCursorUpdated);
    window.removeEventListener("mousemove", onMouseMove, true);
    removeKeyboardListeners();
    window.removeEventListener("engine-input", onEngineInput);
    document.removeEventListener("engine-input", onEngineInput);
    window.removeEventListener(HOTKEY_EVENT, onHotkeyEvent);
    safe(() => engine.off("CitySelectionChanged", scheduleRefresh));
    safe(() => engine.off("CityProductionChanged", scheduleRefresh));
    safe(() => engine.off("CityProductionQueueChanged", scheduleRefresh));
    safe(() => engine.off("CityTileOwnershipChanged", scheduleRefresh));
    safe(() => engine.off("ConstructibleAddedToMap", scheduleRefresh));
    safe(() => engine.off("ConstructibleVisibilityChanged", scheduleRefresh));
    safe(() => engine.off("WonderCompleted", scheduleRefresh));
    safe(() => engine.off("CameraChanged", onCameraChanged));
    safe(() => engine.off("BeforeUnload", shutdown));
    window.removeEventListener("resize", scheduleIconRefresh);
    safe(() => state.overlayGroup?.destroy?.());
  }

  if (typeof engine !== "undefined" && engine.whenReady) {
    engine.whenReady.then(initialize);
  } else if (typeof Loading !== "undefined" && Loading.runWhenLoaded) {
    Loading.runWhenLoaded(initialize);
  } else {
    window.addEventListener("DOMContentLoaded", initialize, { once: true });
  }
})();
