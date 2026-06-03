/**
 * BigWest's Settler Lens
 *
 * UI-only Civ VII settlement-site lens. It scores hovered plots using visible
 * radius yields, resources, water evidence, hidden tiles, and overlap with
 * existing settlements.
 */
(function () {
  "use strict";

  const MOD_ID = "bigwests-settler-lens";
  const STORAGE_KEY = `${MOD_ID}:enabled`;
  const DOCK_SLOT_ID = "panel-sub-system-dock-mod-slot";
  const STATUS_TEXT = "Hover a possible settlement site. Ctrl+S toggles.";
  const INPUT_TOGGLE = "bigwests-settler-lens-toggle";
  const HOTKEY_EVENT = `hotkey-${INPUT_TOGGLE}`;
  const RADIUS = 3;
  const HOVER_FILL = { x: 0.12, y: 0.78, z: 0.98, w: 0.28 };
  const CENTER_BLOCKED_FILL = { x: 0.78, y: 0.05, z: 0.02, w: 0.74 };
  const CENTER_NO_FRESH_WATER_FILL = { x: 0.88, y: 0.9, z: 0.92, w: 0.68 };
  const CENTER_FRESH_WATER_FILL = { x: 0.08, y: 0.58, z: 0.12, w: 0.72 };
  const SETTLEMENT_FILL = { x: 0.75, y: 0.24, z: 0.88, w: 0.13 };
  const HOVER_BORDER_STYLE = {
    style: "CultureBorder_Closed",
    primaryColor: { x: 0.18, y: 0.95, z: 1, w: 0.96 },
    secondaryColor: { x: 1, y: 0.82, z: 0.18, w: 0.8 }
  };
  const SETTLEMENT_BORDER_STYLE = {
    style: "CultureBorder_Closed",
    primaryColor: { x: 0.72, y: 0.38, z: 1, w: 0.86 },
    secondaryColor: { x: 0.32, y: 0.08, z: 0.62, w: 0.72 }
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

  const state = {
    enabled: localStorage.getItem(STORAGE_KEY) === "1",
    initialized: false,
    root: null,
    toggle: null,
    titleMeta: null,
    unitStatus: null,
    status: null,
    content: null,
    verdictTooltip: null,
    tooltipHideTimer: null,
    lastCoords: null,
    pinnedCoords: null,
    lastPlotKey: "",
    overlayGroup: null,
    hoverOverlay: null,
    centerOverlay: null,
    hoverBorderOverlay: null,
    settlementOverlay: null,
    settlementBorderOverlay: null,
    settlementPlotSet: new Set(),
    settlementOverlaysDirty: true,
    mapOverlayRefreshTimer: null,
    dockRetryTimer: null,
    dockRetryCount: 0,
    dockObserver: null,
    dockWatchTimer: null,
    lastInputToggleAt: 0,
    selectedUnitCanFoundCity: false,
    selectedUnitCoords: null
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

  function normalizePlotCoords(value) {
    if (!value) return null;
    const x = Number(value.x ?? value.i);
    const y = Number(value.y ?? value.j);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  function plotKey(location) {
    return `${location.x},${location.y}`;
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

  function getDistanceFromCenter(center, location) {
    if (!center || !location || typeof GameplayMap === "undefined") return 99;
    const direct = safe(() => GameplayMap.getPlotDistance?.(center.x, center.y, location.x, location.y), null);
    if (Number.isFinite(direct)) return direct;
    const dx = location.x - center.x;
    const dy = location.y - center.y;
    return Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx + dy));
  }

  function getRevealedState(location) {
    if (!location || typeof GameplayMap === "undefined") return null;
    return safe(() => GameplayMap.getRevealedState(getLocalPlayerID(), location.x, location.y), null);
  }

  function isHiddenLocation(location) {
    if (!location || typeof GameplayMap === "undefined") return true;
    const revealed = getRevealedState(location);
    return typeof RevealedStates !== "undefined" && revealed === RevealedStates.HIDDEN;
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
      #bwsl-root {
        position: absolute;
        right: 1.5rem;
        top: 8.25rem;
        width: 27rem;
        max-height: calc(100vh - 11rem);
        z-index: 9998;
        color: #f7f0df;
        font-size: 1rem;
        pointer-events: none;
      }
      #bwsl-root[data-docked="true"] {
        position: relative;
        right: auto;
        top: auto;
        width: 3.55rem;
        max-height: none;
        z-index: 20;
        pointer-events: auto;
      }
      #bwsl-toggle { pointer-events: auto; }
      #bwsl-toggle .ssb__button-icon.bwsl {
        display: flex;
        align-items: center;
        justify-content: center;
        background-image: none;
        color: #f5d879;
      }
      #bwsl-toggle[data-enabled="true"] .ssb__button-icon.bwsl {
        color: #a8ffff;
      }
      .bwsl-dock-emblem {
        position: relative;
        width: 2.15rem;
        height: 2.15rem;
        filter: drop-shadow(0 0.08rem 0.12rem rgba(0, 0, 0, 0.95));
      }
      .bwsl-dock-emblem::before {
        content: "";
        position: absolute;
        inset: 0.16rem;
        border: 0.105rem solid rgba(245, 216, 121, 0.9);
        border-radius: 50%;
        background: radial-gradient(circle, rgba(48, 72, 78, 0.2) 0 42%, rgba(14, 25, 29, 0.62) 43% 100%);
        box-shadow: inset 0 0 0.22rem rgba(255, 240, 174, 0.38), 0 0 0.16rem rgba(0, 0, 0, 0.75);
      }
      .bwsl-dock-emblem::after {
        content: "";
        position: absolute;
        left: 50%;
        top: 50%;
        width: 1.66rem;
        height: 0.105rem;
        background: linear-gradient(90deg, transparent, rgba(168, 255, 255, 0.86), transparent);
        transform: translate(-50%, -50%);
      }
      .bwsl-dock-ring {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 0.105rem;
        height: 1.66rem;
        background: linear-gradient(180deg, transparent, rgba(168, 255, 255, 0.86), transparent);
        transform: translate(-50%, -50%);
      }
      .bwsl-dock-hex {
        position: absolute;
        width: 0.45rem;
        height: 0.39rem;
        border: 0.06rem solid rgba(245, 216, 121, 0.88);
        background: rgba(63, 82, 76, 0.92);
        clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
        box-shadow: inset 0 0 0.08rem rgba(255, 241, 176, 0.25);
      }
      .bwsl-dock-hex--a { left: 0.3rem; top: 0.86rem; }
      .bwsl-dock-hex--b { left: 0.85rem; top: 0.34rem; }
      .bwsl-dock-hex--c { right: 0.3rem; top: 0.86rem; }
      .bwsl-dock-settlement {
        position: absolute;
        left: 50%;
        top: 52%;
        width: 0.68rem;
        height: 0.56rem;
        transform: translate(-50%, -50%);
      }
      .bwsl-dock-settlement::before {
        content: "";
        position: absolute;
        left: 0.08rem;
        top: 0;
        width: 0.52rem;
        height: 0.38rem;
        background: linear-gradient(180deg, #f8e49a, #c89734);
        clip-path: polygon(50% 0, 100% 42%, 84% 42%, 84% 100%, 16% 100%, 16% 42%, 0 42%);
        box-shadow: 0 0 0.08rem rgba(0, 0, 0, 0.8);
      }
      .bwsl-dock-settlement::after {
        content: "";
        position: absolute;
        left: 0.3rem;
        top: 0.26rem;
        width: 0.09rem;
        height: 0.2rem;
        background: rgba(43, 35, 23, 0.8);
      }
      #bwsl-toggle[data-enabled="true"] .bwsl-dock-emblem::before {
        border-color: rgba(168, 255, 255, 0.95);
        box-shadow: inset 0 0 0.25rem rgba(168, 255, 255, 0.44), 0 0 0.5rem rgba(105, 224, 225, 0.66);
      }
      #bwsl-toggle[data-enabled="true"] .bwsl-dock-settlement::before {
        background: linear-gradient(180deg, #f7e7a9, #79dce0);
      }
      #bwsl-panel {
        display: none;
        margin-top: 3.5rem;
        padding: 0.85rem 1rem 1rem;
        border: 0.0625rem solid rgba(228, 198, 128, 0.56);
        border-radius: 0.375rem;
        background: rgba(13, 17, 19, 0.92);
        box-shadow: 0 0.5rem 1.5rem rgba(0, 0, 0, 0.4);
        pointer-events: auto;
      }
      #bwsl-root[data-docked="true"] #bwsl-panel {
        position: absolute;
        top: 3.75rem;
        right: 0;
        width: 27rem;
        max-height: calc(100vh - 8rem);
        overflow-y: auto;
        margin-top: 0;
      }
      #bwsl-root[data-enabled="true"] #bwsl-panel { display: block; }
      .bwsl-title-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.75rem;
        margin-bottom: 0.45rem;
      }
      .bwsl-title {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        color: #f5d879;
        font-size: 1rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwsl-hotkey-reminder {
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
      .bwsl-title-meta {
        color: #b9d7d9;
        font-size: 0.8rem;
        white-space: nowrap;
      }
      .bwsl-status {
        margin-bottom: 0.7rem;
        color: #c2d6d7;
        font-size: 0.875rem;
        line-height: 1.25;
      }
      .bwsl-unit-status {
        display: inline-flex;
        align-items: center;
        min-height: 1.35rem;
        margin-bottom: 0.45rem;
        padding: 0 0.45rem;
        border: 0.0625rem solid rgba(255, 255, 255, 0.13);
        border-radius: 0.25rem;
        color: #c9d6d4;
        background: rgba(255, 255, 255, 0.06);
        font-size: 0.78rem;
        line-height: 1;
      }
      .bwsl-unit-status[data-settler-selected="true"] {
        border-color: rgba(168, 255, 255, 0.5);
        color: #a8ffff;
        background: rgba(37, 104, 109, 0.28);
      }
      .bwsl-verdict {
        display: grid;
        grid-template-columns: 5.5rem 1fr;
        gap: 0.75rem;
        align-items: center;
      }
      .bwsl-score {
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
      .bwsl-score[data-score-tone="strong"] {
        border-color: rgba(126, 220, 118, 0.78);
        color: #c6f6a8;
        background: rgba(48, 112, 52, 0.28);
        box-shadow: inset 0 0 0 0.0625rem rgba(198, 246, 168, 0.1);
      }
      .bwsl-score[data-score-tone="good"] {
        border-color: rgba(235, 203, 98, 0.76);
        color: #f8df78;
        background: rgba(128, 97, 28, 0.3);
        box-shadow: inset 0 0 0 0.0625rem rgba(248, 223, 120, 0.1);
      }
      .bwsl-score[data-score-tone="mixed"] {
        border-color: rgba(235, 149, 69, 0.76);
        color: #f2ad62;
        background: rgba(132, 73, 28, 0.3);
        box-shadow: inset 0 0 0 0.0625rem rgba(242, 173, 98, 0.1);
      }
      .bwsl-score[data-score-tone="weak"] {
        border-color: rgba(236, 102, 92, 0.78);
        color: #ff9288;
        background: rgba(124, 39, 35, 0.32);
        box-shadow: inset 0 0 0 0.0625rem rgba(255, 146, 136, 0.1);
      }
      .bwsl-rating {
        margin-bottom: 0.25rem;
        color: #f5d879;
        font-size: 1.05rem;
        font-weight: 800;
      }
      .bwsl-rating[data-score-tone="strong"] { color: #b9f2a3; }
      .bwsl-rating[data-score-tone="good"] { color: #f8df78; }
      .bwsl-rating[data-score-tone="mixed"] { color: #f2ad62; }
      .bwsl-rating[data-score-tone="weak"] { color: #ff9288; }
      .bwsl-summary {
        color: #e7dfca;
        font-size: 0.9rem;
        line-height: 1.25;
      }
      .bwsl-verdict-tooltip {
        position: fixed;
        z-index: 10001;
        display: none;
        width: 25rem;
        max-width: calc(100vw - 1.5rem);
        max-height: calc(100vh - 2rem);
        overflow-y: auto;
        padding: 0.75rem 0.85rem;
        border: 0.0625rem solid rgba(228, 198, 128, 0.58);
        border-radius: 0.375rem;
        color: #f4ead6;
        background: rgba(18, 22, 24, 0.97);
        box-shadow: 0 0.65rem 1.4rem rgba(0, 0, 0, 0.54);
        pointer-events: auto;
      }
      .bwsl-verdict-tooltip[data-visible="true"] { display: block; }
      .bwsl-tooltip-title {
        margin-bottom: 0.45rem;
        color: #f5d879;
        font-size: 0.9rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwsl-tooltip-section + .bwsl-tooltip-section {
        margin-top: 0.65rem;
        padding-top: 0.6rem;
        border-top: 0.0625rem solid rgba(255, 255, 255, 0.13);
      }
      .bwsl-tooltip-heading {
        margin-bottom: 0.32rem;
        color: #e9c96d;
        font-size: 0.78rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwsl-tooltip-row {
        display: flex;
        flex-direction: column;
        gap: 0.14rem;
        padding: 0.26rem 0;
        border-bottom: 0.0625rem solid rgba(255, 255, 255, 0.08);
        color: #eee4cf;
        font-size: 0.78rem;
        line-height: 1.16;
      }
      .bwsl-tooltip-row:last-child { border-bottom: 0; }
      .bwsl-tooltip-main {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
      }
      .bwsl-tooltip-label {
        flex: 1 1 auto;
        color: #f1dfb7;
        font-weight: 700;
      }
      .bwsl-tooltip-detail {
        color: #cfc6b5;
        font-size: 0.73rem;
        line-height: 1.18;
      }
      .bwsl-tooltip-points {
        flex: 0 0 auto;
        justify-self: end;
        min-width: 3.1rem;
        padding: 0.08rem 0.3rem;
        border: 0.0625rem solid rgba(247, 231, 169, 0.28);
        border-radius: 0.25rem;
        color: #f7e7a9;
        background: rgba(247, 231, 169, 0.08);
        text-align: center;
        white-space: nowrap;
      }
      .bwsl-tooltip-points[data-points-tone="positive"] {
        border-color: rgba(126, 220, 118, 0.42);
        color: #c6f6a8;
        background: rgba(48, 112, 52, 0.2);
      }
      .bwsl-tooltip-points[data-points-tone="negative"],
      .bwsl-tooltip-points[data-points-tone="cap"] {
        border-color: rgba(236, 102, 92, 0.42);
        color: #ff9288;
        background: rgba(124, 39, 35, 0.22);
      }
      .bwsl-tooltip-list {
        display: flex;
        flex-direction: column;
        gap: 0.18rem;
      }
      .bwsl-tooltip-list-item {
        color: #eee4cf;
        font-size: 0.78rem;
        line-height: 1.18;
      }
      .bwsl-section {
        padding-top: 0.65rem;
        border-top: 0.0625rem solid rgba(255, 255, 255, 0.12);
      }
      .bwsl-section + .bwsl-section { margin-top: 0.65rem; }
      .bwsl-heading {
        margin-bottom: 0.4rem;
        color: #e9c96d;
        font-size: 0.88rem;
        font-weight: 800;
        text-transform: uppercase;
      }
      .bwsl-lines {
        display: flex;
        flex-direction: column;
        gap: 0.28rem;
      }
      .bwsl-line {
        color: #ede4cf;
        font-size: 0.875rem;
        line-height: 1.2;
      }
      .bwsl-muted {
        color: #b7b0a0;
        font-size: 0.875rem;
      }
      .bwsl-list {
        display: flex;
        flex-wrap: wrap;
        gap: 0.45rem;
      }
      .bwsl-chip {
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
      .bwsl-chip-icon-wrap {
        display: flex;
        width: 2em;
        height: 2em;
        flex: 0 0 2em;
        align-items: center;
        justify-content: center;
      }
      .bwsl-chip-icon {
        display: block;
        width: 100%;
        height: 100%;
      }
      .bwsl-chip-value {
        color: #f7e7a9;
        font-size: 1.35em;
        font-weight: 800;
        line-height: 1;
      }
      .bwsl-fact-chip {
        flex-direction: column;
        align-items: flex-start;
        justify-content: center;
        min-width: 7.25em;
        gap: 0.15em;
      }
      .bwsl-fact-chip .bwsl-chip-value {
        font-size: 1.25em;
      }
      .bwsl-chip-label {
        color: #b9d7d9;
        font-size: 0.74em;
        line-height: 1.1;
        text-transform: lowercase;
      }
    `;
    document.head.appendChild(style);
  }

  function createUI() {
    if (state.root) return;
    createStyle();
    const staleRoot = document.getElementById("bwsl-root");
    if (staleRoot?.parentElement) staleRoot.parentElement.removeChild(staleRoot);

    const root = document.createElement("div");
    root.id = "bwsl-root";
    root.className = "font-body";
    root.dataset.enabled = String(state.enabled);
    root.setAttribute("data-pointer-passthrough", "true");

    const toggle = document.createElement("fxs-activatable");
    toggle.id = "bwsl-toggle";
    toggle.title = "BigWest's Settler Lens";
    toggle.setAttribute("data-tooltip-content", "BigWest's Settler Lens (Ctrl+S)");
    toggle.setAttribute("data-audio-group-ref", "audio-panel-sub-system-dock");
    toggle.setAttribute("data-audio-focus-ref", "data-audio-focus-small");
    toggle.setAttribute("data-audio-press-ref", "data-audio-press-small");
    toggle.setAttribute("data-audio-activate-ref", "none");
    toggle.className = "ssb__button ssb__element bwsl";
    toggle.dataset.enabled = String(state.enabled);
    toggle.addEventListener("action-activate", () => setEnabled(!state.enabled));

    const iconBg = document.createElement("div");
    iconBg.className = "ssb__button-iconbg bwsl";
    const iconBgHover = iconBg.cloneNode();
    iconBgHover.classList.add("ssb__button-iconbg--hover");
    const iconBgActive = iconBg.cloneNode();
    iconBgActive.classList.add("ssb__button-iconbg--active");
    const iconBgDisabled = iconBg.cloneNode();
    iconBgDisabled.classList.add("ssb__button-iconbg--disabled");
    const icon = document.createElement("div");
    icon.className = "ssb__button-icon bwsl";
    icon.setAttribute("aria-label", "Settler Lens");
    const emblem = document.createElement("div");
    emblem.className = "bwsl-dock-emblem";
    const ring = document.createElement("div");
    ring.className = "bwsl-dock-ring";
    const hexA = document.createElement("div");
    hexA.className = "bwsl-dock-hex bwsl-dock-hex--a";
    const hexB = document.createElement("div");
    hexB.className = "bwsl-dock-hex bwsl-dock-hex--b";
    const hexC = document.createElement("div");
    hexC.className = "bwsl-dock-hex bwsl-dock-hex--c";
    const settlement = document.createElement("div");
    settlement.className = "bwsl-dock-settlement";
    emblem.appendChild(ring);
    emblem.appendChild(hexA);
    emblem.appendChild(hexB);
    emblem.appendChild(hexC);
    emblem.appendChild(settlement);
    icon.appendChild(emblem);
    toggle.appendChild(iconBg);
    toggle.appendChild(iconBgHover);
    toggle.appendChild(iconBgActive);
    toggle.appendChild(iconBgDisabled);
    toggle.appendChild(icon);

    const panel = document.createElement("div");
    panel.id = "bwsl-panel";
    const titleRow = document.createElement("div");
    titleRow.className = "bwsl-title-row";
    const title = document.createElement("div");
    title.className = "bwsl-title font-title";
    title.textContent = "Settler Lens";
    const hotkeyReminder = document.createElement("span");
    hotkeyReminder.className = "bwsl-hotkey-reminder font-body";
    hotkeyReminder.textContent = "Ctrl+S";
    title.appendChild(hotkeyReminder);
    const titleMeta = document.createElement("div");
    titleMeta.className = "bwsl-title-meta font-body";
    titleRow.appendChild(title);
    titleRow.appendChild(titleMeta);
    const unitStatus = document.createElement("div");
    unitStatus.className = "bwsl-unit-status font-body";
    const status = document.createElement("div");
    status.className = "bwsl-status font-body";
    const content = document.createElement("div");
    content.className = "bwsl-content";
    panel.appendChild(titleRow);
    panel.appendChild(unitStatus);
    panel.appendChild(status);
    panel.appendChild(content);
    root.appendChild(toggle);
    root.appendChild(panel);

    state.root = root;
    state.toggle = toggle;
    state.titleMeta = titleMeta;
    state.unitStatus = unitStatus;
    state.status = status;
    state.content = content;
    attachLensRoot(root);
    observeDockSlot();
    renderEmpty();
  }

  function getDockSlot() {
    return document.getElementById(DOCK_SLOT_ID);
  }

  function attachLensRoot(root) {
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

  function setEnabled(enabled) {
    state.enabled = enabled;
    localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
    if (state.root) state.root.dataset.enabled = String(enabled);
    if (state.toggle) state.toggle.dataset.enabled = String(enabled);
    if (!enabled) {
      hideVerdictTooltip();
      state.pinnedCoords = null;
      cancelMapOverlayRefresh();
      clearOverlay();
      renderEmpty();
    } else {
      updateForCoords(state.selectedUnitCoords || state.lastCoords, true);
    }
  }

  function getUnitLocation(unit) {
    return normalizePlotCoords(unit?.location || unit?.plot || unit?.plotCoords || { x: unit?.x, y: unit?.y });
  }

  function updateSelectedUnit(data = null) {
    state.selectedUnitCanFoundCity = false;
    state.selectedUnitCoords = null;
    const unitID = data?.unit ?? data?.unitID ?? data?.UnitID;
    const unit = safe(() => data?.selected && typeof Units !== "undefined" ? Units.get(unitID) : null, null);
    const unitDef = unit ? safe(() => GameInfo?.Units?.lookup?.(unit.type), null) : null;
    state.selectedUnitCanFoundCity = Boolean(unitDef?.FoundCity);
    state.selectedUnitCoords = state.selectedUnitCanFoundCity ? getUnitLocation(unit) : null;
  }

  function updateUnitStatus() {
    if (!state.unitStatus) return;
    state.unitStatus.dataset.settlerSelected = String(state.selectedUnitCanFoundCity);
    state.unitStatus.textContent = state.selectedUnitCanFoundCity ? "Settler selected" : "No settler selected";
  }

  function ensureOverlay() {
    if (state.overlayGroup || typeof WorldUI === "undefined") return;
    state.overlayGroup = WorldUI.createOverlayGroup("BigWestsSettlerLensOverlay", 1);
    state.settlementOverlay = state.overlayGroup?.addPlotOverlay();
    state.settlementBorderOverlay = state.overlayGroup?.addBorderOverlay(SETTLEMENT_BORDER_STYLE);
    state.hoverOverlay = state.overlayGroup?.addPlotOverlay();
    state.centerOverlay = state.overlayGroup?.addPlotOverlay();
    state.hoverBorderOverlay = state.overlayGroup?.addBorderOverlay(HOVER_BORDER_STYLE);
  }

  function clearOverlay() {
    safe(() => state.overlayGroup?.clearAll());
    safe(() => state.settlementOverlay?.clear());
    safe(() => state.settlementBorderOverlay?.clear());
    safe(() => state.hoverOverlay?.clear());
    safe(() => state.centerOverlay?.clear());
    safe(() => state.hoverBorderOverlay?.clear());
    state.settlementPlotSet.clear();
    state.settlementOverlaysDirty = true;
  }

  function clearHoverOverlay() {
    safe(() => state.hoverOverlay?.clear());
    safe(() => state.centerOverlay?.clear());
    safe(() => state.hoverBorderOverlay?.clear());
  }

  function clearSettlementOverlay() {
    safe(() => state.settlementOverlay?.clear());
    safe(() => state.settlementBorderOverlay?.clear());
    state.settlementPlotSet.clear();
  }

  function cancelMapOverlayRefresh() {
    if (state.mapOverlayRefreshTimer == null) return;
    clearTimeout(state.mapOverlayRefreshTimer);
    state.mapOverlayRefreshTimer = null;
  }

  function updateBorderThickness(cameraState = null) {
    const zoomLevel = safe(() => cameraState?.zoomLevel ?? Camera?.zoomLevel, 1) || 1;
    safe(() => state.hoverBorderOverlay?.setThicknessScale(Math.max(0.65, zoomLevel * 1.45)));
    safe(() => state.settlementBorderOverlay?.setThicknessScale(Math.max(0.55, zoomLevel * 1.15)));
  }

  function getPlotIndexesInRadius(coords) {
    const location = normalizePlotCoords(coords);
    if (!location || typeof GameplayMap === "undefined") return [];
    return safe(() => GameplayMap.getPlotIndicesInRadius(location.x, location.y, RADIUS) || [], []);
  }

  function getExistingSettlementRadiusGroups() {
    if (typeof Players === "undefined" || typeof GameplayMap === "undefined") return [];
    const groups = [];
    const seenCenters = {};
    const alivePlayers = safe(() => Players.getAlive() || [], []);
    for (const player of alivePlayers) {
      const includePlayer = safe(() => globalThis.BigWestsSettlerLensSettlements.shouldIncludeSettlementPlayer(player), Boolean(player?.Cities));
      if (!includePlayer) continue;
      const drawRadius = safe(() => globalThis.BigWestsSettlerLensSettlements.shouldDrawExpansionRadiusPlayer(player), player?.isMajor === true);
      const cities = safe(() => player?.Cities?.getCities?.() || [], []);
      for (const city of cities) {
        const location = normalizePlotCoords(city?.location);
        if (!location || isHiddenLocation(location)) continue;
        const centerKey = plotKey(location);
        if (seenCenters[centerKey]) continue;
        seenCenters[centerKey] = true;
        const plots = getPlotIndexesInRadius(location);
        if (plots.length) groups.push({ groupId: groups.length + 1, plots, drawRadius });
      }
    }
    return groups;
  }

  function refreshExistingSettlementOverlays() {
    if (!state.settlementOverlay || !state.settlementBorderOverlay) return;
    if (!state.settlementOverlaysDirty) return;
    clearSettlementOverlay();
    const groups = getExistingSettlementRadiusGroups();
    for (const group of groups) {
      if (group.drawRadius) {
        state.settlementOverlay.addPlots(group.plots, { fillColor: SETTLEMENT_FILL });
        state.settlementBorderOverlay.setPlotGroups(group.plots, group.groupId);
      }
      for (const plotIndex of group.plots) state.settlementPlotSet.add(plotIndex);
    }
    state.settlementOverlaysDirty = false;
  }

  function drawStaticOverlays() {
    if (!state.enabled) return;
    ensureOverlay();
    if (!state.overlayGroup) return;
    clearHoverOverlay();
    updateBorderThickness();
    refreshExistingSettlementOverlays();
  }

  function classifyCenterFeasibility(centerSummary) {
    return safe(() => globalThis.BigWestsSettlerLensFeasibility.classifyCenter(centerSummary), {
      status: "blocked",
      label: "Settlement blocked",
      blocked: true,
      freshWater: false,
      blockedReasons: ["classifier unavailable"]
    });
  }

  function getCenterFillColor(centerSummary) {
    const feasibility = classifyCenterFeasibility(centerSummary);
    if (feasibility.status === "fresh-water") return CENTER_FRESH_WATER_FILL;
    if (feasibility.status === "no-fresh-water") return CENTER_NO_FRESH_WATER_FILL;
    return CENTER_BLOCKED_FILL;
  }

  function drawOverlay(center, plotIndexes, summary = null) {
    if (!state.enabled) return;
    ensureOverlay();
    if (!state.overlayGroup || !state.hoverOverlay || !state.centerOverlay || !state.hoverBorderOverlay) return;
    clearHoverOverlay();
    updateBorderThickness();
    refreshExistingSettlementOverlays();
    const centerIndex = getPlotIndex(center);
    if (centerIndex < 0) return;
    state.hoverOverlay.addPlots(plotIndexes.filter((plotIndex) => plotIndex !== centerIndex), { fillColor: HOVER_FILL });
    state.centerOverlay.addPlots([centerIndex], { fillColor: getCenterFillColor(summary?.center) });
    state.hoverBorderOverlay.setPlotGroups(plotIndexes, 0);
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

  function getTerrain(location) {
    const terrainType = safe(() => GameplayMap.getTerrainType(location.x, location.y), null);
    const def = lookupByIndex("Terrains", terrainType);
    return {
      type: def?.TerrainType || "",
      name: def ? compose(def.Name) || def.TerrainType : ""
    };
  }

  function getFeature(location) {
    const featureType = safe(() => GameplayMap.getFeatureType(location.x, location.y), null);
    if (typeof FeatureTypes !== "undefined" && featureType === FeatureTypes.NO_FEATURE) return null;
    if (featureType === -1 || featureType == null) return null;
    const def = lookupByIndex("Features", featureType);
    return {
      type: def?.FeatureType || "",
      name: def ? compose(def.Name) || def.FeatureType : ""
    };
  }

  function getImprovementIcon(label) {
    const normalized = String(label || "").toLowerCase();
    if (normalized.includes("fishing boats (resource)")) return "IMPROVEMENT_FISHING_BOAT_RESOURCE";
    if (normalized.includes("fishing boats")) return "IMPROVEMENT_FISHING_BOAT";
    if (normalized.includes("mine (resource)")) return "IMPROVEMENT_MINE_RESOURCE";
    if (normalized.includes("mine")) return "IMPROVEMENT_MINE";
    if (normalized.includes("farm")) return "IMPROVEMENT_FARM";
    if (normalized.includes("pasture")) return "IMPROVEMENT_PASTURE";
    if (normalized.includes("plantation")) return "IMPROVEMENT_PLANTATION";
    if (normalized.includes("quarry")) return "IMPROVEMENT_QUARRY";
    if (normalized.includes("camp") || normalized.includes("lumber")) return "IMPROVEMENT_CAMP";
    if (normalized.includes("rural")) return "CITY_RURAL";
    return "";
  }

  function getYields(plotIndex) {
    const raw = safe(() => GameplayMap.getYields(plotIndex, getLocalPlayerID()), []);
    const totals = {};
    for (const [yieldType, amount] of raw || []) {
      if (!amount) continue;
      const def = lookupByIndex("Yields", yieldType);
      const icon = def?.YieldType || String(yieldType);
      if (!totals[icon]) {
        totals[icon] = {
          amount: 0,
          icon,
          name: def ? stripIconMarkup(compose(def.Name)) || def.YieldType || String(yieldType) : String(yieldType)
        };
      }
      totals[icon].amount += amount;
    }
    return totals;
  }

  function addEntryCount(target, label, icon = "") {
    if (!label) return;
    if (!target[label]) target[label] = { amount: 0, icon, name: label };
    target[label].amount += 1;
  }

  function addCounts(target, entries) {
    for (const entry of entries) {
      const label = typeof entry === "string" ? entry : entry.label;
      if (!label) continue;
      if (!target[label]) {
        target[label] = {
          amount: 0,
          icon: typeof entry === "string" ? "" : entry.icon || "",
          name: label
        };
      }
      target[label].amount += 1;
    }
  }

  function classifyPotentialImprovements(location, resource, terrain, feature) {
    const terrainType = terrain?.type || "";
    const featureType = feature?.type || "";
    const resourceType = resource?.type || "";
    const water = safe(() => GameplayMap.isWater?.(location.x, location.y), false) || isWaterTile(location, terrain, feature);
    const entries = [];

    if (water) {
      const label = resource ? "Fishing boats (resource)" : "Fishing boats";
      entries.push({ label, icon: getImprovementIcon(label) });
      return entries;
    }

    if (resourceType) {
      if (/HORSE|CAMEL|CATTLE|SHEEP|ELEPHANT|LIVESTOCK/i.test(resourceType)) entries.push({ label: "Pasture", icon: "IMPROVEMENT_PASTURE" });
      else if (/COTTON|SUGAR|TEA|COFFEE|COCOA|SILK|SPICE|WINE|INCENSE|DYE/i.test(resourceType)) entries.push({ label: "Plantation", icon: "IMPROVEMENT_PLANTATION" });
      else if (/DEER|FUR|IVORY/i.test(resourceType)) entries.push({ label: "Camp", icon: "IMPROVEMENT_CAMP" });
      else if (/STONE|MARBLE|GYPSUM|JADE/i.test(resourceType)) entries.push({ label: "Quarry", icon: "IMPROVEMENT_QUARRY" });
      else if (/IRON|COPPER|TIN|GOLD|SILVER|COAL|NITER|URANIUM/i.test(resourceType)) entries.push({ label: "Mine (resource)", icon: "IMPROVEMENT_MINE_RESOURCE" });
    }

    if (featureType && /FOREST|WOOD|JUNGLE|RAINFOREST|VEGETATION/i.test(featureType)) {
      entries.push({ label: "Lumber/camp candidate", icon: "IMPROVEMENT_CAMP" });
    }

    if (/HILL|MOUNTAIN/i.test(terrainType)) {
      const label = resource ? "Mine/quarry candidate" : "Mine";
      entries.push({ label, icon: getImprovementIcon(label) });
    } else if (!featureType || /FLOOD|MARSH|OASIS/i.test(featureType)) {
      entries.push({ label: "Farm", icon: "IMPROVEMENT_FARM" });
    }

    return entries.length ? entries : [{ label: "Rural tile", icon: "CITY_RURAL" }];
  }

  function hasWaterEvidence(location, resource, terrain, feature) {
    const direct = safe(() => GameplayMap.isWater?.(location.x, location.y), false)
      || safe(() => GameplayMap.isCoastal?.(location.x, location.y), false)
      || safe(() => GameplayMap.isRiver?.(location.x, location.y), false)
      || safe(() => GameplayMap.isAdjacentToRiver?.(location.x, location.y), false)
      || safe(() => GameplayMap.isAdjacentToShallowWater?.(location.x, location.y), false);
    if (direct) return true;
    const text = `${resource?.type || ""} ${resource?.name || ""} ${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`;
    return /COAST|OCEAN|LAKE|WATER|RIVER|FISH|CRAB|WHALE|PEARL/i.test(text);
  }

  function isWaterTile(location, terrain, feature) {
    const direct = safe(() => GameplayMap.isWater?.(location.x, location.y), false);
    if (direct) return true;
    const text = `${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`;
    return /COAST|OCEAN|LAKE|WATER/i.test(text) && !/RIVER/i.test(text);
  }

  function createRingSummary() {
    return {
      yields: {},
      resources: [],
      waterTiles: 0,
      hillTiles: 0,
      roughTiles: 0
    };
  }

  function addYieldTotals(target, plotYields) {
    Object.keys(plotYields).forEach((yieldType) => {
      if (!target[yieldType]) target[yieldType] = 0;
      target[yieldType] += plotYields[yieldType].amount;
    });
  }

  function addDisplayYieldTotals(target, plotYields) {
    Object.keys(plotYields).forEach((yieldType) => {
      if (!target[yieldType]) target[yieldType] = { ...plotYields[yieldType], amount: 0 };
      target[yieldType].amount += plotYields[yieldType].amount;
    });
  }

  function addTerrainSignals(ring, terrain, feature) {
    const text = `${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`;
    if (/HILL|MOUNTAIN/i.test(text)) ring.hillTiles += 1;
    if (/ROUGH|FOREST|WOOD|JUNGLE|RAINFOREST|VEGETATION/i.test(text)) ring.roughTiles += 1;
  }

  function isMountainTile(terrain, feature) {
    const text = `${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`;
    return /MOUNTAIN/i.test(text);
  }

  function isImpassableTile(location, terrain, feature) {
    const direct = safe(() => GameplayMap.isImpassable?.(location.x, location.y), false);
    if (direct) return true;
    const text = `${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`;
    return /IMPASSABLE/i.test(text);
  }

  function isFreshWaterCenter(location, terrain, feature) {
    return safe(() => GameplayMap.isFreshWater?.(location.x, location.y), false)
      || safe(() => GameplayMap.hasFreshWater?.(location.x, location.y), false)
      || safe(() => GameplayMap.isAdjacentToFreshWater?.(location.x, location.y), false)
      || safe(() => GameplayMap.isRiver?.(location.x, location.y), false)
      || safe(() => GameplayMap.isAdjacentToRiver?.(location.x, location.y), false)
      || /RIVER|LAKE|OASIS/i.test(`${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`);
  }

  function getOwningPlayer(location) {
    const cityID = safe(() => GameplayMap.getOwningCityFromXY?.(location.x, location.y), null);
    if (cityID && cityID.owner != null) return cityID.owner;
    const owner = safe(() => GameplayMap.getOwner?.(location.x, location.y), null);
    return owner == null ? -1 : owner;
  }

  function summarize(center, plotIndexes) {
    const resources = {};
    const improvements = {};
    const yields = {};
    const firstRing = createRingSummary();
    const outerRing = createRingSummary();
    const centerSummary = {
      water: false,
      coastal: false,
      river: false,
      invalid: false,
      overlapped: false
    };
    let visibleTiles = 0;
    let hiddenTiles = 0;
    let waterTiles = 0;
    let landTiles = 0;
    let overlapTiles = 0;

    for (const plotIndex of plotIndexes) {
      const location = getPlotLocation(plotIndex);
      if (!location) continue;
      const revealed = getRevealedState(location);
      if (typeof RevealedStates !== "undefined" && revealed === RevealedStates.HIDDEN) {
        hiddenTiles += 1;
        continue;
      }
      visibleTiles += 1;
      if (state.settlementPlotSet.has(plotIndex)) overlapTiles += 1;

      const resource = getResource(location);
      const terrain = getTerrain(location);
      const feature = getFeature(location);
      const distance = getDistanceFromCenter(center, location);
      const ring = distance <= 1 ? firstRing : outerRing;
      const waterTile = isWaterTile(location, terrain, feature);
      addCounts(improvements, classifyPotentialImprovements(location, resource, terrain, feature));
      if (waterTile) waterTiles += 1;
      else landTiles += 1;
      if (resource) {
        const className = resource.classType ? resource.classType.replace("RESOURCECLASS_", "").toLowerCase() : "";
        addEntryCount(resources, `${resource.name}${className ? ` (${className})` : ""}`, resource.type);
        ring.resources.push(resource);
      }
      const hasWater = hasWaterEvidence(location, resource, terrain, feature);
      if (hasWater) {
        ring.waterTiles += 1;
      }
      addTerrainSignals(ring, terrain, feature);
      if (distance === 0) {
        centerSummary.water = waterTile;
        centerSummary.coastal = /COAST|OCEAN|LAKE|WATER/i.test(`${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`);
        centerSummary.river = /RIVER/i.test(`${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`) || safe(() => GameplayMap.isRiver?.(location.x, location.y), false) || safe(() => GameplayMap.isAdjacentToRiver?.(location.x, location.y), false);
        centerSummary.freshWater = isFreshWaterCenter(location, terrain, feature);
        centerSummary.lake = /LAKE/i.test(`${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`);
        centerSummary.oasis = /OASIS/i.test(`${terrain?.type || ""} ${terrain?.name || ""} ${feature?.type || ""} ${feature?.name || ""}`);
        centerSummary.resource = Boolean(resource);
        centerSummary.mountain = isMountainTile(terrain, feature);
        centerSummary.impassable = isImpassableTile(location, terrain, feature);
        centerSummary.overlapped = state.settlementPlotSet.has(plotIndex);
        const owner = getOwningPlayer(location);
        centerSummary.ownedByOther = owner >= 0 && owner !== getLocalPlayerID();
      }

      const plotYields = getYields(plotIndex);
      addYieldTotals(ring.yields, plotYields);
      addDisplayYieldTotals(yields, plotYields);
    }

    return {
      center: centerSummary,
      firstRing,
      outerRing,
      resources,
      improvements,
      yields,
      visibleTiles,
      landTiles,
      hiddenTiles,
      waterTiles,
      overlapTiles,
      totalTiles: plotIndexes.length
    };
  }

  function scoreSite(summary) {
    return safe(() => globalThis.BigWestsSettlerLensScoring.scoreSite(summary), {
      score: 0,
      rating: "Weak Site",
      scoreTone: "weak",
      confidence: "Low",
      strengths: ["Scoring module unavailable"],
      warnings: ["Settler Lens could not calculate this site"],
      breakdown: [],
      summary: "Scoring module unavailable"
    });
  }

  function createSection(title) {
    const section = document.createElement("div");
    section.className = "bwsl-section";
    const heading = document.createElement("div");
    heading.className = "bwsl-heading font-title";
    heading.textContent = title;
    section.appendChild(heading);
    return section;
  }

  function renderLineSection(title, lines) {
    const section = createSection(title);
    const list = document.createElement("div");
    list.className = "bwsl-lines";
    for (const line of lines) {
      const item = document.createElement("div");
      item.className = "bwsl-line font-body";
      item.textContent = line;
      list.appendChild(item);
    }
    section.appendChild(list);
    return section;
  }

  function getTooltipBreakdownRows(rawBreakdown) {
    const caps = new Map();
    for (const item of rawBreakdown) {
      const label = String(item?.label || "Scoring").trim();
      if (item?.cap != null && /\s+cap$/i.test(label)) {
        caps.set(label.replace(/\s+cap$/i, "").trim(), Number(item.cap));
      }
    }
    const rows = [];
    for (const item of rawBreakdown) {
      const label = String(item?.label || "Scoring").trim();
      const hasCapRow = item?.cap != null && /\s+cap$/i.test(label);
      if (hasCapRow) continue;
      const limitingCap = Number.isFinite(caps.get(label)) ? caps.get(label) : null;
      const detail = limitingCap != null && limitingCap < 100
        ? `${item?.detail || ""}; capped at ${limitingCap}`
        : item?.detail || "";
      rows.push({
        label,
        points: Number(item?.points || 0),
        detail,
        cap: 100,
        weight: Number.isFinite(Number(item?.weight)) ? Number(item.weight) : null,
        tone: item?.tone || "neutral"
      });
    }
    return rows;
  }

  function formatBreakdownValue(points, cap) {
    const value = Number(points || 0);
    if (cap == null) return `${value}`;
    return `${value}/${cap}`;
  }

  function formatBreakdownLine(item) {
    const pointsLabel = formatBreakdownValue(item.points, item.cap);
    const weightLabel = item.weight != null ? `, weight ${item.weight}%` : "";
    return `${item.label}: ${pointsLabel}${weightLabel}${item.detail ? ` (${item.detail})` : ""}`;
  }

  function buildVerdictTooltip(result) {
    const displayBreakdown = getTooltipBreakdownRows(result.breakdown || []);
    const breakdown = displayBreakdown.map(formatBreakdownLine);
    const strengths = result.strengths || [];
    return [
      "Score Breakdown",
      ...(breakdown.length ? breakdown : ["No score breakdown available."]),
      "",
      "Strengths",
      ...(strengths.length ? strengths : ["No major strengths visible yet."])
    ].join("\n");
  }

  function clearTooltipHideTimer() {
    if (state.tooltipHideTimer == null) return;
    clearTimeout(state.tooltipHideTimer);
    state.tooltipHideTimer = null;
  }

  function hideVerdictTooltip() {
    clearTooltipHideTimer();
    if (state.verdictTooltip) state.verdictTooltip.dataset.visible = "false";
  }

  function scheduleHideVerdictTooltip() {
    clearTooltipHideTimer();
    state.tooltipHideTimer = setTimeout(hideVerdictTooltip, 120);
  }

  function positionVerdictTooltip(anchor) {
    if (!anchor || !state.verdictTooltip) return;
    const rect = anchor.getBoundingClientRect();
    const tooltipRect = state.verdictTooltip.getBoundingClientRect();
    const width = tooltipRect.width || 384;
    const height = tooltipRect.height || 260;
    const gap = 8;
    const margin = 12;
    const maxLeft = window.innerWidth - width - margin;
    const maxTop = window.innerHeight - height - margin;
    let left = rect.right + gap;
    if (left > maxLeft) left = rect.left - width - gap;
    left = Math.max(margin, Math.min(left, maxLeft));
    const top = Math.max(margin, Math.min(rect.top, maxTop));
    state.verdictTooltip.style.left = `${left}px`;
    state.verdictTooltip.style.top = `${top}px`;
  }

  function createTooltipSection(title) {
    const section = document.createElement("div");
    section.className = "bwsl-tooltip-section";
    const heading = document.createElement("div");
    heading.className = "bwsl-tooltip-heading font-title";
    heading.textContent = title;
    section.appendChild(heading);
    return section;
  }

  function renderTooltipBreakdown(breakdown) {
    const section = createTooltipSection("Score Breakdown");
    const rows = breakdown && breakdown.length ? getTooltipBreakdownRows(breakdown) : [{ label: "Scoring", points: 0, detail: "No score breakdown available.", cap: 100 }];
    for (const item of rows) {
      const row = document.createElement("div");
      row.className = "bwsl-tooltip-row font-body";
      const main = document.createElement("div");
      main.className = "bwsl-tooltip-main";
      const label = document.createElement("div");
      label.className = "bwsl-tooltip-label";
      label.textContent = item.weight != null ? `${item.label || "Scoring"} (${item.weight}% weight)` : item.label || "Scoring";
      const points = document.createElement("div");
      points.className = "bwsl-tooltip-points font-title";
      const value = Number(item.points || 0);
      const cap = Number.isFinite(item?.cap) ? Number(item.cap) : null;
      points.textContent = formatBreakdownValue(value, cap);
      points.dataset.pointsTone = ["positive", "negative", "neutral"].includes(item.tone) ? item.tone : "neutral";
      main.appendChild(label);
      main.appendChild(points);
      row.appendChild(main);
      if (item.detail) {
        const detail = document.createElement("div");
        detail.className = "bwsl-tooltip-detail";
        detail.textContent = item.detail;
        row.appendChild(detail);
      }
      section.appendChild(row);
    }
    return section;
  }

  function renderTooltipStrengths(strengths) {
    const section = createTooltipSection("Strengths");
    const list = document.createElement("div");
    list.className = "bwsl-tooltip-list";
    const lines = strengths && strengths.length ? strengths : ["No major strengths visible yet."];
    for (const line of lines) {
      const item = document.createElement("div");
      item.className = "bwsl-tooltip-list-item font-body";
      item.textContent = line;
      list.appendChild(item);
    }
    section.appendChild(list);
    return section;
  }

  function ensureVerdictTooltip() {
    if (state.verdictTooltip) return state.verdictTooltip;
    const tooltip = document.createElement("div");
    tooltip.id = "bwsl-verdict-tooltip";
    tooltip.className = "bwsl-verdict-tooltip";
    tooltip.dataset.visible = "false";
    tooltip.addEventListener("mouseenter", clearTooltipHideTimer);
    tooltip.addEventListener("mouseleave", scheduleHideVerdictTooltip);
    document.body.appendChild(tooltip);
    state.verdictTooltip = tooltip;
    return tooltip;
  }

  function setVerdictTooltipContent(result) {
    const tooltip = ensureVerdictTooltip();
    const title = document.createElement("div");
    title.className = "bwsl-tooltip-title font-title";
    if (result.visibleScore != null && result.visibleScore !== result.score) {
      title.textContent = `${result.rating} (${result.score}/${result.visibleScore} visible)`;
    } else {
      title.textContent = `${result.rating} (${result.score})`;
    }
    setChildren(tooltip, [
      title,
      renderTooltipBreakdown(result.breakdown || []),
      renderTooltipStrengths(result.strengths || [])
    ]);
  }

  function showVerdictTooltip(anchor, result) {
    clearTooltipHideTimer();
    setVerdictTooltipContent(result);
    state.verdictTooltip.dataset.visible = "true";
    positionVerdictTooltip(anchor);
  }

  function bindVerdictTooltip(target, result) {
    target.setAttribute("aria-label", buildVerdictTooltip(result));
    target.addEventListener("mouseenter", () => showVerdictTooltip(target, result));
    target.addEventListener("mouseleave", scheduleHideVerdictTooltip);
    target.addEventListener("focus", () => showVerdictTooltip(target, result));
    target.addEventListener("blur", scheduleHideVerdictTooltip);
  }

  function buildDecisionSummary(result) {
    const strengths = (result.strengths || []).filter((line) => !/no major strengths/i.test(line));
    const warnings = (result.warnings || []).filter((line) => !/no major warnings/i.test(line));
    if (result.score >= 80) return strengths.length ? `Settle-worthy: ${strengths[0]}.` : "Settle-worthy based on visible data.";
    if (result.score >= 60) return warnings.length ? `Good candidate, but ${warnings[0].toLowerCase()}.` : "Good candidate with no major visible warnings.";
    if (result.score >= 40) return warnings.length ? `Mixed candidate: ${warnings[0]}.` : "Mixed candidate; review the visible tile details before settling.";
    return warnings.length ? `Poor candidate: ${warnings[0]}.` : "Poor candidate based on visible data.";
  }

  function renderVerdict(result) {
    const section = createSection("Verdict");
    const tone = result.scoreTone || "weak";
    const verdict = document.createElement("div");
    verdict.className = "bwsl-verdict";
    verdict.dataset.scoreTone = tone;
    bindVerdictTooltip(verdict, result);
    const score = document.createElement("div");
    score.className = "bwsl-score font-title";
    score.dataset.scoreTone = tone;
    bindVerdictTooltip(score, result);
    score.textContent = String(result.score);
    const text = document.createElement("div");
    const rating = document.createElement("div");
    rating.className = "bwsl-rating font-title";
    rating.dataset.scoreTone = tone;
    rating.textContent = result.rating;
    const summary = document.createElement("div");
    summary.className = "bwsl-summary font-body";
    summary.textContent = buildDecisionSummary(result);
    text.appendChild(rating);
    text.appendChild(summary);
    verdict.appendChild(score);
    verdict.appendChild(text);
    section.appendChild(verdict);
    return section;
  }

  function createFact(value, label) {
    const fact = document.createElement("div");
    fact.className = "bwsl-chip bwsl-fact-chip font-body";
    fact.setAttribute("aria-label", `${label}: ${value}`);
    const valueElement = document.createElement("div");
    valueElement.className = "bwsl-chip-value font-title";
    valueElement.textContent = String(value);
    const labelElement = document.createElement("div");
    labelElement.className = "bwsl-chip-label font-body";
    labelElement.textContent = label;
    fact.appendChild(valueElement);
    fact.appendChild(labelElement);
    return fact;
  }

  function createCountChip(label, value, iconId = "") {
    const chip = document.createElement("div");
    chip.className = "bwsl-chip font-body";
    chip.setAttribute("aria-label", `${label}: ${value}`);
    if (iconId) {
      const iconWrap = document.createElement("div");
      iconWrap.className = "bwsl-chip-icon-wrap";
      const icon = document.createElement("fxs-icon");
      icon.className = "bwsl-chip-icon";
      icon.setAttribute("data-icon-id", iconId);
      icon.setAttribute("data-icon-context", "DEFAULT");
      iconWrap.appendChild(icon);
      chip.appendChild(iconWrap);
    }
    const valueElement = document.createElement("div");
    valueElement.className = "bwsl-chip-value font-title";
    valueElement.textContent = String(value);
    chip.appendChild(valueElement);
    return chip;
  }

  function renderResourceChips(resources) {
    const section = createSection("Resources");
    const keys = Object.keys(resources).sort((a, b) => a.localeCompare(b));
    if (!keys.length) {
      const empty = document.createElement("div");
      empty.className = "bwsl-muted font-body";
      empty.textContent = "No visible resources in radius.";
      section.appendChild(empty);
      return section;
    }
    const list = document.createElement("div");
    list.className = "bwsl-list";
    for (const key of keys) {
      const entry = resources[key];
      list.appendChild(createCountChip(entry.name, entry.amount, entry.icon));
    }
    section.appendChild(list);
    return section;
  }

  function renderImprovementChips(improvements) {
    const section = createSection("Improvements");
    const keys = Object.keys(improvements).sort((a, b) => a.localeCompare(b));
    if (!keys.length) {
      const empty = document.createElement("div");
      empty.className = "bwsl-muted font-body";
      empty.textContent = "No visible improvement candidates.";
      section.appendChild(empty);
      return section;
    }
    const list = document.createElement("div");
    list.className = "bwsl-list";
    for (const key of keys) {
      const entry = improvements[key];
      list.appendChild(createCountChip(entry.name, entry.amount, entry.icon));
    }
    section.appendChild(list);
    return section;
  }

  function renderYieldChips(yields) {
    const section = createSection("Current Yields");
    const list = document.createElement("div");
    list.className = "bwsl-list";
    for (const yieldDef of YIELD_ORDER) {
      const found = yields[yieldDef.icon];
      list.appendChild(createCountChip(found?.name || yieldDef.name, found?.amount || 0, yieldDef.icon));
    }
    section.appendChild(list);
    return section;
  }

  function renderBreakdown(breakdown) {
    const lines = breakdown.map(formatBreakdownLine);
    return renderLineSection("Score Breakdown", lines.length ? lines : ["No score breakdown available."]);
  }

  function renderFacts(summary) {
    const section = createSection("Facts");
    const facts = document.createElement("div");
    facts.className = "bwsl-list";
    facts.appendChild(createFact(summary.visibleTiles, "visible tiles"));
    facts.appendChild(createFact(summary.landTiles, "land tiles"));
    facts.appendChild(createFact(summary.waterTiles, "water tiles"));
    facts.appendChild(createFact(summary.hiddenTiles, "hidden tiles"));
    facts.appendChild(createFact(summary.overlapTiles, "overlap tiles"));
    section.appendChild(facts);
    section.appendChild(renderResourceChips(summary.resources));
    section.appendChild(renderImprovementChips(summary.improvements));
    section.appendChild(renderYieldChips(summary.yields));
    return section;
  }

  function setChildren(parent, children = []) {
    if (!parent) return;
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    for (const child of children) parent.appendChild(child);
  }

  function renderEmpty() {
    if (!state.content || !state.status || !state.titleMeta) return;
    hideVerdictTooltip();
    state.pinnedCoords = null;
    state.titleMeta.textContent = "No plot";
    updateUnitStatus();
    state.status.textContent = STATUS_TEXT;
    state.status.removeAttribute("aria-label");
    setChildren(state.content);
  }

  function renderSummary(coords, summary) {
    if (!state.content || !state.status || !state.titleMeta) return;
    const result = scoreSite(summary);
    updateUnitStatus();
    if (state.pinnedCoords) state.titleMeta.textContent = `Pinned Plot ${coords.x}, ${coords.y}`;
    else state.titleMeta.textContent = `Plot ${coords.x}, ${coords.y}`;
    state.status.textContent = "Hover verdict for score breakdown and strengths.";
    state.status.setAttribute(
      "aria-label",
      `${result.summary}; ${summary.visibleTiles} visible tiles; ${summary.hiddenTiles} hidden tiles; ${summary.overlapTiles} overlapping tiles.`
    );
    setChildren(state.content, [
      renderVerdict(result),
      renderLineSection("Warnings", result.warnings),
      renderFacts(summary)
    ]);
  }

  function updateForCoords(coords, force = false) {
    coords = normalizePlotCoords(coords);
    state.lastCoords = coords;
    if (!state.enabled) return;
    if (!coords || typeof GameplayMap === "undefined") {
      drawStaticOverlays();
      renderEmpty();
      return;
    }
    const key = plotKey(coords);
    if (!force && key === state.lastPlotKey) return;
    state.lastPlotKey = key;
    ensureOverlay();
    refreshExistingSettlementOverlays();
    const plotIndexes = getPlotIndexesInRadius(coords);
    if (!plotIndexes.length) {
      drawStaticOverlays();
      renderEmpty();
      return;
    }
    const summary = summarize(coords, plotIndexes);
    drawOverlay(coords, plotIndexes, summary);
    renderSummary(coords, summary);
  }

  function onPlotCursorCoordsUpdated(event) {
    if (state.pinnedCoords) return;
    updateForCoords(event?.detail?.plotCoords || event?.detail?.plotCoord || event?.detail?.location || null);
  }

  function onCursorUpdated(event) {
    if (state.pinnedCoords) return;
    const coords = event?.detail?.plot || event?.detail?.plotCoords || event?.detail?.location || null;
    if (coords) updateForCoords(coords);
  }

  function isLensUiTarget(target) {
    return Boolean(target?.closest?.("#bwsl-root, #bwsl-verdict-tooltip"));
  }

  function onMouseMove(event) {
    if (state.pinnedCoords) return;
    if (!state.enabled || typeof Camera === "undefined" || !Camera.pickPlotFromPoint) return;
    if (isLensUiTarget(event.target)) return;
    const coords = normalizePlotCoords(safe(() => Camera.pickPlotFromPoint(event.clientX, event.clientY), null));
    if (coords) updateForCoords(coords);
  }

  function pinCoords(coords) {
    coords = normalizePlotCoords(coords);
    if (!coords) return;
    state.pinnedCoords = coords;
    updateForCoords(coords, true);
  }

  function releasePin(coords = null) {
    state.pinnedCoords = null;
    updateForCoords(coords || state.lastCoords, true);
  }

  function onMapClick(event) {
    if (!state.enabled || event?.button !== 0) return;
    if (isLensUiTarget(event.target)) return;
    const coords = normalizePlotCoords(safe(() => Camera?.pickPlotFromPoint?.(event.clientX, event.clientY), null)) || state.lastCoords;
    if (state.pinnedCoords) {
      releasePin(coords);
      return;
    }
    pinCoords(coords);
  }

  function onUnitSelectionChanged(data) {
    updateSelectedUnit(data);
    updateUnitStatus();
    if (state.enabled && !state.pinnedCoords) updateForCoords(state.selectedUnitCoords || state.lastCoords, true);
  }

  function onMapOverlaySourceChanged() {
    state.settlementOverlaysDirty = true;
    if (!state.enabled || state.mapOverlayRefreshTimer != null) return;
    state.mapOverlayRefreshTimer = setTimeout(() => {
      state.mapOverlayRefreshTimer = null;
      if (state.enabled) updateForCoords(state.pinnedCoords || state.lastCoords, true);
    }, 80);
  }

  function onCameraChanged(cameraState) {
    updateBorderThickness(cameraState);
  }

  function toggleLensFromInput(event = null) {
    const now = Date.now();
    if (now - state.lastInputToggleAt < 250) return;
    state.lastInputToggleAt = now;
    setEnabled(!state.enabled);
    safe(() => event?.preventDefault?.());
    safe(() => event?.stopPropagation?.());
  }

  function isToggleKeyboardEvent(event) {
    return safe(() => globalThis.BigWestsSettlerLensHotkeys.isToggleKeyboardEvent(event), false);
  }

  function onKeyDown(event) {
    if (isToggleKeyboardEvent(event)) toggleLensFromInput(event);
  }

  function onKeyPress(event) {
    if (isToggleKeyboardEvent(event)) toggleLensFromInput(event);
  }

  function onKeyUp(event) {
    if (isToggleKeyboardEvent(event)) {
      toggleLensFromInput(event);
      return;
    }
    if (event?.key === "Alt" || event?.code === "AltLeft" || event?.code === "AltRight") return;
  }

  function getInputActionName(detail) {
    if (typeof detail === "string") return detail;
    return String(detail?.name || detail?.actionName || detail?.action || detail?.inputActionName || "");
  }

  function isInputFinish(status) {
    if (typeof InputActionStatuses !== "undefined") return status === InputActionStatuses.FINISH;
    return status === "FINISH" || status === "RELEASED" || status === 1;
  }

  function onEngineInput(event) {
    const detail = event?.detail;
    const actionName = getInputActionName(detail);
    if (actionName === INPUT_TOGGLE && isInputFinish(detail?.status)) {
      toggleLensFromInput(event);
    }
  }

  function onHotkeyEvent(event) {
    toggleLensFromInput(event);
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
    createUI();
    window.addEventListener("plot-cursor-coords-updated", onPlotCursorCoordsUpdated);
    window.addEventListener("cursor-updated", onCursorUpdated);
    window.addEventListener("mousemove", onMouseMove, true);
    window.addEventListener("click", onMapClick, true);
    addKeyboardListeners();
    window.addEventListener("engine-input", onEngineInput);
    document.addEventListener("engine-input", onEngineInput);
    window.addEventListener(HOTKEY_EVENT, onHotkeyEvent);
    safe(() => engine.on("PlotVisibilityChanged", onMapOverlaySourceChanged));
    safe(() => engine.on("PlotOwnershipChanged", onMapOverlaySourceChanged));
    safe(() => engine.on("CityAddedToMap", onMapOverlaySourceChanged));
    safe(() => engine.on("CityRemovedFromMap", onMapOverlaySourceChanged));
    safe(() => engine.on("UnitSelectionChanged", onUnitSelectionChanged));
    safe(() => engine.on("CameraChanged", onCameraChanged));
    safe(() => engine.on("BeforeUnload", shutdown));
    log("loaded");
  }

  function shutdown() {
    cancelDockAttach();
    cancelMapOverlayRefresh();
    hideVerdictTooltip();
    if (state.verdictTooltip?.parentElement) state.verdictTooltip.parentElement.removeChild(state.verdictTooltip);
    state.verdictTooltip = null;
    clearOverlay();
    window.removeEventListener("plot-cursor-coords-updated", onPlotCursorCoordsUpdated);
    window.removeEventListener("cursor-updated", onCursorUpdated);
    window.removeEventListener("mousemove", onMouseMove, true);
    window.removeEventListener("click", onMapClick, true);
    removeKeyboardListeners();
    window.removeEventListener("engine-input", onEngineInput);
    document.removeEventListener("engine-input", onEngineInput);
    window.removeEventListener(HOTKEY_EVENT, onHotkeyEvent);
    safe(() => engine.off("PlotVisibilityChanged", onMapOverlaySourceChanged));
    safe(() => engine.off("PlotOwnershipChanged", onMapOverlaySourceChanged));
    safe(() => engine.off("CityAddedToMap", onMapOverlaySourceChanged));
    safe(() => engine.off("CityRemovedFromMap", onMapOverlaySourceChanged));
    safe(() => engine.off("UnitSelectionChanged", onUnitSelectionChanged));
    safe(() => engine.off("CameraChanged", onCameraChanged));
    safe(() => engine.off("BeforeUnload", shutdown));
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
