import MapTackStore from "fs://game/detailed-map-tacks/ui/map-tack-core/dmt-map-tack-store.js";
import MapTackUtils from "fs://game/detailed-map-tacks/ui/map-tack-core/dmt-map-tack-utils.js";
import MapTackValidator from "fs://game/detailed-map-tacks/ui/map-tack-core/dmt-map-tack-validator.js";
import MapTackYield from "fs://game/detailed-map-tacks/ui/map-tack-core/dmt-map-tack-yield.js";
import MapTackGenerics from "fs://game/detailed-map-tacks/ui/map-tack-core/dmt-map-tack-generics.js";
import { ConstructibleClassType, ExcludedItems, QuarterType } from "fs://game/detailed-map-tacks/ui/map-tack-core/dmt-map-tack-constants.js";
import TraitModifier from "fs://game/detailed-map-tacks/ui/map-tack-core/modifier/dmt-trait-modifier.js";
import WorldInput from "/base-standard/ui/world-input/world-input.js";
import { PlotCursor } from "/core/ui/input/plot-cursor.js";
import Cursor from "/core/ui/input/cursor.js";
import { FocusManager } from "/core/ui-next/services/focus-manager.js";
import { InterfaceMode, InterfaceModeChangedEventName } from "/core/ui/interface-modes/interface-modes.js";

const MOD_ID = "bigwests-map-tack-optimizer";
const BUILD_VERSION = "1.2.57-checklist-full";
const INPUT_TOGGLE = "bigwests-map-tack-optimizer-toggle";
const HOTKEY_EVENT = "hotkey-" + INPUT_TOGGLE;
const DOCK_SLOT_ID = "panel-sub-system-dock-mod-slot";
const STORAGE_ENABLED = MOD_ID + ":enabled";
const STORAGE_OWNED_TACKS = MOD_ID + ":ownedTacks";
const MEMORY_STORAGE = {};

const CITY_RADIUS = 3;
const MAX_TACKS_PER_PLOT = 2;
const PREVIEW_LIMIT = 99;
const CITY_CENTER_TACK_TYPE = "BUILDING_CITY_HALL";
const MAX_CITY_SEARCH_CANDIDATES_PER_TILE = 128;
const MAX_CITY_SEARCH_OPTIONS_PER_TILE = 64;
const MAX_CITY_SEARCH_STATES = 250000;
const MAX_CLASS_SEARCH_CANDIDATES_PER_TILE = 24;

// Urban-district (quarter) shaping. Each urban tile forgoes the rural improvement it could
// otherwise hold, so it carries a flat opportunity cost; pairing two buildings into a quarter
// pays that cost once instead of twice, which drives the search to build a few strong quarters
// rather than sprawling single buildings across many tiles. Forming a quarter adds a bonus,
// and completing a (civ) unique quarter adds a much larger one.
const URBAN_TILE_COST = 5;
const RESOURCE_RURAL_COST = 6;
// Best-adjacency wins over clustering (user directive + checklist priority #2): keep only a small
// per-ring tie-breaker so that, all else equal, a closer tile is preferred, but a genuinely better
// adjacency tile a ring or two out still wins.
const DISTANCE_URBAN_COST = 0.75;
const QUARTER_FORMATION_BONUS = 2;
const UNIQUE_QUARTER_FORMATION_BONUS = 12;
// Civ 7 placement checklist: adjacency tiles are the city's best long-term tiles (specialists
// later amplify adjacency), so weight a building's adjacency potential above its flat base yield
// to make terrain-matching drive placement.
const ADJACENCY_EMPHASIS = 2.0;
// Warehouse buildings (Granary, Saw Pit, Brickyard, ...) gain no adjacency; their value is the
// rural-improvement boost. Penalise putting a lone warehouse on a prime-adjacency tile so those
// tiles are saved for adjacency buildings. Pairing a warehouse into a quarter is still fine.
const WAREHOUSE_PRIME_TILE_COST = 2;
// Wonders give adjacency to every building type, so they are best placed where many districts can
// surround them. Reward a wonder per buildable land neighbour that could become an adjacent district.
const WONDER_ANCHOR_BONUS = 1.25;
// Rural improvements should form yield clusters so warehouse bonuses matter (checklist #6): reward
// an improvement next to same-category improvements, and reward it when a matching warehouse is planned.
const IMPROVEMENT_CLUSTER_BONUS = 1.0;
const WAREHOUSE_IMPROVEMENT_SYNERGY = 2.0;
// Unique improvements are usually ageless and stay valuable across ages (checklist #7): save good
// rural tiles for them by boosting their fill priority.
const UNIQUE_IMPROVEMENT_BONUS = 8;

const RADIUS_FILL = { x: 0.08, y: 0.44, z: 0.72, w: 0.18 };
const CENTER_FILL = { x: 0.95, y: 0.78, z: 0.2, w: 0.68 };
const SELECTED_FILL = { x: 0.16, y: 0.82, z: 0.32, w: 0.62 };
const DOCK_TOGGLE_SIZE = "2.55rem";
const BORDER_STYLE = {
  style: "CultureBorder_CityState_Open",
  primaryColor: { x: 0.25, y: 0.72, z: 1, w: 0.9 },
  secondaryColor: { x: 1, y: 0.78, z: 0.18, w: 0.82 }
};

const YIELD_TACK_TYPES = [
  { yieldType: "YIELD_FOOD", tackType: "DMT_BUILDING_FOOD", label: "Food", weight: 1.3 },
  { yieldType: "YIELD_PRODUCTION", tackType: "DMT_BUILDING_PRODUCTION", label: "Production", weight: 1.3 },
  { yieldType: "YIELD_GOLD", tackType: "DMT_BUILDING_GOLD", label: "Gold", weight: 1.0 },
  { yieldType: "YIELD_SCIENCE", tackType: "DMT_BUILDING_SCIENCE", label: "Science", weight: 1.1 },
  { yieldType: "YIELD_CULTURE", tackType: "DMT_BUILDING_CULTURE", label: "Culture", weight: 1.1 },
  { yieldType: "YIELD_HAPPINESS", tackType: "DMT_BUILDING_HAPPINESS", label: "Happiness", weight: 0.9 },
  { yieldType: "YIELD_DIPLOMACY", tackType: "DMT_BUILDING_DIPLOMACY", label: "Influence", weight: 0.8 }
];

const CLASS_PRIORITY = {
  [ConstructibleClassType.WONDER]: 0,
  [ConstructibleClassType.BUILDING]: 0.1,
  [ConstructibleClassType.IMPROVEMENT]: 0.2
};

const STATE = {
  enabled: getStorageItem(STORAGE_ENABLED) === "1",
  initialized: false,
  root: null,
  toggle: null,
  statusEl: null,
  placeButton: null,
  forceButton: null,
  listEl: null,
  lastCoords: null,
  lastMapPointerAt: 0,
  selectedUnitCoords: null,
  pinnedCoords: null,
  lastCoordsAt: 0,
  radiusPlotIndexes: [],
  candidates: [],
  selected: [],
  analysisCacheKey: null,
  analysisCache: null,
  suppressDmtRefresh: false,
  refreshTimer: null,
  lastPinAt: 0,
  overlayGroup: null,
  overlayUnavailable: false,
  radiusOverlay: null,
  centerOverlay: null,
  selectedOverlay: null,
  borderOverlay: null,
  lastInputToggleAt: 0,
  lastPlaceAt: 0,
  dockRetryTimer: null,
  dockRetryCount: 0,
  dockObserver: null,
  dockWatchTimer: null,
  loadedAt: 0,
  plotPinHandlerActive: false
};

function safe(fn, fallback = null) {
  try {
    return fn();
  } catch (error) {
    console.warn("[" + MOD_ID + "]", error);
    return fallback;
  }
}

function log(message, ...details) {
  console.log("[" + MOD_ID + "] " + message, ...details);
}

function getStorageObject() {
  return null;
}

function getStorageItem(key) {
  const storage = getStorageObject();
  if (storage) return safe(() => storage.getItem(key), null);
  return Object.prototype.hasOwnProperty.call(MEMORY_STORAGE, key) ? MEMORY_STORAGE[key] : null;
}

function setStorageItem(key, value) {
  const storage = getStorageObject();
  if (storage) {
    safe(() => storage.setItem(key, String(value)));
    return;
  }
  MEMORY_STORAGE[key] = String(value);
}

const GAME_INFO_TABLE_ROWS_CACHE = new Map();
const SPECIFIC_TACK_ENTRIES_CACHE = new Map();
const MAX_SPECIFIC_TACK_ENTRIES = 256;

function getGameInfoTableRows(tableName) {
  if (GAME_INFO_TABLE_ROWS_CACHE.has(tableName)) return GAME_INFO_TABLE_ROWS_CACHE.get(tableName);

  const rows = safe(() => {
    const table = GameInfo?.[tableName];
    if (!table) return [];
    if (Array.isArray(table)) return table;
    if (typeof table.toArray === "function") return table.toArray();
    if (typeof table[Symbol.iterator] === "function") return Array.from(table);
    if (typeof table.values === "function") return Array.from(table.values());
    if (typeof table.forEach === "function") {
      const collected = [];
      table.forEach((value) => collected.push(value));
      return collected;
    }
    return Object.keys(table)
      .filter((key) => key !== "lookup" && key !== "toArray" && key !== "values" && key !== "forEach")
      .map((key) => table[key])
      .filter((value) => value && typeof value === "object");
  }, []);

  const normalizedRows = Array.isArray(rows) ? rows : [];
  GAME_INFO_TABLE_ROWS_CACHE.set(tableName, normalizedRows);
  return normalizedRows;
}

function normalizePlotCoords(value) {
  if (!value) return null;
  const x = Number(value.x ?? value.i ?? value.location?.x ?? value.location?.i);
  const y = Number(value.y ?? value.j ?? value.location?.y ?? value.location?.j);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function normalizeMapPlotCoords(value) {
  const location = normalizePlotCoords(value);
  if (!location || typeof GameplayMap === "undefined") return location;
  const index = safe(() => {
    if (GameplayMap.getIndexFromLocation) return GameplayMap.getIndexFromLocation(location);
    if (GameplayMap.getIndexFromXY) return GameplayMap.getIndexFromXY(location.x, location.y);
    return -1;
  }, -1);
  if (!Number.isFinite(index) || index < 0) return location;
  return normalizePlotCoords(safe(() => GameplayMap.getLocationFromIndex(index), null)) || location;
}

function isValidPlot(location) {
  if (!location || !Number.isFinite(location.x) || !Number.isFinite(location.y)) return false;
  return safe(() => {
    if (typeof GameplayMap === "undefined") return true;
    if (GameplayMap.isValidLocation) return GameplayMap.isValidLocation(location);
    const width = GameplayMap.getGridWidth?.();
    const height = GameplayMap.getGridHeight?.();
    if (Number.isFinite(width) && Number.isFinite(height)) {
      return location.x >= 0 && location.y >= 0 && location.x < width && location.y < height;
    }
    return true;
  }, false);
}

// The engine's PlotCursor holds the authoritative hovered plot (same coord used for unit
// selection); prefer it over DOM-pointer math, which can yield off-map screen pixels.
function getEngineHoverPlot() {
  const coords = safe(() => normalizePlotCoords(PlotCursor?.plotCursorCoords), null);
  return isValidPlot(coords) ? coords : null;
}

function plotKey(location) {
  return location ? String(location.x) + "," + String(location.y) : "";
}

function getGameContextCacheKey() {
  return [getLocalPlayerID(), getCurrentAgeType()].join("~");
}

function getOwnedTackScopeKey() {
  return [getLocalPlayerID(), getCurrentAgeType()].join("~");
}

function ownedTackKey(location, tackType) {
  return getOwnedTackScopeKey() + "|" + plotKey(location) + "|" + String(tackType || "");
}

function getOwnedTackLocationKey(registryKey) {
  const parts = String(registryKey || "").split("|");
  return parts.length >= 3 && parts[0] === getOwnedTackScopeKey() ? parts[1] : "";
}

function getOwnedTackTypeKey(registryKey) {
  const parts = String(registryKey || "").split("|");
  return parts.length >= 3 && parts[0] === getOwnedTackScopeKey() ? parts.slice(2).join("|") : "";
}

function getOwnedTackRegistry() {
  return safe(() => JSON.parse(getStorageItem(STORAGE_OWNED_TACKS) || "{}"), {}) || {};
}

function saveOwnedTackRegistry(registry) {
  setStorageItem(STORAGE_OWNED_TACKS, JSON.stringify(registry));
}

function isOwnedOptimizerTack(location, tackType) {
  if (!location || !tackType) return false;
  return Boolean(getOwnedTackRegistry()[ownedTackKey(location, tackType)]);
}

function isOptimizerAuthoredMapTack(location, mapTackData) {
  if (!mapTackData?.type) return false;
  return mapTackData.ownerModId === MOD_ID
    || mapTackData.optimizerModId === MOD_ID
    || mapTackData.sourceModId === MOD_ID
    || mapTackData.optimizerOwned === true
    || isOwnedOptimizerTack(location, mapTackData.type);
}

function pruneOwnedOptimizerTacksForLocations(locations) {
  const registry = getOwnedTackRegistry();
  const locationKeys = new Set(locations.map((location) => plotKey(location)).filter(Boolean));
  const existingTypesByLocationKey = new Map();
  for (const location of locations) {
    existingTypesByLocationKey.set(plotKey(location), new Set(getExistingDmtTacks(location).map((tack) => tack?.type).filter(Boolean)));
  }

  let changed = false;
  for (const key of Object.keys(registry)) {
    const locationKey = getOwnedTackLocationKey(key);
    if (!locationKeys.has(locationKey)) continue;
    const tackType = getOwnedTackTypeKey(key);
    if (!existingTypesByLocationKey.get(locationKey)?.has(tackType)) {
      delete registry[key];
      changed = true;
    }
  }
  if (changed) saveOwnedTackRegistry(registry);
}

function replaceOwnedOptimizerTacksForLocations(locations, selectedGroups) {
  const registry = getOwnedTackRegistry();
  const locationKeys = new Set(locations.map((location) => plotKey(location)).filter(Boolean));
  for (const key of Object.keys(registry)) {
    const locationKey = getOwnedTackLocationKey(key);
    if (locationKey && locationKeys.has(locationKey)) delete registry[key];
  }
  const stamp = Date.now();
  for (const group of selectedGroups) {
    for (const item of group.items) {
      registry[ownedTackKey(group.location, item.tackType)] = stamp;
    }
  }
  saveOwnedTackRegistry(registry);
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function formatLocation(location) {
  if (!location) return "--";
  return String(Math.round(location.x)) + ", " + String(Math.round(location.y));
}

function composeText(value, fallback = "") {
  if (!value) return fallback;
  return safe(() => (Locale?.compose ? Locale.compose(value) : value), value) || fallback;
}

function stripIconMarkup(text) {
  return String(text || "")
    .replace(/\{icon:[^}]+\}\s*/gi, "")
    .replace(/\[icon:[^\]]+\]\s*/gi, "")
    .trim();
}

function getTackLabel(tackType, fallback = tackType) {
  const generic = safe(() => MapTackGenerics.getGenericMapTack(tackType), null);
  if (generic?.name) return stripIconMarkup(composeText(generic.name, fallback));
  const constructible = safe(() => GameInfo.Constructibles.lookup(tackType), null);
  return stripIconMarkup(composeText(constructible?.Name, fallback));
}

function getActiveCenter() {
  return STATE.pinnedCoords || STATE.lastCoords;
}

function getPointerCoordsFromEvent(event) {
  if (!event) return null;
  const touch = event.touches?.[0] || event.changedTouches?.[0];
  if (touch) {
    return {
      x: Number(touch.clientX),
      y: Number(touch.clientY)
    };
  }

  const coordinatePairs = [
    ["clientX", "clientY"],
    ["pageX", "pageY"],
    ["x", "y"],
    ["offsetX", "offsetY"],
    ["layerX", "layerY"]
  ];

  for (const [xKey, yKey] of coordinatePairs) {
    const x = Number(event[xKey]);
    const y = Number(event[yKey]);
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  }

  const detailXRaw = event?.detail?.x ?? event?.detail?.pageX ?? event?.detail?.clientX ?? null;
  const detailYRaw = event?.detail?.y ?? event?.detail?.pageY ?? event?.detail?.clientY ?? null;
  const detailX = detailXRaw == null ? NaN : Number(detailXRaw);
  const detailY = detailYRaw == null ? NaN : Number(detailYRaw);
  if (Number.isFinite(detailX) && Number.isFinite(detailY)) return { x: detailX, y: detailY };

  const screenXRaw = event?.screenX ?? event?.detail?.screenX ?? null;
  const screenYRaw = event?.screenY ?? event?.detail?.screenY ?? null;
  const screenX = screenXRaw == null ? NaN : Number(screenXRaw);
  const screenY = screenYRaw == null ? NaN : Number(screenYRaw);
  if (Number.isFinite(screenX) && Number.isFinite(screenY)) {
    return {
      x: screenX,
      y: screenY
    };
  }

  return null;
}

function getPlotFromEventDetail(event = null) {
  const detail = event?.detail || {};
  const plot = normalizeMapPlotCoords(detail?.plotCoords || detail?.plotCoord || detail?.plot || detail?.location || detail?.tile || detail?.selectedTile || detail?.selectedLocation || null);
  if (plot) return plot;

  const detailCoords = normalizeMapPlotCoords(event?.detail?.x == null ? null : { x: event.detail.x, y: event?.detail?.y });
  if (detailCoords) return detailCoords;

  const topLevelLocation = normalizeMapPlotCoords(event?.location || event?.selectedLocation || event?.tile || null);
  if (topLevelLocation) return topLevelLocation;

  const location = normalizeMapPlotCoords(detail?.hoverLocation || detail?.selectedPlot || detail?.currentPlot || null);
  if (location) return location;

  const plotIndex = Number(detail?.plotIndex || detail?.plotId || detail?.index || event?.plotIndex);
  if (Number.isFinite(plotIndex)) {
    const indexedLocation = safe(() => GameplayMap?.getLocationFromIndex?.(plotIndex), null);
    if (indexedLocation) return normalizeMapPlotCoords(indexedLocation);
  }

  const pointer = getPointerCoordsFromEvent(event);
  if (pointer && typeof Camera !== "undefined") {
    const x = pointer.x;
    const y = pointer.y;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const coords = safe(() => Camera.pickPlotFromPoint(x, y), null);
      if (coords) return normalizeMapPlotCoords(coords);
    }
  }

  return null;
}


function getPointerPlot(event) {
  const directPlot = getPlotFromEventDetail(event);
  if (directPlot) return directPlot;

  const pointerCoords = getPointerCoordsFromEvent(event);
  if (!pointerCoords || typeof Camera === "undefined") return null;
  const x = pointerCoords.x;
  const y = pointerCoords.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return normalizePlotCoords(safe(() => Camera.pickPlotFromPoint(x, y), null));
}

function getLocalPlayerID() {
  return typeof GameContext !== "undefined" ? GameContext.localPlayerID : -1;
}

function getCurrentAgeType() {
  return safe(() => GameInfo.Ages.lookup(Game.age).AgeType, null);
}

function getUnlockRowsForConstructible(tackType) {
  return getGameInfoTableRows("ProgressionTreeNodeUnlocks")
    .filter((row) => row?.TargetType === tackType && (!row.TargetKind || row.TargetKind === "KIND_CONSTRUCTIBLE"))
    .filter((row) => {
      if (row.RequiredTraitType && !safe(() => TraitModifier.isTraitActive(row.RequiredTraitType), false)) return false;
      if (row.NotTraitType && safe(() => TraitModifier.isTraitActive(row.NotTraitType), false)) return false;
      return true;
    });
}

function getNodeState(nodeType) {
  const playerID = getLocalPlayerID();
  return safe(() => Game.ProgressionTrees.getNodeState(playerID, nodeType), null);
}

function getNodeDepthUnlocked(nodeType) {
  const playerID = getLocalPlayerID();
  return safe(() => Game.ProgressionTrees.getNodeDepthUnlocked?.(playerID, nodeType), null)
    ?? safe(() => Game.ProgressionTrees.getDepthUnlocked?.(playerID, nodeType), null)
    ?? safe(() => Game.ProgressionTrees.getNodeData?.(playerID, nodeType)?.depthUnlocked, null);
}

function hasProgressionStateApi() {
  return safe(() => typeof Game.ProgressionTrees.getNodeState === "function", false);
}

function isUnlockedNodeState(state) {
  if (state == null) return null;
  if (typeof ProgressionTreeNodeState !== "undefined") {
    return state === ProgressionTreeNodeState.NODE_STATE_UNLOCKED || state === ProgressionTreeNodeState.NODE_STATE_FULLY_UNLOCKED;
  }
  if (state === true) return true;
  if (typeof state === "string") return /UNLOCKED|FULLY_UNLOCKED/i.test(state);
  if (typeof state === "number") return state > 0;
  return false;
}

function isProgressionUnlockAvailable(row) {
  const requiredDepth = Number(row.UnlockDepth || 1);
  const depthUnlocked = getNodeDepthUnlocked(row.ProgressionTreeNodeType);
  if (Number.isFinite(depthUnlocked) && Number.isFinite(requiredDepth)) return depthUnlocked >= requiredDepth;

  if (!hasProgressionStateApi()) return true;

  const state = getNodeState(row.ProgressionTreeNodeType);
  const unlockedState = isUnlockedNodeState(state);
  if (unlockedState != null) return unlockedState;
  return false;
}

function isConstructibleUnlocked(tackType) {
  const unlockRows = getUnlockRowsForConstructible(tackType);
  if (unlockRows.length === 0) return true;
  return unlockRows.some((row) => isProgressionUnlockAvailable(row));
}

function isCityStateUniqueImprovementAvailable(tackType) {
  if (!safe(() => MapTackUtils.hasTag(tackType, "CITY_STATE_UNIQUE_IMPROVEMENT"), false)) return true;
  const improvement = safe(() => GameInfo.Improvements.lookup(tackType), null);
  if (!improvement?.TraitType) return false;
  return safe(() => TraitModifier.isTraitActive(improvement.TraitType), false) || improvement.TraitType === "TRAIT_LEADER_MINOR_CIV";
}

function getConstructibleDominantYieldType(tackType) {
  return safe(() => MapTackUtils.getConstructibleDominantYieldType(tackType), "YIELD_UNKNOWN") || "YIELD_UNKNOWN";
}

function getYieldWeight(yieldType) {
  return YIELD_TACK_TYPES.find((entry) => entry.yieldType === yieldType)?.weight || 1;
}

function getYieldLabel(yieldType) {
  const name = safe(() => GameInfo.Yields.lookup(yieldType)?.Name, null);
  return stripIconMarkup(composeText(name, String(yieldType || "").replace(/^YIELD_/, "")));
}

function hasBaseYieldRows(tackType) {
  return getGameInfoTableRows("Constructible_YieldChanges")
    .some((row) => row?.ConstructibleType === tackType && Number(row.YieldChange || 0) > 0)
    || getGameInfoTableRows("Improvement_YieldChanges")
      .some((row) => (row?.ImprovementType === tackType || row?.ConstructibleType === tackType) && Number(row.YieldChange || 0) > 0);
}

function getBaseYieldRowsForTack(tackType) {
  return getGameInfoTableRows("Constructible_YieldChanges")
    .filter((row) => row?.ConstructibleType === tackType)
    .concat(getGameInfoTableRows("Improvement_YieldChanges")
      .filter((row) => row?.ImprovementType === tackType || row?.ConstructibleType === tackType));
}

function getBaseYieldFallbackScore(tackType, yieldType) {
  let score = 0;
  let matchingAmount = 0;
  const totals = {};
  for (const row of getBaseYieldRowsForTack(tackType)) {
    const rowYieldType = row?.YieldType;
    const amount = Number(row?.YieldChange || 0);
    if (!rowYieldType || !Number.isFinite(amount) || amount === 0) continue;
    totals[rowYieldType] = (totals[rowYieldType] || 0) + amount;
    score += amount * getYieldWeight(rowYieldType);
    if (rowYieldType === yieldType) matchingAmount += amount;
  }
  return { score, matchingAmount, totals };
}

function getBaseYieldFallbackForDetails(tackType, yieldType, yieldDetails) {
  const reportedTotals = {};
  for (const yieldDetail of flattenYieldDetails(yieldDetails)) {
    const detailYieldType = yieldDetail?.type;
    const amount = Number(yieldDetail?.amount || 0);
    if (!detailYieldType || !Number.isFinite(amount) || amount === 0) continue;
    reportedTotals[detailYieldType] = (reportedTotals[detailYieldType] || 0) + amount;
  }

  const baseYieldScore = getBaseYieldFallbackScore(tackType, yieldType);
  let score = 0;
  let matchingAmount = 0;
  const totals = {};
  for (const [baseYieldType, baseAmountValue] of Object.entries(baseYieldScore.totals || {})) {
    const baseAmount = Number(baseAmountValue || 0);
    const reportedAmount = Number(reportedTotals[baseYieldType] || 0);
    let missingAmount = 0;
    if (baseAmount > 0) {
      missingAmount = Math.max(0, baseAmount - Math.max(0, reportedAmount));
    } else if (baseAmount < 0) {
      missingAmount = Math.min(0, baseAmount - Math.min(0, reportedAmount));
    }
    if (!Number.isFinite(missingAmount) || Math.abs(missingAmount) <= 0.0001) continue;
    totals[baseYieldType] = missingAmount;
    score += missingAmount * getYieldWeight(baseYieldType);
    if (baseYieldType === yieldType) matchingAmount += missingAmount;
  }
  return { score, matchingAmount, totals };
}

function withBaseYieldFallbackMetadata(tackType, yieldType, yieldDetails) {
  const resolvedYieldDetails = yieldDetails || {};
  const resolvedYieldType = yieldType || getConstructibleDominantYieldType(tackType);
  return {
    yieldDetails: resolvedYieldDetails,
    baseYieldFallback: getBaseYieldFallbackForDetails(tackType, resolvedYieldType, resolvedYieldDetails)
  };
}

function getCurrentPlanYieldDetailsWithFallback(location, tackType, yieldType, fallback = {}) {
  const yieldDetails = safe(() => MapTackYield.getYieldDetails(location.x, location.y, tackType), fallback || {});
  return withBaseYieldFallbackMetadata(tackType, yieldType, yieldDetails);
}

function hasYieldPotential(entry) {
  if (!entry?.tackType) return false;
  if (hasBaseYieldRows(entry.tackType)) return true;
  if (getConstructibleAdjacencyIds(entry.tackType).length > 0) return true;
  return entry.classType === ConstructibleClassType.WONDER;
}

function getAdjacentResourceCounts(location) {
  const counts = { all: 0, sea: 0, byClass: {} };
  const adjacentPlotDetails = safe(() => MapTackUtils.getAdjacentPlotDetails(location.x, location.y), []);
  for (const adjacent of adjacentPlotDetails) {
    const resourceType = adjacent?.details?.resource;
    if (!resourceType) continue;
    counts.all += 1;
    const terrainType = adjacent?.details?.terrain || "";
    if (terrainType === "TERRAIN_COAST" || terrainType === "TERRAIN_OCEAN" || terrainType === "TERRAIN_NAVIGABLE_RIVER") counts.sea += 1;
    const resourceClassType = safe(() => GameInfo.Resources.lookup(resourceType)?.ResourceClassType, null);
    if (resourceClassType) counts.byClass[resourceClassType] = (counts.byClass[resourceClassType] || 0) + 1;
  }
  return counts;
}

const CONSTRUCTIBLE_ADJACENCY_IDS_CACHE = new Map();
function getConstructibleAdjacencyIds(tackType) {
  if (CONSTRUCTIBLE_ADJACENCY_IDS_CACHE.has(tackType)) return CONSTRUCTIBLE_ADJACENCY_IDS_CACHE.get(tackType);
  const result = computeConstructibleAdjacencyIds(tackType);
  CONSTRUCTIBLE_ADJACENCY_IDS_CACHE.set(tackType, result);
  return result;
}

function computeConstructibleAdjacencyIds(tackType) {
  const ids = [];
  for (const row of getGameInfoTableRows("Constructible_Adjacencies")) {
    if (row?.ConstructibleType === tackType && row.YieldChangeId) ids.push(row.YieldChangeId);
  }
  for (const adjacency of safe(() => MapTackGenerics.getAdjacencyObjs(tackType), [])) {
    if (adjacency?.id) ids.push(adjacency.id);
  }

  const classType = safe(() => MapTackUtils.getConstructibleClassType(tackType), null);
  if (classType === ConstructibleClassType.BUILDING) {
    for (const row of getGameInfoTableRows("Constructible_WildcardAdjacencies")) {
      if (row?.ConstructibleClass && row.ConstructibleClass !== classType) continue;
      if (row?.ConstructibleTag && !safe(() => MapTackUtils.hasTag(tackType, row.ConstructibleTag), false)) continue;
      if (row?.CurrentAgeConstructiblesOnly && !safe(() => MapTackUtils.isCurrentAge(tackType), false)) continue;
      if (row?.YieldChangeId) ids.push(row.YieldChangeId);
    }
  }

  return [...new Set(ids)];
}

function hasReportedResourceAdjacency(yieldDetails) {
  const adjacencies = Array.isArray(yieldDetails?.adjacencies) ? yieldDetails.adjacencies : [];
  return adjacencies.some((entry) => {
    const text = stripIconMarkup(composeText(entry?.text, ""));
    return entry?.amount > 0 && /resource/i.test(text);
  });
}

function getResourceAdjacencyFallbackScore(location, tackType, yieldDetails) {
  if (hasReportedResourceAdjacency(yieldDetails)) return { score: 0, matchingAmount: 0 };

  const counts = getAdjacentResourceCounts(location);
  if (counts.all <= 0) return { score: 0, matchingAmount: 0 };

  let score = 0;
  let matchingAmount = 0;
  for (const adjacencyId of getConstructibleAdjacencyIds(tackType)) {
    const adjacencyDef = safe(() => GameInfo.Adjacency_YieldChanges.lookup(adjacencyId), null);
    if (!adjacencyDef?.YieldType) continue;

    let resourceCount = 0;
    if (adjacencyDef.AdjacentResource) resourceCount = counts.all;
    else if (adjacencyDef.AdjacentSeaResource) resourceCount = counts.sea || counts.all;
    else if (adjacencyDef.AdjacentResourceClass && adjacencyDef.AdjacentResourceClass !== "NO_RESOURCECLASS") {
      resourceCount = counts.byClass[adjacencyDef.AdjacentResourceClass] || 0;
    }

    const amount = resourceCount * Number(adjacencyDef.YieldChange || 0);
    if (amount <= 0) continue;
    matchingAmount += amount;
    score += amount * getYieldWeight(adjacencyDef.YieldType);
  }

  return { score, matchingAmount };
}

function countMatchingAdjacentPlots(adjacentPlotDetails, predicate) {
  let count = 0;
  for (const plot of adjacentPlotDetails) {
    const value = safe(() => predicate(plot), false);
    if (value === true) count += 1;
    else if (typeof value === "number" && value > 0) count += value;
  }
  return count;
}

// Replicates DMT's calculateAdjacencyYields for the STATIC adjacency types (terrain,
// river, navigable river, feature, feature class, biome, lake, natural wonder, resource)
// but WITHOUT the requiresActivation/isAdjacencyUnlocked gate. At game start almost no
// adjacencies are unlocked, so DMT reports ~0 — yet for PLANNING a max-yield city we
// must value a building's full adjacency potential (Monument by a mountain, Cothon by a
// navigable river, Academy by a resource). Dynamic constructible/district/quarter
// adjacency is intentionally excluded here; it is handled by getPlannedDistrictAdjacencyScore.
function getStaticAdjacencyPotentialDetails(location, tackType) {
  const adjacencyIds = getConstructibleAdjacencyIds(tackType);
  if (!adjacencyIds.length) return [];
  const adjacentPlotDetails = safe(() => MapTackUtils.getAdjacentPlotDetails(location.x, location.y), []);
  if (!adjacentPlotDetails.length) return [];
  const details = [];
  for (const adjacencyId of adjacencyIds) {
    const def = safe(() => GameInfo.Adjacency_YieldChanges.lookup(adjacencyId), null);
    if (!def?.YieldType) continue;
    const yieldChange = Number(def.YieldChange || 0);
    if (!yieldChange) continue;
    let count = 0;
    if (def.AdjacentBiome) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.biome === def.AdjacentBiome);
    if (def.AdjacentTerrain) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.terrain === def.AdjacentTerrain);
    if (def.AdjacentFeature) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.feature === def.AdjacentFeature);
    if (def.AdjacentFeatureClass) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => safe(() => MapTackUtils.getFeatureClassType(e?.details?.feature), null) === def.AdjacentFeatureClass);
    if (def.AdjacentLake) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.isLake);
    if (def.AdjacentNaturalWonder) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.isNaturalWonder);
    if (def.AdjacentRiver) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.isRiver);
    if (def.AdjacentNavigableRiver) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.terrain === "TERRAIN_NAVIGABLE_RIVER");
    if (def.AdjacentResource) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.resource != null);
    if (def.AdjacentSeaResource) count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => e?.details?.resource != null);
    if (def.AdjacentResourceClass && def.AdjacentResourceClass !== "NO_RESOURCECLASS") {
      count += countMatchingAdjacentPlots(adjacentPlotDetails, (e) => {
        const resource = e?.details?.resource;
        return resource ? safe(() => GameInfo.Resources.lookup(resource)?.ResourceClassType, null) === def.AdjacentResourceClass : false;
      });
    }
    if (count > 0) details.push({ type: def.YieldType, amount: count * yieldChange });
  }
  return details;
}

const STATIC_ADJACENCY_SCORE_CACHE = new Map();
function getStaticAdjacencyPotentialScore(location, tackType, yieldType) {
  const cacheKey = tackType + "@" + plotKey(location);
  let entry = STATIC_ADJACENCY_SCORE_CACHE.get(cacheKey);
  if (!entry) {
    let score = 0;
    const totals = {};
    for (const detail of getStaticAdjacencyPotentialDetails(location, tackType)) {
      const amount = Number(detail.amount || 0);
      if (!amount) continue;
      totals[detail.type] = (totals[detail.type] || 0) + amount;
      score += amount * getYieldWeight(detail.type);
    }
    entry = { score, totals };
    STATIC_ADJACENCY_SCORE_CACHE.set(cacheKey, entry);
  }
  const matchingAmount = yieldType ? Number(entry.totals[yieldType] || 0) : 0;
  return { score: entry.score, matchingAmount };
}

// The adjacency contribution for a tack on a tile: the greater of what DMT actually
// reports right now (unlocked adjacencies) and the full static potential (all adjacencies
// regardless of unlock state). Using max avoids double-counting when some are unlocked.
function isWarehouseTack(tackType) {
  return safe(() => MapTackUtils.hasTag(tackType, "WAREHOUSE"), false);
}

function isWonderConstructibleType(type) {
  return safe(() => MapTackUtils.getConstructibleClassType(type), null) === ConstructibleClassType.WONDER;
}

// Count the prime-adjacency features around a tile per the Civ 7 checklist: mountains and
// natural wonders (culture/happiness), coast and navigable rivers (food/gold), resources
// (science/production) and wonders (everything). Tiles with a high count should host
// adjacency buildings, not warehouses.
const PRIME_FEATURE_COUNT_CACHE = new Map();
function getPrimeAdjacencyFeatureCount(location) {
  const cacheKey = plotKey(location);
  if (PRIME_FEATURE_COUNT_CACHE.has(cacheKey)) return PRIME_FEATURE_COUNT_CACHE.get(cacheKey);
  let count = 0;
  for (const plot of safe(() => MapTackUtils.getAdjacentPlotDetails(location.x, location.y), [])) {
    const d = plot?.details;
    if (!d) continue;
    if (d.terrain === "TERRAIN_MOUNTAIN") count += 1;
    if (d.isNaturalWonder) count += 1;
    if (d.terrain === "TERRAIN_COAST") count += 1;
    if (d.terrain === "TERRAIN_NAVIGABLE_RIVER") count += 1;
    if (d.resource != null) count += 1;
    if (Array.isArray(d.constructibles) && d.constructibles.some(isWonderConstructibleType)) count += 1;
  }
  PRIME_FEATURE_COUNT_CACHE.set(cacheKey, count);
  return count;
}

const WATER_OR_IMPASSABLE_TERRAINS = new Set(["TERRAIN_OCEAN", "TERRAIN_COAST", "TERRAIN_NAVIGABLE_RIVER", "TERRAIN_MOUNTAIN"]);
const BUILDABLE_LAND_NEIGHBOR_CACHE = new Map();
function getBuildableLandNeighborCount(location) {
  const cacheKey = plotKey(location);
  if (BUILDABLE_LAND_NEIGHBOR_CACHE.has(cacheKey)) return BUILDABLE_LAND_NEIGHBOR_CACHE.get(cacheKey);
  let count = 0;
  for (const plot of safe(() => MapTackUtils.getAdjacentPlotDetails(location.x, location.y), [])) {
    const d = plot?.details;
    if (!d) continue;
    if (d.isNaturalWonder) continue;
    if (WATER_OR_IMPASSABLE_TERRAINS.has(d.terrain)) continue;
    count += 1;
  }
  BUILDABLE_LAND_NEIGHBOR_CACHE.set(cacheKey, count);
  return count;
}

// The warehouse "category" an improvement benefits from, by its dominant yield: food warehouses
// (Granary, Fishing Quay, ...) boost food improvements; production warehouses (Saw Pit,
// Brickyard, ...) boost production improvements.
function getImprovementYieldCategory(tackType) {
  const yieldType = getConstructibleDominantYieldType(tackType);
  if (yieldType === "YIELD_FOOD") return "FOOD";
  if (yieldType === "YIELD_PRODUCTION") return "PRODUCTION";
  return "OTHER";
}

function isUniqueImprovement(tackType) {
  if (safe(() => MapTackUtils.getConstructibleClassType(tackType), null) !== ConstructibleClassType.IMPROVEMENT) return false;
  const def = safe(() => GameInfo.Constructibles.lookup(tackType), null);
  if (def?.TraitType) return true;
  return safe(() => MapTackUtils.hasTag(tackType, "CITY_STATE_UNIQUE_IMPROVEMENT"), false);
}

function getAdjacencyContributionScore(location, tackType, yieldType, reportedAdjacencies) {
  // Warehouses do not benefit from adjacency in Civ 7.
  if (isWarehouseTack(tackType)) return 0;
  const reportedScore = scoreYieldDetails(reportedAdjacencies || [], {}, { yieldType }).score;
  const potential = getStaticAdjacencyPotentialScore(location, tackType, yieldType);
  return ADJACENCY_EMPHASIS * Math.max(0, potential.score - reportedScore);
}

// An improvement's real value is the yield of the rural tile it works (terrain +
// feature + resource). DMT's getYieldDetails and the Constructible_YieldChanges
// tables report ~0 for bare improvement tacks, so this is the only signal that
// makes farms/mines/camps worth placing.
function getTileIntrinsicYieldScore(location) {
  const plotIndex = getPlotIndex(location);
  if (plotIndex < 0) return { score: 0, matchingAmount: 0, totals: {} };
  const tileYields = getPlotYields(plotIndex, getLocalPlayerID());
  let score = 0;
  const totals = {};
  for (const [yieldType, amountValue] of Object.entries(tileYields)) {
    const amount = Number(amountValue || 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    totals[yieldType] = (totals[yieldType] || 0) + amount;
    score += amount * getYieldWeight(yieldType);
  }
  return { score, matchingAmount: 0, totals };
}

function getPlannedDistrictType(tackTypes, classTypes, isCenter) {
  if (isCenter) return "DISTRICT_CITY_CENTER";
  if (classTypes.includes(ConstructibleClassType.WONDER)) return "DISTRICT_WONDER";
  if (classTypes.includes(ConstructibleClassType.BUILDING)) return "DISTRICT_URBAN";
  if (classTypes.includes(ConstructibleClassType.IMPROVEMENT)) return "DISTRICT_RURAL";
  return "DISTRICT_WILDERNESS";
}

function getPlannedQuarterType(tackTypes) {
  return safe(() => MapTackUtils.getQuarterType(tackTypes), QuarterType.NO_QUARTER);
}

function getPlannedPlotDetailsByKey(center, selected) {
  const detailsByKey = new Map();
  detailsByKey.set(plotKey(center), {
    constructibles: [CITY_CENTER_TACK_TYPE],
    district: "DISTRICT_CITY_CENTER",
    quarterType: QuarterType.NO_QUARTER
  });

  for (const group of groupSelectedByPlot(selected)) {
    const key = plotKey(group.location);
    const tackTypes = group.items.map((item) => item.tackType);
    const classTypes = group.items.map((item) => item.classType);
    detailsByKey.set(key, {
      constructibles: tackTypes,
      district: getPlannedDistrictType(tackTypes, classTypes, key === plotKey(center)),
      quarterType: getPlannedQuarterType(tackTypes)
    });
  }

  return detailsByKey;
}

function getAdjacentPlannedPlotDetails(location, plannedDetailsByKey) {
  return safe(() => MapTackUtils.getAdjacentPlots(location.x, location.y), [])
    .map((adjacent) => {
      const adjacentLocation = normalizePlotCoords(adjacent?.plot);
      const details = adjacentLocation ? plannedDetailsByKey.get(plotKey(adjacentLocation)) : null;
      return details ? { direction: adjacent.direction, details } : null;
    })
    .filter(Boolean);
}

function countPlannedAdjacencyMatches(adjacencyDef, adjacentPlotDetails) {
  let count = 0;
  for (const adjacent of adjacentPlotDetails) {
    const details = adjacent?.details;
    if (!details) continue;
    if (adjacencyDef.AdjacentConstructible && details.constructibles?.includes(adjacencyDef.AdjacentConstructible)) count += 1;
    if (adjacencyDef.AdjacentConstructibleTag) {
      for (const constructible of details.constructibles || []) {
        if (safe(() => MapTackUtils.hasTag(constructible, adjacencyDef.AdjacentConstructibleTag), false)) count += 1;
      }
    }
    if (adjacencyDef.AdjacentDistrict && details.district === adjacencyDef.AdjacentDistrict) count += 1;
    if (adjacencyDef.AdjacentQuarter && details.quarterType != null && details.quarterType !== QuarterType.NO_QUARTER) count += 1;
    if (adjacencyDef.AdjacentUniqueQuarter && details.quarterType != null && details.quarterType !== QuarterType.NO_QUARTER && details.quarterType !== QuarterType.NORMAL_QUARTER) count += 1;
    if (adjacencyDef.AdjacentUniqueQuarterType && details.quarterType === QuarterType[adjacencyDef.AdjacentUniqueQuarterType]) count += 1;
  }
  return count;
}

function plannedWonderMatchesAdjacency(adjacencyDef, wonderCandidate) {
  if (adjacencyDef.AdjacentDistrict === "DISTRICT_WONDER") return true;
  if (adjacencyDef.AdjacentConstructible && adjacencyDef.AdjacentConstructible === wonderCandidate.tackType) return true;
  if (adjacencyDef.AdjacentConstructibleTag && safe(() => MapTackUtils.hasTag(wonderCandidate.tackType, adjacencyDef.AdjacentConstructibleTag), false)) return true;
  return false;
}

function getWonderAdjacencyBenefitForCandidate(wonderCandidate, candidate) {
  let score = 0;
  for (const adjacencyId of getConstructibleAdjacencyIds(candidate.tackType)) {
    const adjacencyDef = safe(() => GameInfo.Adjacency_YieldChanges.lookup(adjacencyId), null);
    if (!adjacencyDef?.YieldType || !plannedWonderMatchesAdjacency(adjacencyDef, wonderCandidate)) continue;
    const amount = Number(adjacencyDef.YieldChange || 0);
    if (amount <= 0) continue;
    score += amount * getYieldWeight(adjacencyDef.YieldType);
  }
  return score;
}

function getOutgoingWonderInfluenceScore(wonderCandidate, plotEntries) {
  if (wonderCandidate.classType !== ConstructibleClassType.WONDER) return 0;
  let score = 0;
  for (const entry of plotEntries) {
    if (entry.location === wonderCandidate.location || getPlotDistance(wonderCandidate.location, entry.location) !== 1) continue;
    const benefits = entry.candidates
      .filter((candidate) => candidate.tackType !== wonderCandidate.tackType)
      .map((candidate) => getWonderAdjacencyBenefitForCandidate(wonderCandidate, candidate))
      .filter((value) => value > 0)
      .sort((a, b) => b - a)
      .slice(0, MAX_TACKS_PER_PLOT);
    score += benefits.reduce((sum, value) => sum + value, 0);
  }
  return score;
}

function withOutgoingWonderInfluenceScores(plotEntries) {
  return plotEntries.map((entry) => ({
    ...entry,
    candidates: entry.candidates.map((candidate) => {
      const baseScore = candidate.baseScore ?? candidate.score;
      const outgoingWonderScore = getOutgoingWonderInfluenceScore(candidate, plotEntries);
      return {
        ...candidate,
        baseScore,
        outgoingWonderScore,
        score: baseScore + outgoingWonderScore
      };
    })
  }));
}

function getPlannedDistrictAdjacencyScore(candidate, plannedDetailsByKey) {
  const adjacentPlotDetails = getAdjacentPlannedPlotDetails(candidate.location, plannedDetailsByKey);
  if (!adjacentPlotDetails.length) return { score: 0, matchingAmount: 0 };

  let score = 0;
  let matchingAmount = 0;
  for (const adjacencyId of getConstructibleAdjacencyIds(candidate.tackType)) {
    const adjacencyDef = safe(() => GameInfo.Adjacency_YieldChanges.lookup(adjacencyId), null);
    if (!adjacencyDef?.YieldType) continue;
    const count = countPlannedAdjacencyMatches(adjacencyDef, adjacentPlotDetails);
    const amount = count * Number(adjacencyDef.YieldChange || 0);
    if (amount <= 0) continue;
    matchingAmount += amount;
    score += amount * getYieldWeight(adjacencyDef.YieldType);
  }

  return { score, matchingAmount };
}

function withPlannedDistrictScores(plotEntries, plannedDetailsByKey) {
  return plotEntries.map((entry) => ({
    ...entry,
    candidates: entry.candidates.map((candidate) => {
      const plannedAdjacencyScore = getPlannedDistrictAdjacencyScore(candidate, plannedDetailsByKey);
      const baseScore = candidate.baseScore ?? candidate.score;
      const outgoingWonderScore = candidate.outgoingWonderScore || 0;
      return {
        ...candidate,
        score: baseScore + outgoingWonderScore + plannedAdjacencyScore.score,
        matchingYieldAmount: candidate.matchingYieldAmount + plannedAdjacencyScore.matchingAmount,
        plannedDistrictScore: plannedAdjacencyScore.score
      };
    })
  }));
}

function isSameSelectedTackSet(a, b) {
  if (a.length !== b.length) return false;
  const left = a.map((item) => item.key + ":" + item.tackType).sort();
  const right = b.map((item) => item.key + ":" + item.tackType).sort();
  return left.every((value, index) => value === right[index]);
}

function compareCandidatesByYield(a, b) {
  return b.score - a.score || b.tieBreakScore - a.tieBreakScore || a.distance - b.distance || a.label.localeCompare(b.label);
}

function isSinglePlacementSpecificTack(candidate) {
  return [ConstructibleClassType.BUILDING, ConstructibleClassType.WONDER].includes(candidate.classType);
}

function getExcludedSpecificTacks() {
  const excluded = new Set(ExcludedItems || []);
  for (const building of getGameInfoTableRows("Buildings")) {
    if (!building?.TraitType) continue;
    if (!safe(() => TraitModifier.isTraitActive(building.TraitType), false) && building.TraitType !== "TRAIT_LEADER_MINOR_CIV") {
      excluded.add(building.ConstructibleType);
    }
  }
  for (const improvement of getGameInfoTableRows("Improvements")) {
    if (!improvement?.TraitType) continue;
    if (!safe(() => TraitModifier.isTraitActive(improvement.TraitType), false) && improvement.TraitType !== "TRAIT_LEADER_MINOR_CIV") {
      excluded.add(improvement.ConstructibleType);
    }
  }
  for (const wonder of getGameInfoTableRows("Wonders")) {
    if (!wonder?.TraitType) continue;
    if (!safe(() => TraitModifier.isTraitActive(wonder.TraitType), false) && wonder.TraitType !== "TRAIT_LEADER_MINOR_CIV") {
      excluded.add(wonder.ConstructibleType);
    }
  }
  for (const itemDef of getGameInfoTableRows("Constructibles")) {
    if (itemDef?.ConstructibleClass !== ConstructibleClassType.BUILDING) continue;
    const type = itemDef.ConstructibleType;
    // City-center buildings are planned separately on the center tile.
    if (safe(() => MapTackUtils.isCityCenter(type), false)) {
      excluded.add(type);
      continue;
    }
    // Walls / fortifications are "slotless" (tag IGNORE_DISTRICT_PLACEMENT_CAP). They
    // produce no yields, so they are noise for a yield optimizer — exclude them.
    if (safe(() => MapTackUtils.isSlotless(type), false)) {
      excluded.add(type);
    }
  }
  // The Palace belongs on the City Center tile, planned separately by planCityCenterTacks.
  // Exclude it from the radius pool so it never lands on an outer tile.
  excluded.add("BUILDING_PALACE");
  return excluded;
}

function isDmtChooserVisibleSpecificTack(itemDef) {
  if (!itemDef?.ConstructibleType) return false;
  if (itemDef.ConstructibleClass === ConstructibleClassType.IMPROVEMENT) {
    // The optimizer's requested scope includes real improvements, including common improvements.
    // DMT's per-tile validator still rejects terrain/resource-invalid improvement placements.
    return true;
  }
  return true;
}

function isDmtChooserVisibleForAge(itemDef, currentAge) {
  if (!itemDef?.Age || !currentAge || itemDef.Age === currentAge) return true;
  return itemDef.ConstructibleClass === ConstructibleClassType.BUILDING
    && safe(() => MapTackUtils.isAgeless(itemDef.ConstructibleType), false);
}

function isSpecificTackDefAvailable(itemDef, excluded, currentAge) {
  if (!itemDef?.ConstructibleType || excluded.has(itemDef.ConstructibleType)) return false;
  if (![ConstructibleClassType.BUILDING, ConstructibleClassType.WONDER, ConstructibleClassType.IMPROVEMENT].includes(itemDef.ConstructibleClass)) return false;
  if (!isDmtChooserVisibleSpecificTack(itemDef)) return false;
  if (itemDef.Discovery || itemDef.Archaeology) return false;
  if (!isDmtChooserVisibleForAge(itemDef, currentAge)) return false;
  if (!isCityStateUniqueImprovementAvailable(itemDef.ConstructibleType)) return false;
  return true;
}

function getSpecificTackEntryPriority(entry) {
  if (!entry?.tackType) return -9999;
  let priority = 0;
  const baseYield = getBaseYieldFallbackScore(entry.tackType, entry.yieldType).score;
  if (entry.classType === ConstructibleClassType.IMPROVEMENT) priority += 35;
  else if (entry.classType === ConstructibleClassType.BUILDING) priority += 28;
  else if (entry.classType === ConstructibleClassType.WONDER) priority += 18;
  priority += Math.max(0, baseYield) * 6;
  priority += getConstructibleAdjacencyIds(entry.tackType).length * 4;
  priority -= Math.max(0, Number(entry.cost || 0)) / 150;
  return priority;
}

function getTraitTypeForConstructible(itemDef) {
  // The Constructibles table does NOT have a TraitType field. Look it up in
  // the source table (Buildings, Improvements, or Wonders).
  const lookup = (table) => safe(() => GameInfo[table].lookup(itemDef.ConstructibleType), null);
  for (const table of ["Buildings", "Improvements", "Wonders"]) {
    const row = lookup(table);
    if (row?.TraitType) return row.TraitType;
  }
  return null;
}

function isTraitLockedTackAvailable(itemDef) {
  const traitType = getTraitTypeForConstructible(itemDef);
  if (!traitType) return true; // no trait lock → always available
  if (traitType === "TRAIT_LEADER_MINOR_CIV") return true;
  return safe(() => TraitModifier.isTraitActive(traitType), false);
}

function getSpecificTackEntries() {
  const cacheKey = getGameContextCacheKey();
  if (SPECIFIC_TACK_ENTRIES_CACHE.has(cacheKey)) return SPECIFIC_TACK_ENTRIES_CACHE.get(cacheKey);
  const excluded = getExcludedSpecificTacks();
  const currentAge = getCurrentAgeType();
  const entries = [];
  let ageFiltered = 0, excludedFiltered = 0, classFiltered = 0, yieldFiltered = 0;
  for (const itemDef of getGameInfoTableRows("Constructibles")) {
    if (!itemDef?.ConstructibleType) { classFiltered++; continue; }
    if (itemDef.Discovery || itemDef.Archaeology) { classFiltered++; continue; }
    if (excluded.has(itemDef.ConstructibleType)) {
      // The trait filter excluded this item. But it might be a civ-specific building
      // that IS available to the current player — validate it on a sample tile.
      if (!isTraitLockedTackAvailable(itemDef)) { excludedFiltered++; continue; }
    }
    if (!isCityStateUniqueImprovementAvailable(itemDef.ConstructibleType)) { excludedFiltered++; continue; }
    if (![ConstructibleClassType.BUILDING, ConstructibleClassType.WONDER, ConstructibleClassType.IMPROVEMENT].includes(itemDef.ConstructibleClass)) { classFiltered++; continue; }
    if (!isDmtChooserVisibleSpecificTack(itemDef)) { classFiltered++; continue; }
    if (!isDmtChooserVisibleForAge(itemDef, currentAge)) { ageFiltered++; continue; }
    const dominantYieldType = getConstructibleDominantYieldType(itemDef.ConstructibleType);
    const entry = {
      tackType: itemDef.ConstructibleType,
      label: getTackLabel(itemDef.ConstructibleType),
      classType: itemDef.ConstructibleClass,
      isGeneric: false,
      yieldType: dominantYieldType,
      weight: getYieldWeight(dominantYieldType),
      cost: Number(itemDef.Cost || 0)
    };
    if (hasYieldPotential(entry) || entry.classType === ConstructibleClassType.BUILDING || entry.classType === ConstructibleClassType.WONDER || entry.classType === ConstructibleClassType.IMPROVEMENT) {
      entries.push(entry);
    } else {
      yieldFiltered++;
    }
  }
  DIAG.totalRows = getGameInfoTableRows("Constructibles").length;
  DIAG.ageFiltered = ageFiltered;
  DIAG.excludedFiltered = excludedFiltered;
  DIAG.classFiltered = classFiltered;
  DIAG.yieldFiltered = yieldFiltered;
  const capped = entries
    .sort((a, b) => getSpecificTackEntryPriority(b) - getSpecificTackEntryPriority(a) || Number(a.cost || 0) - Number(b.cost || 0) || a.tackType.localeCompare(b.tackType))
    .slice(0, MAX_SPECIFIC_TACK_ENTRIES);
  DIAG.defsBldg = capped.filter((e) => e.classType === ConstructibleClassType.BUILDING).length;
  DIAG.defsWonder = capped.filter((e) => e.classType === ConstructibleClassType.WONDER).length;
  DIAG.defsImp = capped.filter((e) => e.classType === ConstructibleClassType.IMPROVEMENT).length;
  SPECIFIC_TACK_ENTRIES_CACHE.set(cacheKey, capped);
  return capped;
}

function isCityCenterBuildingType(type) {
  return type === "BUILDING_PALACE" || safe(() => MapTackUtils.isCityCenter(type), false);
}

// City-center buildings (the Palace and city-hall/warehouse buildings) belong on the
// City Center tile, not on the radius. They are excluded from getSpecificTackEntries,
// so gather them separately here for the dedicated center-tile plan.
function getCityCenterBuildingEntries() {
  const currentAge = getCurrentAgeType();
  const baseExcluded = new Set(ExcludedItems || []);
  const entries = [];
  const seen = new Set();
  for (const itemDef of getGameInfoTableRows("Constructibles")) {
    const type = itemDef?.ConstructibleType;
    if (!type || seen.has(type)) continue;
    if (itemDef.ConstructibleClass !== ConstructibleClassType.BUILDING) continue;
    if (!isCityCenterBuildingType(type)) continue;
    // The bare city-hall marker is redundant — the center tile is already the city center.
    if (type === CITY_CENTER_TACK_TYPE) continue;
    if (itemDef.Discovery || itemDef.Archaeology) continue;
    if (baseExcluded.has(type)) continue;
    if (!isTraitLockedTackAvailable(itemDef)) continue;
    if (!isDmtChooserVisibleForAge(itemDef, currentAge)) continue;
    seen.add(type);
    const dominantYieldType = getConstructibleDominantYieldType(type);
    entries.push({
      tackType: type,
      label: getTackLabel(type),
      classType: itemDef.ConstructibleClass,
      isGeneric: false,
      yieldType: dominantYieldType,
      weight: getYieldWeight(dominantYieldType),
      cost: Number(itemDef.Cost || 0)
    });
  }
  return entries;
}

// Plan the center tile with the Palace fixed first, then the best-scoring city-center
// buildings that DMT validates alongside it (up to MAX_TACKS_PER_PLOT).
function planCityCenterTacks(center) {
  if (!center) return [];
  const centerIndex = getPlotIndex(center);
  const ordered = getCityCenterBuildingEntries().sort((a, b) => {
    const ap = a.tackType === "BUILDING_PALACE" ? 1 : 0;
    const bp = b.tackType === "BUILDING_PALACE" ? 1 : 0;
    return bp - ap || getSpecificTackEntryPriority(b) - getSpecificTackEntryPriority(a) || a.tackType.localeCompare(b.tackType);
  });
  if (!ordered.length) return [];

  const chosen = [];
  const chosenTypes = [];
  for (const entry of ordered) {
    if (chosen.length >= MAX_TACKS_PER_PLOT) break;
    const trialTypes = chosenTypes.concat(entry.tackType);
    const existingTacks = chosen.map((c) => createBareDmtTack(center, c.tackType, c.classType));
    const valid = withTemporaryDmtTacks(center, existingTacks, () =>
      safe(() => MapTackValidator.isValid(center.x, center.y, entry.tackType, trialTypes), null));
    if (!valid || !valid.isValid || valid.preventPlacement) continue;
    chosen.push({
      index: centerIndex,
      location: center,
      key: plotKey(center),
      distance: 0,
      score: 0,
      baseScore: 0,
      tieBreakScore: 0,
      tackType: entry.tackType,
      label: entry.label,
      classType: entry.classType,
      isGeneric: false,
      yieldType: entry.yieldType,
      contextValid: false,
      yieldDetails: {}
    });
    chosenTypes.push(entry.tackType);
  }
  if (!chosen.length) return [];
  const scored = scoreCandidateSetCandidatesInTemporaryContext(center, chosen, false);
  // The center tile already IS the city center; plan exactly one capital marker (the
  // Palace) there. A second city-center building rendered as another palace icon, which
  // the user does not want, so keep only the Palace.
  return scored
    .filter((c) => c.tackType === "BUILDING_PALACE")
    .map((c) => ({ ...c, index: centerIndex, location: center, key: plotKey(center), distance: 0 }));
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

function getPlotDistance(a, b) {
  if (!a || !b || typeof GameplayMap === "undefined") return 99;
  const direct = safe(() => GameplayMap.getPlotDistance?.(a.x, a.y, b.x, b.y), null);
  if (Number.isFinite(direct)) return direct;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx + dy));
}

function getRadiusPlotIndexes(center) {
  if (!center || typeof GameplayMap === "undefined") return [];
  return safe(() => GameplayMap.getPlotIndicesInRadius(center.x, center.y, CITY_RADIUS) || [], []);
}

function getPlotYields(plotIndex, playerID) {
  const raw = safe(() => GameplayMap.getYields(plotIndex, playerID), []);
  if (!Array.isArray(raw)) return {};
  const yields = {};
  for (const row of raw) {
    if (!row) continue;
    const key = row.YieldType || row.yieldType || row.Type;
    const value = Number(row.Yield || row.amount || row.value || 0);
    if (key && Number.isFinite(value)) yields[key] = value;
  }
  return yields;
}

function isHidden(location) {
  if (!location || typeof GameplayMap === "undefined") return true;
  const state = safe(() => GameplayMap.getRevealedState(getLocalPlayerID(), location.x, location.y), null);
  return typeof RevealedStates !== "undefined" && state === RevealedStates.HIDDEN;
}

function isWater(location) {
  return safe(() => GameplayMap.isWater?.(location.x, location.y) || GameplayMap.hasWater?.(location.x, location.y) || false, false);
}

function isMountain(location) {
  return safe(() => GameplayMap.isMountain?.(location.x, location.y) || false, false);
}

function isForeignOwner(location) {
  const owner = safe(() => GameplayMap.getOwner?.(location.x, location.y), -1);
  const localID = getLocalPlayerID();
  return Number.isFinite(owner) && owner >= 0 && owner !== localID;
}

function hasResource(location) {
  return Boolean(safe(() => GameplayMap.getResourceType?.(location.x, location.y), null));
}

function hasNaturalWonder(location) {
  return Boolean(safe(() => GameplayMap.isNaturalWonder?.(location.x, location.y), false));
}

function flattenYieldDetails(value, output = []) {
  if (!value) return output;
  if (Array.isArray(value)) {
    for (const item of value) flattenYieldDetails(item, output);
    return output;
  }
  if (typeof value !== "object") return output;
  const type = value.type || value.YieldType || value.yieldType;
  const amount = Number(value.amount ?? value.Yield ?? value.value);
  if (type && Number.isFinite(amount)) output.push({ type, amount });
  for (const child of Object.values(value)) {
    if (child && typeof child === "object") flattenYieldDetails(child, output);
  }
  return output;
}

function scoreYieldDetails(yieldDetails, _fallbackYields, entry) {
  const detailYields = flattenYieldDetails(yieldDetails);
  let score = 0;
  let matchingAmount = 0;
  for (const yieldDetail of detailYields) {
    const amount = Number(yieldDetail.amount || 0);
    const weight = getYieldWeight(yieldDetail.type);
    score += amount * weight;
    if (yieldDetail.type === entry.yieldType) matchingAmount += amount;
  }
  return { score, matchingAmount };
}

function getExistingDmtTacks(location) {
  const existing = safe(() => MapTackStore.retrieveMapTacks(location.x, location.y), []);
  return Array.isArray(existing) ? existing : [];
}

function clearDmtPlotDetailsCache() {
  safe(() => {
    if (MapTackUtils.cachedPlotDetails) MapTackUtils.cachedPlotDetails = {};
  });
}

function getDmtStoreKey(location) {
  return safe(() => MapTackStore.getMapTackKey(location.x, location.y), String(location.x) + "-" + String(location.y));
}

function withTemporaryDmtTacks(location, mapTackList, fn) {
  const cacheMap = MapTackStore?.cacheMap;
  if (!location || !cacheMap) return fn();
  const key = getDmtStoreKey(location);
  const hadPrevious = Object.prototype.hasOwnProperty.call(cacheMap, key);
  const previous = cacheMap[key];
  if (mapTackList?.length) cacheMap[key] = mapTackList;
  else delete cacheMap[key];
  clearDmtPlotDetailsCache();
  try {
    return fn();
  } finally {
    if (hadPrevious) cacheMap[key] = previous;
    else delete cacheMap[key];
    clearDmtPlotDetailsCache();
  }
}

function createBareDmtTack(location, tackType, classType) {
  return {
    x: location.x,
    y: location.y,
    type: tackType,
    classType,
    validStatus: { isValid: true, preventPlacement: false, reasons: [] },
    yieldDetails: {}
  };
}

function withTemporaryDmtTackPlan(center, groups, fn) {
  const cacheMap = MapTackStore?.cacheMap;
  if (!cacheMap) return fn();
  const entries = [];
  if (center) {
    entries.push({
      key: getDmtStoreKey(center),
      mapTackList: [createBareDmtTack(center, CITY_CENTER_TACK_TYPE, ConstructibleClassType.BUILDING)]
    });
  }
  for (const group of groups) {
    entries.push({
      key: getDmtStoreKey(group.location),
      mapTackList: group.items.map((item) => createBareDmtTack(group.location, item.tackType, item.classType))
    });
  }

  const snapshots = new Map();
  for (const entry of entries) {
    if (snapshots.has(entry.key)) continue;
    snapshots.set(entry.key, {
      hadPrevious: Object.prototype.hasOwnProperty.call(cacheMap, entry.key),
      previous: cacheMap[entry.key]
    });
  }

  for (const entry of entries) {
    if (entry.mapTackList.length) cacheMap[entry.key] = entry.mapTackList;
    else delete cacheMap[entry.key];
  }
  clearDmtPlotDetailsCache();
  try {
    return fn();
  } finally {
    for (const [key, snapshot] of snapshots.entries()) {
      if (snapshot.hadPrevious) cacheMap[key] = snapshot.previous;
      else delete cacheMap[key];
    }
    clearDmtPlotDetailsCache();
  }
}

function validateTackInIsolation(location, tackType, newTackTypes = [tackType]) {
  return withTemporaryDmtTacks(location, [], () => safe(() => MapTackValidator.isValid(location.x, location.y, tackType, newTackTypes), null));
}

function getYieldDetailsInIsolation(location, tackType) {
  return withTemporaryDmtTacks(location, [], () => safe(() => MapTackYield.getYieldDetails(location.x, location.y, tackType), {}));
}

function evaluateTackForPlot(location, center, plotIndex, entry, fallbackYields, existingTacks) {
  const alreadyExists = existingTacks.some((tack) => tack?.type === entry.tackType);
  const validStatus = validateTackInIsolation(location, entry.tackType, [entry.tackType]);
  const isolationValid = validStatus && !validStatus.preventPlacement;
  // Buildings like libraries fail isolation validation because they need a district that
  // doesn't exist yet — but this is a PLANNING tool. Keep them as provisional candidates
  // with base-yield scores; the search phase's isCandidateSetValidInPlanContext will
  // validate properly with the full plan loaded.
  if (!isolationValid && !hasYieldPotential(entry)) return null;

  let yieldDetails, yieldScore, baseYieldFallback;
  if (isolationValid) {
    yieldDetails = getYieldDetailsInIsolation(location, entry.tackType);
    yieldScore = scoreYieldDetails(yieldDetails, fallbackYields, entry);
    baseYieldFallback = yieldScore.score === 0 ? getBaseYieldFallbackScore(entry.tackType, entry.yieldType) : { score: 0, matchingAmount: 0, totals: {} };
  } else {
    // Provisional score from base yield data — no DMT context available yet
    yieldDetails = {};
    const fallback = getBaseYieldFallbackScore(entry.tackType, entry.yieldType);
    yieldScore = { score: fallback.score, matchingAmount: fallback.matchingAmount };
    baseYieldFallback = { score: 0, matchingAmount: 0, totals: {} };
  }
  // Full adjacency potential (terrain/river/feature/resource/etc.), beyond whatever DMT
  // already reported as unlocked — this is what drives buildings onto high-adjacency tiles.
  const adjacencyScore = getAdjacencyContributionScore(location, entry.tackType, entry.yieldType, yieldDetails?.adjacencies);
  const totalYieldScore = yieldScore.score + baseYieldFallback.score + adjacencyScore;
  // Never discard candidates with yield potential — many Civ VII buildings only produce
  // yields in plan context (adjacent quarters, resources, terrain). Isolation evaluation
  // underestimates them. Give them a minimal entry score so they reach the search phase
  // where isCandidateSetValidInPlanContext validates and re-scores properly.
  // Isolation-valid improvements also stay alive even at zero DMT score: their real value
  // is the worked-tile yield, applied later by fillEmptyRuralTilesWithImprovements.
  const isImprovement = entry.classType === ConstructibleClassType.IMPROVEMENT;
  if (totalYieldScore <= 0 && !hasYieldPotential(entry) && !(isImprovement && isolationValid)) return null;
  const guaranteedScore = totalYieldScore > 0 ? totalYieldScore : 0.01 + getConstructibleAdjacencyIds(entry.tackType).length * 0.1;

  const distance = getPlotDistance(center, location);
  const centerFavor = Math.max(0, CITY_RADIUS - distance) * 0.18;
  const specificityBonus = entry.isGeneric ? -0.1 : 0.7;
  const classBonus = CLASS_PRIORITY[entry.classType] || 0;
  return {
    index: plotIndex,
    location,
    key: plotKey(location),
    distance,
    score: guaranteedScore,
    baseScore: totalYieldScore,
    tieBreakScore: centerFavor + specificityBonus + classBonus,
    matchingYieldAmount: yieldScore.matchingAmount + baseYieldFallback.matchingAmount,
    baseYieldFallback,
    alreadyExists,
    tackType: entry.tackType,
    label: entry.label,
    classType: entry.classType,
    isGeneric: entry.isGeneric,
    yieldType: entry.yieldType,
    useFallbackYield: entry.useFallbackYield,
    validStatus,
    contextValid: !isolationValid,
    yieldDetails
  };
}

function candidateSetScore(candidates) {
  return candidates.reduce((sum, candidate) => sum + candidate.score, 0);
}

function candidateSetTieBreakScore(candidates) {
  return candidates.reduce((sum, candidate) => sum + candidate.tieBreakScore, 0);
}

// Per-tile adjustment that shapes the plan into urban quarters (see URBAN_TILE_COST). Returns
// the quarter-formation bonus (large for a unique quarter) minus the flat opportunity cost of
// urbanizing the tile. Rural/empty tiles (no building or wonder) carry no cost. Summed across
// the whole plan this makes two-building quarters strictly better than the same two buildings
// spread onto two separate tiles, so the search consolidates instead of sprawling.
function getUrbanTileAdjustment(location, candidates) {
  if (!candidates.some((candidate) => isSinglePlacementSpecificTack(candidate))) return 0;
  const quarterType = getPlannedQuarterType(candidates.map((candidate) => candidate.tackType));
  let bonus = 0;
  if (quarterType != null && quarterType !== QuarterType.NO_QUARTER) {
    bonus = quarterType === QuarterType.NORMAL_QUARTER ? QUARTER_FORMATION_BONUS : UNIQUE_QUARTER_FORMATION_BONUS;
  }
  // Preserve strong rural tiles: urbanizing a resource tile forgoes its resource yields, so it
  // costs more. The optimizer should keep resource tiles rural and build districts on weaker tiles.
  const resourceCost = location && hasResource(location) ? RESOURCE_RURAL_COST : 0;
  // Urban districts grow outward from the City Center, so cluster them near it: every ring past
  // the first adjacent ring makes urbanizing a tile cost more. This keeps districts contiguous
  // with the center instead of scattered across the radius.
  const distance = Number(candidates[0]?.distance || 0);
  const distanceCost = DISTANCE_URBAN_COST * Math.max(0, distance - 1);
  // Don't waste a prime-adjacency tile on warehouse-only districts. If every building here is a
  // warehouse, charge for each prime feature this tile would squander; pairing a warehouse with a
  // real adjacency building (completing a quarter) avoids the penalty since that building uses it.
  const buildings = candidates.filter((candidate) => candidate.classType === ConstructibleClassType.BUILDING);
  const warehouseOnly = buildings.length > 0 && buildings.every((candidate) => isWarehouseTack(candidate.tackType));
  const warehouseCost = warehouseOnly && location ? WAREHOUSE_PRIME_TILE_COST * getPrimeAdjacencyFeatureCount(location) : 0;
  // Anchor wonders where many districts can grow around them (wonders boost every adjacent
  // building), so reward a wonder per buildable land neighbour.
  const hasWonder = candidates.some((candidate) => candidate.classType === ConstructibleClassType.WONDER);
  const wonderAnchorBonus = hasWonder && location ? WONDER_ANCHOR_BONUS * getBuildableLandNeighborCount(location) : 0;
  return bonus - URBAN_TILE_COST - resourceCost - distanceCost - warehouseCost + wonderAnchorBonus;
}

function getFullPlanUrbanAdjustment(selected) {
  return groupSelectedByPlot(selected).reduce((sum, group) => sum + getUrbanTileAdjustment(group.location, group.items), 0);
}

function isBetterCandidateSet(candidates, best) {
  if (!best.length) return candidates.length > 0;
  const score = candidateSetScore(candidates);
  const bestScore = candidateSetScore(best);
  if (score > bestScore + 0.0001) return true;
  if (score < bestScore - 0.0001) return false;
  return candidateSetTieBreakScore(candidates) > candidateSetTieBreakScore(best) + 0.0001;
}

function isCandidateSetValid(location, candidates) {
  if (!location || candidates.length === 0 || candidates.length > MAX_TACKS_PER_PLOT) return false;
  const tackTypes = candidates.map((candidate) => candidate.tackType);
  if (new Set(tackTypes).size !== tackTypes.length) return false;
  if (candidates.length > 1 && tackTypes.some((tackType) => safe(() => MapTackUtils.isFullTile(tackType), false))) return false;
  return withTemporaryDmtTacks(location, [], () => candidates.every((candidate) => {
    const validStatus = safe(() => MapTackValidator.isValid(location.x, location.y, candidate.tackType, tackTypes), null);
    return Boolean(validStatus && validStatus.isValid && !validStatus.preventPlacement);
  }));
}

function chooseBestCandidateSet(location, candidates, maxCount) {
  const sorted = candidates.slice().sort(compareCandidatesByYield);
  if (maxCount <= 0 || sorted.length === 0) return [];

  let best = [];

  for (let i = 0; i < sorted.length; i++) {
    const single = [sorted[i]];
    if (isBetterCandidateSet(single, best) && isCandidateSetValid(location, single)) {
      best = single;
    }
    if (maxCount < 2) continue;
    const nextScore = sorted[i + 1]?.score || 0;
    if (best.length && sorted[i].score + nextScore < candidateSetScore(best) - 0.0001) continue;
    for (let j = i + 1; j < sorted.length; j++) {
      const pairScore = sorted[i].score + sorted[j].score;
      if (best.length && pairScore < candidateSetScore(best) - 0.0001) break;
      const pair = [sorted[i], sorted[j]];
      if (isBetterCandidateSet(pair, best) && isCandidateSetValid(location, pair)) {
        best = pair;
        break;
      }
    }
  }

  return best;
}

function getPlotTackCandidates(location, center, plotIndex) {
  if (plotKey(location) === plotKey(center)) return [];
  if (isHidden(location) || isForeignOwner(location)) return [];

  const existingTacks = getExistingDmtTacks(location);
  const fallbackYields = getPlotYields(plotIndex, getLocalPlayerID());
  return getSpecificTackEntries()
    .map((entry) => evaluateTackForPlot(location, center, plotIndex, entry, fallbackYields, existingTacks))
    .filter(Boolean)
    .sort(compareCandidatesByYield);
}

function getCandidateSetKey(candidates) {
  return candidates.map((candidate) => candidate.tackType).sort().join("|");
}

function getCandidateSetCityUniqueTypes(candidates) {
  return candidates
    .filter((candidate) => isSinglePlacementSpecificTack(candidate))
    .map((candidate) => candidate.tackType);
}

function scoreCandidateSetCandidatesInTemporaryContext(location, candidates, includeSyntheticScores = true) {
  const temporaryTacks = candidates.map((candidate) => createBareDmtTack(location, candidate.tackType, candidate.classType));
  return withTemporaryDmtTacks(location, temporaryTacks, () => candidates.map((candidate) => {
    const yieldDetails = safe(() => MapTackYield.getYieldDetails(location.x, location.y, candidate.tackType), candidate.yieldDetails || {});
    const yieldScore = scoreYieldDetails(yieldDetails, {}, {
      yieldType: candidate.yieldType,
      useFallbackYield: false,
      weight: getYieldWeight(candidate.yieldType)
    });
    const baseYieldFallback = yieldScore.score === 0 ? getBaseYieldFallbackScore(candidate.tackType, candidate.yieldType) : { score: 0, matchingAmount: 0, totals: {} };
    const adjacencyScore = getAdjacencyContributionScore(location, candidate.tackType, candidate.yieldType, yieldDetails?.adjacencies);
    const contextScore = yieldScore.score + baseYieldFallback.score + adjacencyScore;
    return {
      ...candidate,
      score: contextScore + (includeSyntheticScores ? (candidate.outgoingWonderScore || 0) + (candidate.plannedDistrictScore || 0) : 0),
      baseScore: contextScore,
      matchingYieldAmount: yieldScore.matchingAmount + baseYieldFallback.matchingAmount,
      baseYieldFallback,
      yieldDetails
    };
  }));
}

function makeCandidateSetOption(location, candidates) {
  const scoredCandidates = scoreCandidateSetCandidatesInTemporaryContext(location, candidates);
  return {
    candidates: scoredCandidates,
    score: candidateSetScore(scoredCandidates) + getUrbanTileAdjustment(location, scoredCandidates),
    tieBreakScore: candidateSetTieBreakScore(scoredCandidates),
    cityUniqueTypes: getCandidateSetCityUniqueTypes(scoredCandidates),
    key: getCandidateSetKey(scoredCandidates)
  };
}

function compareCandidateSetOptions(a, b) {
  return b.score - a.score
    || a.candidates.length - b.candidates.length
    || b.tieBreakScore - a.tieBreakScore
    || a.key.localeCompare(b.key);
}

function isCandidateSetOptionWorthKeeping(option) {
  if (!option) return false;
  if (option.score > 0) return true;
  // Keep candidates that are valid buildings/wonders/improvements even with zero
  // isolation score — their yields come from adjacency and plan context which DMT
  // computes during re-scoring. Without this, improvements get killed pre-search.
  if (option.candidates.some((c) => c.classType && !c.isGeneric)) return true;
  return option.candidates.some((c) => (c.outgoingWonderScore || 0) > 0 || (c.plannedDistrictScore || 0) > 0 || c.contextValid);
}

function getCandidateSearchPool(candidates) {
  // Improvements are excluded from the main branch-and-bound search: they score ~0 in
  // DMT's isolation/context model and would only add O(n^2) option-generation cost while
  // never winning a tile. They are placed afterward by fillEmptyRuralTilesWithImprovements,
  // valued by worked-tile yield.
  const sortedCandidates = candidates
    .filter((candidate) => !candidate.isGeneric && candidate.classType !== ConstructibleClassType.IMPROVEMENT)
    .sort(compareCandidatesByYield);
  const pool = new Map();
  const addCandidate = (candidate) => {
    if (candidate?.tackType) pool.set(candidate.tackType, candidate);
  };

  for (const candidate of sortedCandidates.slice(0, MAX_CITY_SEARCH_CANDIDATES_PER_TILE)) addCandidate(candidate);
  for (const classType of [ConstructibleClassType.BUILDING, ConstructibleClassType.WONDER]) {
    for (const candidate of sortedCandidates
      .filter((item) => item.classType === classType)
      .slice(0, MAX_CLASS_SEARCH_CANDIDATES_PER_TILE)) {
      addCandidate(candidate);
    }
  }
  for (const candidate of sortedCandidates.filter((item) => (item.outgoingWonderScore || 0) > 0 || (item.plannedDistrictScore || 0) > 0)) {
    addCandidate(candidate);
  }
  // Always include context-dependent candidates — they may score well once the plan forms
  for (const candidate of sortedCandidates.filter((item) => item.contextValid)) {
    addCandidate(candidate);
  }

  return [...pool.values()].sort(compareCandidatesByYield);
}

// Always keep every single-building option so the global search can place ANY city-unique
// building on its best-adjacency tile. Without this, the per-tile option cap (filled by
// high-scoring pairs) drops the single-tack options for lower-scoring-but-useful buildings
// (Library/Market/Academy), so once stronger buildings are used elsewhere those tiles have
// no fallback and the buildings are never placed. The strongest quarter (pair) options are
// then kept on top up to the cap.
function finalizeSearchOptions(optionsByKey) {
  const all = [...optionsByKey.values()].sort(compareCandidateSetOptions);
  const singles = all.filter((option) => option.candidates.length <= 1);
  const pairs = all.filter((option) => option.candidates.length > 1);
  const pairBudget = Math.max(0, MAX_CITY_SEARCH_OPTIONS_PER_TILE - singles.length);
  // Re-sort best-first so options[0] is the true maximum (the branch-and-bound upper bound
  // relies on it). Keeping every single but appending only the top pairs would otherwise leave
  // a low-scoring single in front and make the upper bound underestimate, over-pruning.
  return singles.concat(pairs.slice(0, pairBudget)).sort(compareCandidateSetOptions);
}

function getTopCandidateSetOptions(location, candidates) {
  const sorted = getCandidateSearchPool(candidates);
  const optionsByKey = new Map();

  const addOption = (candidateSet) => {
    if (!candidateSet.length || !isCandidateSetValid(location, candidateSet)) return;
    const option = makeCandidateSetOption(location, candidateSet);
    if (!isCandidateSetOptionWorthKeeping(option)) return;
    const existing = optionsByKey.get(option.key);
    if (!existing || compareCandidateSetOptions(option, existing) < 0) optionsByKey.set(option.key, option);
  };

  for (let i = 0; i < sorted.length; i++) {
    addOption([sorted[i]]);
    for (let j = i + 1; j < sorted.length; j++) {
      addOption([sorted[i], sorted[j]]);
    }
  }

  return finalizeSearchOptions(optionsByKey);
}

function isCandidateSetValidInPlanContext(center, contextGroups, location, candidates) {
  const key = plotKey(location);
  const contextWithoutCurrent = contextGroups.filter((group) => plotKey(group.location) !== key);
  // If all candidates are contextValid (failed isolation validation but have yield potential),
  // skip validation here — they'll be validated properly in improveSelectedByFullPlanYield
  // once a plan forms. Without this, district-dependent buildings can never enter the search
  // because the first pass has empty context.
  if (contextWithoutCurrent.length === 0 && candidates.every((c) => c.contextValid)) return true;
  return withTemporaryDmtTackPlan(center, contextWithoutCurrent, () => isCandidateSetValid(location, candidates));
}

function scoreCandidateSetCandidatesInFullPlanContext(center, contextGroups, location, candidates) {
  const key = plotKey(location);
  const contextWithCandidate = contextGroups.filter((group) => plotKey(group.location) !== key);
  if (candidates.length) contextWithCandidate.push({ location, items: candidates });
  return withTemporaryDmtTackPlan(center, contextWithCandidate, () => scoreCandidateSetCandidatesInTemporaryContext(location, candidates, false));
}

function makeCandidateSetOptionInPlanContext(center, contextGroups, location, candidates) {
  const scoredCandidates = scoreCandidateSetCandidatesInFullPlanContext(center, contextGroups, location, candidates);
  return {
    candidates: scoredCandidates,
    score: candidateSetScore(scoredCandidates) + getUrbanTileAdjustment(location, scoredCandidates),
    tieBreakScore: candidateSetTieBreakScore(scoredCandidates),
    cityUniqueTypes: getCandidateSetCityUniqueTypes(scoredCandidates),
    key: getCandidateSetKey(scoredCandidates)
  };
}

function getTopCandidateSetOptionsInPlanContext(center, contextGroups, location, candidates) {
  const sorted = getCandidateSearchPool(candidates);
  const optionsByKey = new Map();

  const addOption = (candidateSet) => {
    if (!candidateSet.length || !isCandidateSetValidInPlanContext(center, contextGroups, location, candidateSet)) return;
    const option = makeCandidateSetOptionInPlanContext(center, contextGroups, location, candidateSet);
    if (!isCandidateSetOptionWorthKeeping(option)) return;
    const existing = optionsByKey.get(option.key);
    if (!existing || compareCandidateSetOptions(option, existing) < 0) optionsByKey.set(option.key, option);
  };

  for (let i = 0; i < sorted.length; i++) {
    addOption([sorted[i]]);
    for (let j = i + 1; j < sorted.length; j++) {
      addOption([sorted[i], sorted[j]]);
    }
  }

  return finalizeSearchOptions(optionsByKey);
}

function compareSelectedPlans(a, b) {
  return b.score - a.score
    || a.count - b.count
    || b.tieBreakScore - a.tieBreakScore;
}

function selectBestCityTacks(plotEntries, optionGetter = getTopCandidateSetOptions) {
  const searchEntries = plotEntries
    .map((entry) => ({
      location: entry.location,
      options: optionGetter(entry.location, entry.candidates)
    }))
    .filter((entry) => entry.options.length > 0)
    .sort((a, b) => b.options[0].score - a.options[0].score || b.options[0].tieBreakScore - a.options[0].tieBreakScore);

  const upperBounds = new Array(searchEntries.length + 1).fill(0);
  for (let i = searchEntries.length - 1; i >= 0; i--) {
    // Each tile can always be left empty (the search adds a score-0 option), so its best
    // possible contribution is never below 0 even when every building option is now net
    // negative after the urban-tile cost. Clamp so the bound stays a valid over-estimate.
    upperBounds[i] = upperBounds[i + 1] + Math.max(0, searchEntries[i].options[0].score);
  }

  let best = { items: [], score: 0, tieBreakScore: 0, count: 0 };
  let states = 0;
  const usedCityUniqueTypes = new Set();
  const selected = [];

  const considerCurrent = (score, tieBreakScore) => {
    const current = { items: selected.slice(), score, tieBreakScore, count: selected.length };
    if (compareSelectedPlans(current, best) < 0) best = current;
  };

  const search = (index, score, tieBreakScore) => {
    states += 1;
    if (states > MAX_CITY_SEARCH_STATES) return;
    if (score + upperBounds[index] < best.score - 0.0001) return;
    if (index >= searchEntries.length) {
      considerCurrent(score, tieBreakScore);
      return;
    }

    const entry = searchEntries[index];
    const options = entry.options.concat({ candidates: [], score: 0, tieBreakScore: 0, cityUniqueTypes: [], key: "" });
    for (const option of options) {
      if (option.cityUniqueTypes.some((type) => usedCityUniqueTypes.has(type))) continue;
      if (score + option.score + upperBounds[index + 1] < best.score - 0.0001) continue;

      for (const type of option.cityUniqueTypes) usedCityUniqueTypes.add(type);
      selected.push(...option.candidates);
      search(index + 1, score + option.score, tieBreakScore + option.tieBreakScore);
      selected.length -= option.candidates.length;
      for (const type of option.cityUniqueTypes) usedCityUniqueTypes.delete(type);
    }
  };

  search(0, 0, 0);
  return best.items.sort((a, b) => a.distance - b.distance || compareCandidatesByYield(a, b));
}

function keepHighestYieldSinglePlacementTacks(candidates) {
  const usedSinglePlacementTypes = new Set();
  return candidates
    .slice()
    .sort(compareCandidatesByYield)
    .filter((candidate) => {
      if (!isSinglePlacementSpecificTack(candidate)) return true;
      if (usedSinglePlacementTypes.has(candidate.tackType)) return false;
      usedSinglePlacementTypes.add(candidate.tackType);
      return true;
    });
}

function existingDmtTack(location, tackType) {
  const existing = safe(() => MapTackStore.retrieveMapTacks(location.x, location.y), []);
  return Array.isArray(existing) && existing.some((tack) => tack?.type === tackType);
}

function removeUnselectedExistingTacks(location, selectedTypes) {
  const existing = getExistingDmtTacks(location);
  let removed = 0;
  for (const tack of existing) {
    if (!tack?.type || selectedTypes.has(tack.type)) continue;
    safe(() => engine.trigger("RemoveMapTackRequest", tack));
    removed += 1;
  }
  return removed;
}

function groupSelectedByPlot(selected) {
  const groups = new Map();
  for (const item of selected) {
    const key = item.key;
    if (!groups.has(key)) groups.set(key, { location: item.location, items: [] });
    groups.get(key).items.push(item);
  }
  return [...groups.values()];
}

function getDmtTackStructForLocation(location) {
  const key = getDmtStoreKey(location);
  const structs = safe(() => MapTackStore.getCachedMapTackStructs([key]), null);
  if (Array.isArray(structs) && structs.length && Array.isArray(structs[0]?.mapTackList)) return structs[0];
  return {
    x: location.x,
    y: location.y,
    mapTackList: getExistingDmtTacks(location)
  };
}

function getAdjacentLocations(location) {
  return safe(() => MapTackUtils.getAdjacentPlots(location.x, location.y), [])
    .map((adjacent) => normalizePlotCoords(adjacent?.plot))
    .filter(Boolean);
}

function collectDmtRefreshLocations(locations) {
  const byKey = new Map();
  for (const location of locations) {
    if (!location) continue;
    byKey.set(plotKey(location), location);
    for (const adjacentLocation of getAdjacentLocations(location)) {
      byKey.set(plotKey(adjacentLocation), adjacentLocation);
    }
  }
  return [...byKey.values()];
}

function triggerDmtTackUiRefresh(locations) {
  const refreshLocations = collectDmtRefreshLocations(locations);
  if (!refreshLocations.length) return;
  const structs = refreshLocations.map((location) => getDmtTackStructForLocation(location));
  safe(() => engine.trigger("MapTackUIUpdated", structs));
  // DMT's change processor emits its own UI refresh from MapTackLoadedFromStore.
  // Direct MapTackUIUpdated can update the store but leave icons stale until a later
  // plot-change event, e.g. founding a city. Nudge DMT through its normal load path.
  safe(() => engine.trigger("MapTackLoadedFromStore"));
}

function updateDmtTackStore(location, mapTackList, triggerUi = true) {
  safe(() => MapTackStore.updateMapTacks(location.x, location.y, mapTackList));
  if (triggerUi) triggerDmtTackUiRefresh([location]);
}

function requestDmtTackRemoval(mapTackData) {
  if (!mapTackData?.type) return;
  safe(() => engine.trigger("RemoveMapTackRequest", mapTackData));
}

function requestDmtTackAddition(mapTackData) {
  if (!mapTackData?.type) return;
  safe(() => engine.trigger("AddMapTackRequest", mapTackData));
}

function canPreserveExistingTackWithSelection(_existingTack, _selectedMapTacks, _optimizerTackTypes) {
  // A selected tile should match the popup's optimizer-chosen best combo exactly.
  // Preserving unrelated/manual tacks here can leave a tile with a non-selected tack
  // and make the placed result differ from the highest-yield plan shown to the user.
  return false;
}

function isFinalMapTackListValid(location, mapTackList) {
  if (!mapTackList.length || mapTackList.length > MAX_TACKS_PER_PLOT) return false;
  const tackTypes = mapTackList.map((mapTackData) => mapTackData.type).filter(Boolean);
  if (new Set(tackTypes).size !== tackTypes.length) return false;
  if (tackTypes.length > 1 && tackTypes.some((tackType) => safe(() => MapTackUtils.isFullTile(tackType), false))) return false;
  const temporaryTacks = mapTackList.map((mapTackData) => ({
    x: location.x,
    y: location.y,
    type: mapTackData.type,
    classType: mapTackData.classType || safe(() => MapTackUtils.getConstructibleClassType(mapTackData.type), ConstructibleClassType.BUILDING),
    validStatus: mapTackData.validStatus || { isValid: true, preventPlacement: false, reasons: [] },
    ...withBaseYieldFallbackMetadata(mapTackData.type, getConstructibleDominantYieldType(mapTackData.type), mapTackData.yieldDetails || {})
  }));
  return withTemporaryDmtTacks(location, temporaryTacks, () => temporaryTacks.every((mapTackData) => {
    const validStatus = safe(() => MapTackValidator.isValid(location.x, location.y, mapTackData.type, []), null);
    return Boolean(validStatus && validStatus.isValid && !validStatus.preventPlacement);
  }));
}

function refreshFinalMapTackListInCurrentContext(location, mapTackList) {
  const tackTypes = mapTackList.map((mapTackData) => mapTackData.type).filter(Boolean);
  const temporaryTacks = mapTackList.map((mapTackData) => ({
    x: location.x,
    y: location.y,
    type: mapTackData.type,
    classType: mapTackData.classType || safe(() => MapTackUtils.getConstructibleClassType(mapTackData.type), ConstructibleClassType.BUILDING),
    validStatus: mapTackData.validStatus || { isValid: true, preventPlacement: false, reasons: [] },
    ...withBaseYieldFallbackMetadata(mapTackData.type, getConstructibleDominantYieldType(mapTackData.type), mapTackData.yieldDetails || {})
  }));

  return withTemporaryDmtTacks(location, temporaryTacks, () => temporaryTacks.map((mapTackData) => ({
    x: location.x,
    y: location.y,
    type: mapTackData.type,
    classType: mapTackData.classType,
    validStatus: safe(() => MapTackValidator.isValid(location.x, location.y, mapTackData.type, []), mapTackData.validStatus),
    ownerModId: mapTackData.ownerModId,
    optimizerModId: mapTackData.optimizerModId,
    sourceModId: mapTackData.sourceModId,
    optimizerOwned: mapTackData.optimizerOwned,
    optimizerBuildVersion: mapTackData.optimizerBuildVersion,
    ...getCurrentPlanYieldDetailsWithFallback(location, mapTackData.type, getConstructibleDominantYieldType(mapTackData.type), mapTackData.yieldDetails || {})
  })));
}

function replaceDmtTackGroup(location, existing, mapTackList, optimizerTackTypes, forceReplace = false) {
  const selectedTypes = new Set(mapTackList.map((mapTackData) => mapTackData.type));
  const preserved = [];
  const removed = [];

  for (const mapTackData of existing) {
    if (!mapTackData?.type) continue;
    if (selectedTypes.has(mapTackData.type)) continue;
    if (isOptimizerAuthoredMapTack(location, mapTackData) || (forceReplace && optimizerTackTypes.has(mapTackData.type))) removed.push(mapTackData);
    else if (canPreserveExistingTackWithSelection(mapTackData, mapTackList.concat(preserved), optimizerTackTypes)) preserved.push(mapTackData);
    else removed.push(mapTackData);
  }

  let finalMapTackList = mapTackList.concat(preserved).slice(0, MAX_TACKS_PER_PLOT);
  if (preserved.length && !isFinalMapTackListValid(location, finalMapTackList)) {
    removed.push(...preserved);
    preserved.length = 0;
    finalMapTackList = mapTackList;
  }
  finalMapTackList = refreshFinalMapTackListInCurrentContext(location, finalMapTackList);
  const existingTypes = new Set(existing.map((mapTackData) => mapTackData?.type).filter(Boolean));

  for (const mapTackData of removed) requestDmtTackRemoval(mapTackData);
  for (const mapTackData of mapTackList) {
    if (!existingTypes.has(mapTackData.type)) requestDmtTackAddition(mapTackData);
  }

  updateDmtTackStore(location, finalMapTackList, false);
  return { finalMapTackList, removed, preserved };
}

function removeCityCenterPlanningTack(location, triggerUi = true) {
  const existing = getExistingDmtTacks(location);
  const removed = existing.filter((tack) => tack?.type === CITY_CENTER_TACK_TYPE);
  const remaining = existing.filter((tack) => tack?.type !== CITY_CENTER_TACK_TYPE);
  if (removed.length === 0) return 0;
  // Inject coordinates so DMT can locate the tack even if the stored entry lacked x/y.
  for (const mapTackData of removed) requestDmtTackRemoval({ ...mapTackData, x: location.x, y: location.y });
  updateDmtTackStore(location, remaining, triggerUi);
  safe(() => engine.trigger("CityCenterMapTackUpdated"));
  return removed.length;
}

// Scan the ENTIRE DMT store for leftover city-center (city-hall) tacks and remove them,
// wherever they are. Older builds placed a city-center marker tack; after re-pinning a new
// center those markers can sit on tiles outside the current radius, so a radius-only cleanup
// misses them and they linger on the map. The center tile itself is the real city center, so
// a city-hall map tack is never wanted anywhere.
function removeAllCityCenterPlanningTacksFromStore(triggerUi = true) {
  const cacheMap = MapTackStore?.cacheMap;
  if (!cacheMap) return 0;
  let removedTotal = 0;
  for (const key of Object.keys(cacheMap)) {
    const list = cacheMap[key];
    if (!Array.isArray(list) || !list.some((tack) => tack?.type === CITY_CENTER_TACK_TYPE)) continue;
    // DMT keys the store by "x-y"; derive the location from the key so this works even when
    // the stored tack entry itself is missing x/y fields.
    const [x, y] = String(key).split("-").map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    removedTotal += removeCityCenterPlanningTack({ x, y }, triggerUi);
  }
  // Force DMT to rebuild every icon from the (now-clean) cache. This also clears a stale
  // city-center pin whose icon lingered even though its store entry was already gone.
  if (triggerUi) safe(() => engine.trigger("MapTackLoadedFromStore"));
  return removedTotal;
}

function getValidStatusForNewTackSet(location, tackType, tackTypes) {
  return withTemporaryDmtTacks(location, [], () => safe(() => MapTackValidator.isValid(location.x, location.y, tackType, tackTypes), null));
}

function isCandidateSetValidInCurrentDmtContext(location, candidates) {
  if (!location || candidates.length === 0 || candidates.length > MAX_TACKS_PER_PLOT) return false;
  const tackTypes = candidates.map((candidate) => candidate.tackType);
  if (new Set(tackTypes).size !== tackTypes.length) return false;
  if (candidates.length > 1 && tackTypes.some((tackType) => safe(() => MapTackUtils.isFullTile(tackType), false))) return false;
  return candidates.every((candidate) => {
    const validStatus = getValidStatusForNewTackSet(location, candidate.tackType, tackTypes);
    return Boolean(validStatus && validStatus.isValid && !validStatus.preventPlacement);
  });
}

function createDmtTackFromCurrentPlan(location, item, tackTypes) {
  const validStatus = getValidStatusForNewTackSet(location, item.tackType, tackTypes);
  if (!validStatus || validStatus.preventPlacement || !validStatus.isValid) return null;
  return {
    x: location.x,
    y: location.y,
    type: item.tackType,
    classType: item.classType,
    validStatus,
    ownerModId: MOD_ID,
    optimizerModId: MOD_ID,
    sourceModId: MOD_ID,
    optimizerOwned: true,
    optimizerBuildVersion: BUILD_VERSION,
    ...getCurrentPlanYieldDetailsWithFallback(location, item.tackType, item.yieldType, {})
  };
}

function buildDmtTackGroupInCurrentPlan(location, items) {
  const tackTypes = items.map((item) => item.tackType);
  if (!isCandidateSetValidInCurrentDmtContext(location, items)) {
    return { mapTackList: [], skipped: items.length };
  }

  const mapTackList = [];
  let skipped = 0;
  for (const item of items) {
    const mapTackData = createDmtTackFromCurrentPlan(location, item, tackTypes);
    if (mapTackData) mapTackList.push(mapTackData);
    else skipped += 1;
  }
  return { mapTackList, skipped };
}

function createDmtTack(location, tackType, replacementMode = false) {
  const newTackTypes = replacementMode ? [] : [tackType];
  const validStatus = safe(() => MapTackValidator.isValid(location.x, location.y, tackType, newTackTypes), { isValid: true, preventPlacement: false, reasons: [] });
  const yieldDetails = validStatus?.preventPlacement ? {} : safe(() => MapTackYield.getYieldDetails(location.x, location.y, tackType), {});
  return {
    x: location.x,
    y: location.y,
    type: tackType,
    classType: safe(() => MapTackUtils.getConstructibleClassType(tackType), "BUILDING"),
    validStatus,
    yieldDetails
  };
}

function placeDmtTack(location, tackType, replacementMode = false) {
  if (existingDmtTack(location, tackType)) return "existing";
  const mapTackData = createDmtTack(location, tackType, replacementMode);
  if (mapTackData.validStatus?.preventPlacement || !mapTackData.validStatus?.isValid) return "skipped";
  safe(() => engine.trigger("AddMapTackRequest", mapTackData));
  return "placed";
}

function ensureStyle() {
  // Civ VII UI runtime can throw WorldUI ReferenceError when dynamically appended CSS is parsed from this UIScript.
  // Keep controls functional and rely on existing Civ UI styling instead.
}

function applyStyles(element, styles) {
  if (!element || !element.style) return;
  for (const [key, value] of Object.entries(styles)) element.style[key] = value;
}

function applyButtonReadyStyle(button) {
  if (!button) return;
  applyStyles(button, { opacity: button.getAttribute("aria-disabled") === "true" ? "0.55" : "1" });
}

function isPlannerUiTarget(target) {
  return Boolean(target && (STATE.root?.contains?.(target) || STATE.toggle?.contains?.(target)));
}

function applyUiEnabledStyle(rootOverride = null, buttonOverride = null) {
  const root = rootOverride || STATE.root;
  if (!root) return;
  const button = buttonOverride || STATE.toggle || root.querySelector?.("#bmt-toggle");
  if (button) {
    applyStyles(button, {
      color: STATE.enabled ? "#9dffca" : "#f8d887",
      borderColor: STATE.enabled ? "rgba(157, 255, 202, 0.88)" : "rgba(220, 198, 130, 0.9)"
    });
  }
  const panel = root.querySelector?.("#bmt-panel");
  if (panel) applyStyles(panel, { display: STATE.enabled ? "block" : "none" });
  applyButtonReadyStyle(STATE.placeButton);
  applyButtonReadyStyle(STATE.forceButton);
}

function applyPlannerUiStyles(parts) {
  const { root, toggle, toggleButton, panel, title, titleText, titleKey, status, controls, placeButton, forceButton, list } = parts;
  applyStyles(root, {
    position: "absolute",
    right: "1.4rem",
    top: "8.4rem",
    zIndex: "9998",
    width: "23rem",
    color: "#f0ead6",
    pointerEvents: "none"
  });
  applyStyles(toggle, {
    pointerEvents: "auto",
    marginBottom: "0.15rem",
    width: DOCK_TOGGLE_SIZE,
    height: DOCK_TOGGLE_SIZE,
    minWidth: DOCK_TOGGLE_SIZE,
    minHeight: DOCK_TOGGLE_SIZE,
    borderRadius: "999px"
  })
  applyStyles(toggleButton, {
    width: DOCK_TOGGLE_SIZE,
    height: DOCK_TOGGLE_SIZE,
    minWidth: DOCK_TOGGLE_SIZE,
    minHeight: DOCK_TOGGLE_SIZE,
    borderRadius: "999px",
    border: "0.08rem solid rgba(220, 198, 130, 0.9)",
    background: "linear-gradient(180deg, #1f2c33, #0c1113)",
    color: "#f8d887",
    fontWeight: "700"
  });
  applyStyles(panel, {
    pointerEvents: "auto",
    border: "0.08rem solid rgba(229, 193, 109, 0.44)",
    borderRadius: "0.7rem",
    background: "rgba(16, 24, 31, 0.88)",
    boxShadow: "0 0.45rem 1.2rem rgba(0, 0, 0, 0.5)",
    padding: "0.5rem"
  });
  applyStyles(title, { margin: "0 0 0.35rem" });
  applyStyles(titleText, { fontWeight: "700", display: "inline-block", width: "70%" });
  applyStyles(titleKey, { color: "#93c9ff", fontSize: "0.72rem", display: "inline-block", textAlign: "right", width: "28%" });
  applyStyles(status, { color: "#cad8e4", fontSize: "0.78rem", minHeight: "1rem", marginBottom: "0.38rem" });
  applyStyles(controls, { marginBottom: "0.4rem" });
  const sharedButtonStyles = {
    minWidth: "7.8rem",
    border: "0.06rem solid rgba(157, 255, 202, 0.7)",
    borderRadius: "0.28rem",
    background: "rgba(19, 76, 50, 0.9)",
    color: "#ecfff4",
    padding: "0.24rem 0.44rem",
    fontSize: "0.76rem",
    fontWeight: "700"
  };
  applyStyles(placeButton, sharedButtonStyles);
  applyStyles(forceButton, Object.assign({}, sharedButtonStyles, {
    marginLeft: "0.35rem",
    background: "rgba(91, 51, 26, 0.92)",
    borderColor: "rgba(255, 194, 117, 0.72)"
  }));
  applyStyles(list, { listStyle: "none", margin: "0", padding: "0", maxHeight: "12rem", overflowY: "auto" });
  applyUiEnabledStyle(root, toggleButton);
}

function applyPlannerAttachmentStyles(root, docked) {
  if (!root) return;
  const panel = root.querySelector?.("#bmt-panel");
  const toggle = root.querySelector?.("#bmt-toggle");
  const icon = root.querySelector?.(".ssb__button-icon.bmt");
  if (docked) {
    applyStyles(root, { position: "relative", right: "auto", top: "auto", zIndex: "9998", width: "2.7rem", height: "2.7rem", color: "#f0ead6", pointerEvents: "auto", display: "inline-block", verticalAlign: "top", margin: "0", padding: "0" });
    applyStyles(toggle, { width: "2.55rem", height: "2.55rem", minWidth: "2.55rem", minHeight: "2.55rem", margin: "0", padding: "0", display: "block", position: "relative", pointerEvents: "auto", border: "none", background: "transparent" });
    applyStyles(icon, { position: "absolute", left: "0", top: "0", width: "2.55rem", height: "2.55rem", color: "#f8d887", fontWeight: "800", fontSize: "0.62rem", textAlign: "center", lineHeight: "normal", pointerEvents: "none", display: "flex", alignItems: "center", justifyContent: "center" });
    applyStyles(panel, { position: "absolute", top: "3.05rem", left: "0", width: "23rem", zIndex: "9999" });
    root.dataset.docked = "true";
    return;
  }
  applyStyles(root, { position: "absolute", right: "1.4rem", top: "8.4rem", zIndex: "9998", width: "23rem", height: "auto", color: "#f0ead6", pointerEvents: "none", display: "block" });
  applyStyles(toggle, { marginBottom: "0.15rem" });
  applyStyles(panel, { position: "static", top: "auto", left: "auto", right: "auto", width: "auto", zIndex: "auto" });
  root.dataset.docked = "false";
}


function getDockSlot() {
  return document.getElementById(DOCK_SLOT_ID);
}

function isAttachedToCurrentDock() {
  const dockSlot = getDockSlot();
  return Boolean(STATE.root && dockSlot && STATE.root.isConnected && STATE.root.parentElement === dockSlot);
}

function scheduleDockAttach() {
  if (STATE.dockRetryTimer != null || STATE.dockRetryCount >= 60 || isAttachedToCurrentDock()) return;
  STATE.dockRetryTimer = setTimeout(() => {
    STATE.dockRetryTimer = null;
    STATE.dockRetryCount += 1;
    tryAttachToDock();
    if (!isAttachedToCurrentDock()) scheduleDockAttach();
  }, 500);
}

function attachPlannerRoot(root) {
  const dockSlot = getDockSlot();
  if (dockSlot) {
    dockSlot.appendChild(root);
    applyPlannerAttachmentStyles(root, true);
    return true;
  }
  document.body.appendChild(root);
  applyPlannerAttachmentStyles(root, false);
  scheduleDockAttach();
  return false;
}

function tryAttachToDock() {
  if (!STATE.root) return;
  const dockSlot = getDockSlot();
  if (dockSlot) {
    if (STATE.root.parentElement !== dockSlot) dockSlot.appendChild(STATE.root);
    STATE.dockRetryCount = 0;
    applyPlannerAttachmentStyles(STATE.root, true);
    return;
  }
  if (!STATE.root.parentElement) document.body.appendChild(STATE.root);
  applyPlannerAttachmentStyles(STATE.root, false);
}

function observeDockSlot() {
  if (STATE.dockObserver || typeof MutationObserver === "undefined") return;
  STATE.dockObserver = new MutationObserver(() => tryAttachToDock());
  safe(() => STATE.dockObserver.observe(document.body, { childList: true, subtree: true }));
  if (STATE.dockWatchTimer == null) {
    STATE.dockWatchTimer = setInterval(() => tryAttachToDock(), 2500);
  }
}

function cancelDockAttach() {
  if (STATE.dockRetryTimer != null) {
    clearTimeout(STATE.dockRetryTimer);
    STATE.dockRetryTimer = null;
  }
  if (STATE.dockWatchTimer != null) {
    clearInterval(STATE.dockWatchTimer);
    STATE.dockWatchTimer = null;
  }
  safe(() => STATE.dockObserver?.disconnect());
  STATE.dockObserver = null;
}

function styleListRow(row, rank, meta) {
  applyStyles(row, {
    position: "relative",
    padding: "0.2rem 0 0.2rem 1.55rem",
    borderTop: "0.05rem solid rgba(255, 255, 255, 0.08)",
    fontSize: "0.76rem"
  });
  applyStyles(rank, {
    width: "1.2rem",
    height: "1.2rem",
    borderRadius: "999px",
    display: "block",
    lineHeight: "1.2rem",
    textAlign: "center",
    position: "absolute",
    left: "0",
    top: "0.2rem",
    background: "#f4d57b",
    color: "#201d13",
    fontWeight: "700"
  });
  applyStyles(meta, { color: "#cad7e1", whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: "1.08" });
}

function ensureOverlay() {
  if (STATE.overlayGroup || typeof WorldUI === "undefined") return;
  STATE.overlayUnavailable = false;
  STATE.overlayGroup = WorldUI.createOverlayGroup("BigWestsMapTackOptimizerOverlay", 1);
  STATE.radiusOverlay = STATE.overlayGroup?.addPlotOverlay();
  STATE.centerOverlay = STATE.overlayGroup?.addPlotOverlay();
  STATE.selectedOverlay = STATE.overlayGroup?.addPlotOverlay();
  STATE.borderOverlay = STATE.overlayGroup?.addBorderOverlay(BORDER_STYLE);
}

function updateBorderThickness(cameraState = null) {
  const zoomLevel = safe(() => cameraState?.zoomLevel ?? Camera?.zoomLevel, 1) || 1;
  safe(() => STATE.borderOverlay?.setThicknessScale(Math.max(0.55, zoomLevel * 1.12)));
}

function clearOverlay() {
  safe(() => STATE.overlayGroup?.clearAll());
  safe(() => STATE.radiusOverlay?.clear());
  safe(() => STATE.centerOverlay?.clear());
  safe(() => STATE.selectedOverlay?.clear());
  safe(() => STATE.borderOverlay?.clear());
}

function drawOverlay(center, radiusPlotIndexes, selected) {
  safe(() => ensureOverlay());
  if (!STATE.overlayGroup || !STATE.radiusOverlay || !STATE.centerOverlay || !STATE.borderOverlay) return;
  clearOverlay();
  updateBorderThickness();

  const centerIndex = getPlotIndex(center);
  const radiusWithoutCenter = radiusPlotIndexes.filter((index) => index !== centerIndex);
  const selectedIndexes = [...new Set(selected.map((item) => item.index).filter((index) => index !== centerIndex))];

  safe(() => {
    if (radiusWithoutCenter.length) STATE.radiusOverlay?.addPlots(radiusWithoutCenter, { fillColor: RADIUS_FILL });
    if (centerIndex >= 0) STATE.centerOverlay?.addPlots([centerIndex], { fillColor: CENTER_FILL });
    if (selectedIndexes.length) STATE.selectedOverlay?.addPlots(selectedIndexes, { fillColor: SELECTED_FILL });
    if (radiusPlotIndexes.length) STATE.borderOverlay?.setPlotGroups(radiusPlotIndexes, 0);
  });
}

function renderStatus(text) {
  if (STATE.statusEl) STATE.statusEl.textContent = text;
}

function getPreservableExistingTackLabels(location, selectedItems) {
  const optimizerTackTypes = new Set(STATE.candidates.map((candidate) => candidate.tackType).filter(Boolean));
  const selectedTypes = new Set(selectedItems.map((item) => item.tackType));
  const selectedMapTacks = selectedItems.map((item) => ({
    x: location.x,
    y: location.y,
    type: item.tackType,
    classType: item.classType,
    validStatus: item.validStatus || { isValid: true, preventPlacement: false, reasons: [] },
    yieldDetails: item.yieldDetails || {}
  }));
  const preserved = [];

  for (const existingTack of getExistingDmtTacks(location)) {
    if (!existingTack?.type || selectedTypes.has(existingTack.type)) continue;
    const currentSelection = selectedMapTacks.concat(preserved);
    if (!canPreserveExistingTackWithSelection(existingTack, currentSelection, optimizerTackTypes)) continue;
    if (!isFinalMapTackListValid(location, currentSelection.concat(existingTack))) continue;
    preserved.push(existingTack);
  }

  return preserved
    .map((tack) => getTackLabel(tack.type, tack.type))
    .join(" + ");
}

function summarizeYieldDetailsForItems(items) {
  const totals = new Map();
  for (const item of items) {
    for (const yieldDetail of flattenYieldDetails(item.yieldDetails)) {
      const amount = Number(yieldDetail.amount || 0);
      if (yieldDetail.type && amount !== 0) totals.set(yieldDetail.type, (totals.get(yieldDetail.type) || 0) + amount);
    }
    for (const [yieldType, amountValue] of Object.entries(item.baseYieldFallback?.totals || {})) {
      const amount = Number(amountValue || 0);
      if (yieldType && amount !== 0) totals.set(yieldType, (totals.get(yieldType) || 0) + amount);
    }
  }
  return [...totals.entries()]
    .filter(([, amount]) => Math.abs(amount) > 0.0001)
    .sort((a, b) => (Math.abs(b[1]) * getYieldWeight(b[0])) - (Math.abs(a[1]) * getYieldWeight(a[0])) || String(a[0]).localeCompare(String(b[0])))
    .map(([yieldType, amount]) => {
      const formatted = Number(amount).toFixed(amount % 1 ? 1 : 0);
      return getYieldLabel(yieldType) + " " + (amount > 0 ? "+" : "") + formatted;
    })
    .join(", ");
}

function renderList(center, selected) {
  if (!STATE.listEl) return;
  while (STATE.listEl.firstChild) STATE.listEl.removeChild(STATE.listEl.firstChild);

  const rows = [];
  if (center) rows.push({ rank: "C", text: formatLocation(center) + " | Pinned center (not placed) | best max-2 tacks per tile | 7-wide city radius" });

  const groupedRows = groupSelectedByPlot(selected)
    .map((group) => {
      const sortedItems = group.items.slice().sort(compareCandidatesByYield);
      const score = sortedItems.reduce((sum, item) => sum + item.score, 0);
      const labels = sortedItems.map((item) => item.label).join(" + ");
      const classes = [...new Set(sortedItems.map((item) => String(item.classType || "").toLowerCase()))].join("/");
      const yieldSummary = summarizeYieldDetailsForItems(sortedItems);
      const preservedSummary = getPreservableExistingTackLabels(group.location, sortedItems);
      return {
        location: group.location,
        score,
        text: formatLocation(group.location) + " | " + labels + " | " + classes + (preservedSummary ? " | preserves " + preservedSummary : "") + (yieldSummary ? " | yields " + yieldSummary : "") + " | score " + score.toFixed(1)
      };
    })
    .sort((a, b) => getPlotDistance(center, a.location) - getPlotDistance(center, b.location) || b.score - a.score || a.text.localeCompare(b.text));

  const visibleRows = groupedRows.slice(0, PREVIEW_LIMIT);
  for (let i = 0; i < visibleRows.length; i++) {
    rows.push({ rank: String(i + 1), text: visibleRows[i].text });
  }
  if (groupedRows.length > visibleRows.length) {
    rows.push({ rank: "+", text: String(groupedRows.length - visibleRows.length) + " more planned tiles in this city radius." });
  }
  if (rows.length === 0) rows.push({ rank: "-", text: "No city radius detected." });

  for (const rowData of rows) {
    const row = document.createElement("li");
    const rank = document.createElement("span");
    rank.className = "rank";
    rank.textContent = rowData.rank;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = rowData.text;
    styleListRow(row, rank, meta);
    row.appendChild(rank);
    row.appendChild(meta);
    STATE.listEl.appendChild(row);
  }
}

function rescoreSelectedInFullDmtPlan(center, selected) {
  const groups = groupSelectedByPlot(selected);
  if (!groups.length) return [];
  return withTemporaryDmtTackPlan(center, groups, () => groups
    .flatMap((group) => scoreCandidateSetCandidatesInTemporaryContext(group.location, group.items, false))
    .sort((a, b) => a.distance - b.distance || compareCandidatesByYield(a, b)));
}

function isOptionCityUniqueCompatibleWithRest(option, restSelected) {
  const usedCityUniqueTypes = new Set(getCandidateSetCityUniqueTypes(restSelected));
  return !option.cityUniqueTypes.some((type) => usedCityUniqueTypes.has(type));
}

function getPositiveYieldTackCount(selected) {
  return selected.filter((item) => item.score > 0.0001).length;
}

function makeFullPlanCandidate(selected) {
  return {
    selected,
    score: candidateSetScore(selected) + getFullPlanUrbanAdjustment(selected),
    tieBreakScore: candidateSetTieBreakScore(selected),
    count: selected.length,
    positiveCount: getPositiveYieldTackCount(selected)
  };
}

function isBetterFullPlanCandidate(candidate, best) {
  if (candidate.score > best.score + 0.0001) return true;
  if (candidate.score < best.score - 0.0001) return false;
  if (candidate.count < best.count) return true;
  if (candidate.count > best.count) return false;
  return candidate.tieBreakScore > best.tieBreakScore + 0.0001;
}

function improveSelectedByFullPlanYield(center, plotEntries, selected) {
  let bestSelected = rescoreSelectedInFullDmtPlan(center, selected);
  let best = makeFullPlanCandidate(bestSelected);

  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    for (const entry of plotEntries) {
      const key = plotKey(entry.location);
      const restSelected = best.selected.filter((item) => item.key !== key);
      const contextGroups = groupSelectedByPlot(best.selected);
      const options = [{ candidates: [], score: 0, tieBreakScore: 0, cityUniqueTypes: [], key: "" }]
        .concat(getTopCandidateSetOptionsInPlanContext(center, contextGroups, entry.location, entry.candidates));
      for (const option of options) {
        if (!isOptionCityUniqueCompatibleWithRest(option, restSelected)) continue;
        const trialSelected = restSelected.concat(option.candidates);
        const rescoredTrial = rescoreSelectedInFullDmtPlan(center, trialSelected);
        const candidate = makeFullPlanCandidate(rescoredTrial);
        if (isBetterFullPlanCandidate(candidate, best)) {
          best = candidate;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  return best.selected;
}

function scoreImprovementForFill(center, contextGroups, location, candidate) {
  const scored = scoreCandidateSetCandidatesInFullPlanContext(center, contextGroups, location, [candidate])[0];
  const dmtScore = scored ? Number(scored.baseScore || 0) : 0;
  const tileScore = getTileIntrinsicYieldScore(location).score;
  // GameplayMap.getYields is unreliable at Turn 1 (returns ~0), so back the fill score
  // with signals that always work: the improvement's own constructible yields, its full
  // adjacency potential, and a resource bonus. Guarantee a small positive floor so a
  // valid rural improvement is never skipped, leaving the tile blank.
  const constructibleScore = scoreYieldDetails(safe(() => MapTackUtils.getConstructibleYieldChanges(candidate.tackType), []), {}, {}).score;
  const adjacencyScore = getStaticAdjacencyPotentialScore(location, candidate.tackType).score;
  const resourceBonus = hasResource(location) ? 6 : 0;
  // Checklist #6: cluster same-category improvements so warehouse bonuses matter.
  const cat = getImprovementYieldCategory(candidate.tackType);
  let sameCategoryNeighbors = 0;
  let matchingWarehouseNearby = false;
  for (const group of contextGroups) {
    if (!group.location || getPlotDistance(location, group.location) !== 1) continue;
    for (const item of group.items) {
      if (item.classType === ConstructibleClassType.IMPROVEMENT && getImprovementYieldCategory(item.tackType) === cat) sameCategoryNeighbors += 1;
      if (item.classType === ConstructibleClassType.BUILDING && isWarehouseTack(item.tackType)) {
        const whCat = safe(() => MapTackUtils.hasTag(item.tackType, "FOOD_WAREHOUSE"), false) ? "FOOD" : safe(() => MapTackUtils.hasTag(item.tackType, "PRODUCTION_WAREHOUSE"), false) ? "PRODUCTION" : "OTHER";
        if (whCat === cat) matchingWarehouseNearby = true;
      }
    }
  }
  const clusterBonus = sameCategoryNeighbors * IMPROVEMENT_CLUSTER_BONUS + (matchingWarehouseNearby ? WAREHOUSE_IMPROVEMENT_SYNERGY : 0);
  // Checklist #7: unique improvements are ageless and disproportionately valuable.
  const uniqueBonus = isUniqueImprovement(candidate.tackType) ? UNIQUE_IMPROVEMENT_BONUS : 0;
  const realSignals = Math.max(dmtScore, tileScore) + constructibleScore + adjacencyScore + resourceBonus + clusterBonus + uniqueBonus;
  return 1 + realSignals;
}

// After the urban core (buildings/wonders) is optimized, rural tiles are typically
// left empty because improvements score ~0 in DMT's isolation model. Fill each empty
// radius tile with its best valid improvement, valued by the worked-tile yield, so the
// plan reflects a complete max-yield city instead of a sparse building-only layout.
function fillEmptyRuralTilesWithImprovements(center, plotEntries, selected) {
  const result = selected.slice();
  const usedCityUniqueTypes = new Set(getCandidateSetCityUniqueTypes(result));
  DIAG.fillEmpty = 0; DIAG.fillWithImpCand = 0; DIAG.fillValid = 0; DIAG.fillBestScore = 0; DIAG.fillPlaced = 0;
  for (const entry of plotEntries) {
    const key = plotKey(entry.location);
    if (result.some((item) => item.key === key)) continue;
    DIAG.fillEmpty++;
    const improvements = entry.candidates.filter((c) => c.classType === ConstructibleClassType.IMPROVEMENT && !c.isGeneric);
    if (!improvements.length) continue;
    DIAG.fillWithImpCand++;
    const contextGroups = groupSelectedByPlot(result);
    let best = null;
    let anyValid = false;
    for (const candidate of improvements) {
      if (isSinglePlacementSpecificTack(candidate) && usedCityUniqueTypes.has(candidate.tackType)) continue;
      if (!isCandidateSetValidInPlanContext(center, contextGroups, entry.location, [candidate])) continue;
      anyValid = true;
      const score = scoreImprovementForFill(center, contextGroups, entry.location, candidate);
      if (!best || score > best.score) best = { candidate, score };
    }
    if (anyValid) DIAG.fillValid++;
    if (best && best.score > DIAG.fillBestScore) DIAG.fillBestScore = best.score;
    if (best && best.score > 0.0001) {
      result.push({ ...best.candidate, score: best.score, baseScore: best.score });
      if (isSinglePlacementSpecificTack(best.candidate)) usedCityUniqueTypes.add(best.candidate.tackType);
      DIAG.fillPlaced++;
    }
  }
  return result;
}

function invalidateAnalysisCache() {
  STATE.analysisCacheKey = null;
  STATE.analysisCache = null;
}

function getAnalysisCacheKey(center) {
  return [plotKey(center), getLocalPlayerID(), getCurrentAgeType(), CITY_RADIUS].join("|");
}

function getAnalysisForCenter(center, force = false) {
  const key = getAnalysisCacheKey(center);
  if (!force && STATE.analysisCacheKey === key && STATE.analysisCache) return STATE.analysisCache;
  const analysis = analyzeCity(center);
  STATE.analysisCacheKey = key;
  STATE.analysisCache = analysis;
  return analysis;
}

function getShownAnalysisForCenter(center) {
  const activeCenter = getActiveCenter();
  if (center && activeCenter && plotKey(center) === plotKey(activeCenter) && STATE.radiusPlotIndexes.length) {
    return {
      radiusPlotIndexes: STATE.radiusPlotIndexes.slice(),
      candidates: STATE.candidates.slice(),
      selected: STATE.selected.slice()
    };
  }
  return getAnalysisForCenter(center);
}

const DIAG = { defs: 0, defsBldg: 0, defsWonder: 0, defsImp: 0, plotCandidates: 0, contextValidCandidates: 0, isolationValidCandidates: 0, totalRows: 0, ageFiltered: 0, excludedFiltered: 0, classFiltered: 0, yieldFiltered: 0, fillEmpty: 0, fillWithImpCand: 0, fillValid: 0, fillBestScore: 0, fillPlaced: 0, watch: "", topUnsel: "", quarters: "", cc: "" };

function analyzeCity(center) {
  const tackDefs = safe(() => getSpecificTackEntries(), []);
  DIAG.defs = tackDefs.length;
  DIAG.plotCandidates = 0;
  DIAG.contextValidCandidates = 0;
  DIAG.isolationValidCandidates = 0;
  DIAG.noYieldRejects = 0;
  const radiusPlotIndexes = getRadiusPlotIndexes(center);
  const plotEntries = radiusPlotIndexes
    .map((plotIndex) => {
      const location = getPlotLocation(plotIndex);
      if (!location) return null;
      const candidates = getPlotTackCandidates(location, center, plotIndex) || [];
      DIAG.plotCandidates += candidates.length;
      DIAG.contextValidCandidates += candidates.filter((c) => c.contextValid).length;
      DIAG.isolationValidCandidates += candidates.filter((c) => !c.contextValid).length;
      return { location, candidates };
    })
    .filter(Boolean);

  let scoredPlotEntries = withOutgoingWonderInfluenceScores(plotEntries);
  let selected = selectBestCityTacks(scoredPlotEntries, (location, candidates) =>
    getTopCandidateSetOptionsInPlanContext(center, [], location, candidates));
  selected = rescoreSelectedInFullDmtPlan(center, selected);
  for (let pass = 0; pass < 3; pass++) {
    const plannedDetailsByKey = getPlannedPlotDetailsByKey(center, selected);
    scoredPlotEntries = withPlannedDistrictScores(withOutgoingWonderInfluenceScores(plotEntries), plannedDetailsByKey);
    const contextGroups = groupSelectedByPlot(selected);
    const nextSelected = selectBestCityTacks(scoredPlotEntries, (location, candidates) =>
      getTopCandidateSetOptionsInPlanContext(center, contextGroups, location, candidates));
    const rescoredSelected = rescoreSelectedInFullDmtPlan(center, nextSelected);
    if (isSameSelectedTackSet(selected, rescoredSelected)) {
      selected = rescoredSelected;
      break;
    }
    selected = rescoredSelected;
  }

  selected = improveSelectedByFullPlanYield(center, scoredPlotEntries, selected);
  selected = fillEmptyRuralTilesWithImprovements(center, scoredPlotEntries, selected);
  // The Palace belongs only on the center tile. Strip any stray palace the radius search
  // produced, then prepend the dedicated center plan.
  const centerTacks = safe(() => planCityCenterTacks(center), []);
  selected = centerTacks.concat(selected.filter((s) => s.tackType !== "BUILDING_PALACE"));

  const candidates = scoredPlotEntries.flatMap((entry) => entry.candidates);

  const selectedTypes = new Set(selected.map((s) => s.tackType));
  const watchTypes = ["BUILDING_MARKET", "BUILDING_LIBRARY", "BUILDING_ACADEMY"];
  DIAG.watch = watchTypes.map((t) => {
    const inDefs = tackDefs.some((d) => d.tackType === t);
    const cands = candidates.filter((c) => c.tackType === t);
    const maxScore = cands.reduce((m, c) => Math.max(m, Number(c.baseScore || 0)), 0);
    return t.replace("BUILDING_", "").slice(0, 3) + (inDefs ? "" : "!d") + ":c" + cands.length + (selectedTypes.has(t) ? "S" : "") + ":" + maxScore.toFixed(1);
  }).join(" ");
  const bestByType = {};
  for (const c of candidates) bestByType[c.tackType] = Math.max(bestByType[c.tackType] || 0, Number(c.baseScore || 0));
  DIAG.topUnsel = Object.entries(bestByType)
    .filter(([t]) => !selectedTypes.has(t))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([t, s]) => t.replace(/^(BUILDING|IMPROVEMENT|WONDER)_/, "").slice(0, 6) + s.toFixed(0))
    .join(",");

  let quarterTiles = 0;
  let uniqueQuarters = 0;
  let singleBuildingTiles = 0;
  let warehouseCount = 0;
  let warehouseOnPrime = 0;
  for (const group of groupSelectedByPlot(selected)) {
    const buildingItems = group.items.filter((i) => i.classType === ConstructibleClassType.BUILDING);
    const buildingCount = buildingItems.length;
    if (buildingCount >= 2) {
      quarterTiles += 1;
      const qt = getPlannedQuarterType(group.items.map((i) => i.tackType));
      if (qt != null && qt !== QuarterType.NO_QUARTER && qt !== QuarterType.NORMAL_QUARTER) uniqueQuarters += 1;
    } else if (buildingCount === 1) {
      singleBuildingTiles += 1;
    }
    const warehousesHere = buildingItems.filter((i) => isWarehouseTack(i.tackType));
    warehouseCount += warehousesHere.length;
    const nonWarehouseHere = buildingCount - warehousesHere.length;
    if (warehousesHere.length > 0 && nonWarehouseHere === 0 && getPrimeAdjacencyFeatureCount(group.location) > 0) warehouseOnPrime += 1;
  }
  DIAG.quarters = "q" + quarterTiles + " uq" + uniqueQuarters + " solo" + singleBuildingTiles + " wh" + warehouseCount + "/" + warehouseOnPrime + "p";
  const uniqueImprovCount = selected.filter((s) => s.classType === ConstructibleClassType.IMPROVEMENT && isUniqueImprovement(s.tackType)).length;
  DIAG.quarters += " ui" + uniqueImprovCount;

  const ccFound = [];
  const cacheMap = safe(() => MapTackStore?.cacheMap, null) || {};
  for (const key of Object.keys(cacheMap)) {
    const list = cacheMap[key];
    if (!Array.isArray(list)) continue;
    for (const tack of list) {
      const isCC = tack?.type === CITY_CENTER_TACK_TYPE || safe(() => MapTackUtils.isCityCenter(tack?.type), false);
      if (isCC) ccFound.push(key + ":" + String(tack?.type || "?").replace("BUILDING_", ""));
    }
  }
  DIAG.cc = ccFound.length ? ccFound.slice(0, 5).join(",") : "none";

  return { radiusPlotIndexes, candidates, selected };
}

function refreshNow(immediate = false) {
  if (!STATE.enabled) {
    clearOverlay();
    return;
  }
  const center = getActiveCenter();
  if (!center || typeof GameplayMap === "undefined") {
    renderStatus("No map plot detected from cursor.");
    renderList(null, []);
    clearOverlay();
    updatePlaceButtonState();
    return;
  }

  const analyzeStart = Date.now();
  let analysis;
  try {
    analysis = analyzeCity(center);
  } catch (err) {
    const message = err?.message || String(err);
    const where = String(err?.stack || "").split("\n")[1]?.trim() || "";
    log("analyze error", { center, message, where, build: BUILD_VERSION });
    renderStatus("Analyze error @ " + formatLocation(center) + ": " + message.slice(0, 160));
    STATE.radiusPlotIndexes = [];
    STATE.candidates = [];
    STATE.selected = [];
    clearOverlay();
    renderList(null, []);
    updatePlaceButtonState();
    return;
  }
  const analyzeMs = Date.now() - analyzeStart;
  if (analyzeMs > 400) log("analyze slow", { center, analyzeMs, build: BUILD_VERSION });
  STATE.analysisCacheKey = getAnalysisCacheKey(center);
  STATE.analysisCache = analysis;
  STATE.radiusPlotIndexes = analysis.radiusPlotIndexes;
  STATE.candidates = analysis.candidates;
  STATE.selected = analysis.selected;

  drawOverlay(center, analysis.radiusPlotIndexes, analysis.selected);
  const pinText = STATE.pinnedCoords ? "Pinned center " : "Preview center ";
  const actionText = STATE.pinnedCoords ? " | Place updates radius to shown plan" : " | click map to pin";
  const plannedTileCount = groupSelectedByPlot(analysis.selected).length;
  const planScore = candidateSetScore(analysis.selected);
  const positiveTacks = getPositiveYieldTackCount(analysis.selected);
  const candidateTileCount = new Set(analysis.candidates.map((candidate) => candidate.key)).size;
  const candidateText = analysis.selected.length ? "" : " | cands " + analysis.candidates.length + " on " + candidateTileCount + " tiles";
  const selB = analysis.selected.filter((s) => s.classType === ConstructibleClassType.BUILDING).length;
  const selW = analysis.selected.filter((s) => s.classType === ConstructibleClassType.WONDER).length;
  const selI = analysis.selected.filter((s) => s.classType === ConstructibleClassType.IMPROVEMENT).length;
  const adjTotal = analysis.selected.reduce((sum, s) => sum + safe(() => getStaticAdjacencyPotentialScore(s.location, s.tackType).score, 0), 0);
  const palaceCount = analysis.selected.filter((s) => s.tackType === "BUILDING_PALACE").length;
  const fillText = " | fill e" + DIAG.fillEmpty + " ic" + DIAG.fillWithImpCand + " v" + DIAG.fillValid + " bs" + DIAG.fillBestScore.toFixed(1) + " p" + DIAG.fillPlaced;
  const watchText = " | " + DIAG.quarters + " | cc " + DIAG.cc + " | " + DIAG.watch + " | top " + DIAG.topUnsel;
  renderStatus("sel B" + selB + " W" + selW + " I" + selI + " pal" + palaceCount + " | tiles " + plannedTileCount + "/" + candidateTileCount + " | adj " + adjTotal.toFixed(1) + " | score " + planScore.toFixed(1) + fillText + watchText + candidateText + actionText);
  renderList(center, analysis.selected);
  updatePlaceButtonState();

  if (immediate) {
    log("refresh", { build: BUILD_VERSION, center, candidates: analysis.candidates.length, candidateTiles: new Set(analysis.candidates.map((candidate) => candidate.key)).size, planned: analysis.selected.length, plannedTiles: groupSelectedByPlot(analysis.selected).length, planScore: candidateSetScore(analysis.selected), radiusPlots: analysis.radiusPlotIndexes.length });
  }
}

function countPlacementResult(result, counts) {
  if (result === "placed") counts.placed += 1;
  else if (result === "existing") counts.kept += 1;
  else counts.skipped += 1;
}

function makeAppliedDmtTack(location, item) {
  return {
    x: location.x,
    y: location.y,
    type: item.tackType,
    classType: item.classType || safe(() => MapTackUtils.getConstructibleClassType(item.tackType), ConstructibleClassType.BUILDING),
    validStatus: item.validStatus || { isValid: true, preventPlacement: false, reasons: [] },
    yieldDetails: item.yieldDetails || {},
    baseYieldFallback: item.baseYieldFallback || { score: 0, matchingAmount: 0, totals: {} },
    ownerModId: MOD_ID,
    optimizerModId: MOD_ID,
    sourceModId: MOD_ID,
    optimizerOwned: true,
    optimizerBuildVersion: BUILD_VERSION
  };
}

function getShownPlanForApply() {
  return {
    radiusPlotIndexes: STATE.radiusPlotIndexes.slice(),
    candidates: STATE.candidates.slice(),
    selected: STATE.selected.slice()
  };
}

function placePlannedTacks(forceReplace = false) {
  const center = STATE.pinnedCoords;
  if (!center) {
    renderStatus("Click the intended city-center plot to pin it first.");
    return;
  }

  const analysis = getShownPlanForApply();
  // The center group (Palace + city-center buildings) is now part of the plan and is
  // placed alongside the radius groups.
  const groups = groupSelectedByPlot(analysis.selected);
  if (!groups.length) {
    renderStatus("No shown plan to apply. Pin a center again to rebuild the plan.");
    return;
  }

  renderStatus("Applying shown radius plan...");
  const counts = { placed: 0, cleared: 0, skipped: 0 };
  const refreshLocations = [center];
  const radiusLocations = analysis.radiusPlotIndexes
    .map((plotIndex) => getPlotLocation(plotIndex))
    .filter(Boolean)
    .filter((location) => plotKey(location) !== plotKey(center));

  STATE.suppressDmtRefresh = true;
  try {
    // Remove leftover city-center (city-hall) marker tacks anywhere in the store. Older
    // builds planted a "City Center" pin (DMT generic BUILDING_CITY_HALL, city_centerpin.png)
    // that lingers even on tiles outside the current radius after re-pinning a new center.
    removeAllCityCenterPlanningTacksFromStore(false);

    for (const group of groups) {
      const mapTackList = group.items
        .slice(0, MAX_TACKS_PER_PLOT)
        .map((item) => makeAppliedDmtTack(group.location, item))
        .filter((mapTackData) => mapTackData?.type);
      if (!mapTackList.length) {
        counts.skipped += group.items.length;
        continue;
      }

      // Clear the plot first so DMT does not treat optimizer planning/cache entries as
      // already-real map tacks, then use DMT's own add event path so icons redraw now.
      updateDmtTackStore(group.location, [], false);
      for (const mapTackData of mapTackList) requestDmtTackAddition(mapTackData);
      counts.placed += mapTackList.length;
      refreshLocations.push(group.location);
    }

    replaceOwnedOptimizerTacksForLocations([center].concat(radiusLocations), groups);
    triggerDmtTackUiRefresh(refreshLocations);
  } finally {
    STATE.suppressDmtRefresh = false;
  }

  const planScore = candidateSetScore(analysis.selected);
  log("placed", { build: BUILD_VERSION, center, forceReplace, counts, planScore, plannedTacks: analysis.selected.length, plannedTiles: groups.length });
  renderStatus("Placed " + counts.placed + " DMT tacks | plan net yield score " + planScore.toFixed(1) + (counts.skipped ? " | skipped " + counts.skipped : "") + ".");

  STATE.pinnedCoords = null;
  STATE.radiusPlotIndexes = [];
  STATE.candidates = [];
  STATE.selected = [];
  invalidateAnalysisCache();
  clearOverlay();
  renderList(null, []);
  updatePlaceButtonState();
  setEnabled(false);
}

function stopPanelEvent(event, preventDefault = false) {
  if (preventDefault) safe(() => event?.preventDefault?.());
  safe(() => event?.stopPropagation?.());
  safe(() => event?.stopImmediatePropagation?.());
}

function updatePlaceButtonState() {
  if (!STATE.placeButton) return;
  const ready = Boolean(STATE.pinnedCoords && STATE.selected.length);
  STATE.placeButton.disabled = !ready;
  STATE.placeButton.textContent = ready ? "Apply Radius Plan" : "Pin Selected Center";
  STATE.placeButton.title = ready ? "Apply the shown plan to the pinned city radius." : "Pin the selected or hovered tile as the city center.";
  STATE.placeButton.dataset.ready = String(ready);
  STATE.placeButton.setAttribute("aria-disabled", ready ? "false" : "true");
  applyButtonReadyStyle(STATE.placeButton);
  if (STATE.forceButton) {
    STATE.forceButton.disabled = !ready;
    STATE.forceButton.textContent = ready ? "Replace Radius Plan" : "";
    STATE.forceButton.title = ready ? "Clear optimizer-relevant radius tacks, then place the shown plan exactly." : "";
    STATE.forceButton.dataset.ready = String(ready);
    STATE.forceButton.setAttribute("aria-disabled", ready ? "false" : "true");
    applyStyles(STATE.forceButton, { display: ready ? "inline-block" : "none" });
    applyButtonReadyStyle(STATE.forceButton);
  }
}


function requestPlaceFromEvent(event, forceReplace = false) {
  stopPanelEvent(event, true);
  if (!STATE.pinnedCoords) {
    requestPinCenter(event);
    return;
  }
  if (!STATE.selected.length) {
    refreshNow(true);
    if (!STATE.selected.length) renderStatus("No shown plan to apply. Pin a valid city center tile again.");
    updatePlaceButtonState();
    return;
  }
  const now = Date.now();
  if (now - STATE.lastPlaceAt < 350) return;
  STATE.lastPlaceAt = now;
  placePlannedTacks(forceReplace || Boolean(event?.shiftKey));
}

function onPlacePointerDown(event) {
  requestPlaceFromEvent(event);
}

function onPlaceClick(event) {
  requestPlaceFromEvent(event);
}

function onPlaceKeyDown(event) {
  const key = String(event?.key || "");
  if (key === "Enter" || key === " ") requestPlaceFromEvent(event);
}

function onForcePlacePointerDown(event) {
  requestPlaceFromEvent(event, Boolean(STATE.pinnedCoords && STATE.selected.length));
}

function onForcePlaceClick(event) {
  requestPlaceFromEvent(event, Boolean(STATE.pinnedCoords && STATE.selected.length));
}

function onForcePlaceKeyDown(event) {
  const key = String(event?.key || "");
  if (key === "Enter" || key === " ") requestPlaceFromEvent(event, true);
}

function protectPanelInput(element) {
  const stopOnlyEvents = ["pointerover", "pointermove", "mouseover", "mousemove"];
  const stopAndPreventEvents = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel"];
  for (const eventName of stopOnlyEvents) {
    element.addEventListener(eventName, (event) => stopPanelEvent(event));
  }
  for (const eventName of stopAndPreventEvents) {
    element.addEventListener(eventName, (event) => stopPanelEvent(event));
  }
}

function scheduleMapRefresh() {
  invalidateAnalysisCache();
}

function scheduleDmtStoreRefresh() {
  invalidateAnalysisCache();
}

function scheduleRefresh() {
  if (!STATE.enabled) return;
  if (STATE.refreshTimer) clearTimeout(STATE.refreshTimer);
  cancelDockAttach();
  STATE.refreshTimer = setTimeout(() => {
    STATE.refreshTimer = null;
    refreshNow(false);
  }, 55);
}

// Civ VII routes map left-clicks through the engine WorldInput plot-selection handler,
// not DOM events. While the planner is enabled we install our own handler so a click pins
// the hovered tile; the default handler (unit/city selection) is restored on disable.
function onWorldPlotSelected(location, _previousLocation) {
  if (!STATE.enabled) return true;
  const coords = normalizePlotCoords(location) || safe(() => normalizePlotCoords(PlotCursor?.plotCursorCoords), null);
  log("plot selected", { location, coords, build: BUILD_VERSION });
  if (coords) safe(() => pinCenter(coords));
  return false;
}

function isDefaultInterfaceMode() {
  return safe(() => InterfaceMode.getCurrent?.() === "INTERFACEMODE_DEFAULT", true);
}

// In the default world mode WorldInput.trySelectPlot only fires when the world (not a DOM
// element) holds focus, so clear focus to the world whenever we install our handler.
function focusWorld() {
  safe(() => FocusManager.get()?.clearFocus());
}

function installPlotPinHandler() {
  safe(() => WorldInput.setPlotSelectionHandler(onWorldPlotSelected));
  STATE.plotPinHandlerActive = true;
  focusWorld();
}

function releasePlotPinHandler() {
  if (!STATE.plotPinHandlerActive) return;
  safe(() => WorldInput.useDefaultPlotSelectionHandler());
  STATE.plotPinHandlerActive = false;
}

function onInterfaceModeChanged() {
  if (!STATE.enabled) return;
  // Other interface modes reset the plot-selection handler on transition; re-assert ours
  // whenever we are back in the default world mode so map clicks keep pinning.
  if (isDefaultInterfaceMode()) installPlotPinHandler();
}

function setEnabled(enabled) {
  log("toggle", { enabled, build: BUILD_VERSION });
  invalidateAnalysisCache();
  STATE.enabled = enabled;
  setStorageItem(STORAGE_ENABLED, enabled ? "1" : "0");
  if (STATE.root) STATE.root.dataset.enabled = String(enabled);
  if (STATE.toggle) STATE.toggle.dataset.enabled = String(enabled);
  applyUiEnabledStyle();
  STATE.pinnedCoords = null;
  STATE.radiusPlotIndexes = [];
  STATE.candidates = [];
  STATE.selected = [];
  clearOverlay();
  renderList(null, []);
  updatePlaceButtonState();
  if (!enabled) {
    releasePlotPinHandler();
    renderStatus("Map Tack Planner disabled. Press Ctrl+T or the top-bar MT button to enable.");
    return;
  }
  installPlotPinHandler();
  renderStatus("Left-click the intended city-center tile to pin it.");
}

function pinCenter(coords) {
  const normalized = normalizePlotCoords(coords);
  if (!isValidPlot(normalized)) {
    renderStatus("That tile is off the map. Hover a valid map tile, then pin.");
    return;
  }
  const previousKey = STATE.pinnedCoords ? plotKey(STATE.pinnedCoords) : "";
  const nextKey = plotKey(normalized);
  if (previousKey === nextKey && STATE.selected.length) return;
  log("pin center", { coords: normalized, build: BUILD_VERSION });
  invalidateAnalysisCache();
  STATE.pinnedCoords = normalized;
  // Clear any leftover "City Center" pin tacks (DMT generic BUILDING_CITY_HALL) from older
  // builds so they do not linger on the map during preview.
  safe(() => removeAllCityCenterPlanningTacksFromStore(true));
  updatePlaceButtonState();
  refreshNow(true);
}

function getUnitLocation(unit) {
  return normalizePlotCoords(unit?.location || unit?.plot || unit?.plotCoords || { x: unit?.x, y: unit?.y });
}

function onUnitSelectionChanged(data = null) {
  const unitID = data?.unit ?? data?.unitID ?? data?.UnitID;
  const unit = safe(() => data?.selected && typeof Units !== "undefined" ? Units.get(unitID) : null, null);
  const unitDef = unit ? safe(() => GameInfo?.Units?.lookup?.(unit.type), null) : null;
  const location = unitDef?.FoundCity ? getUnitLocation(unit) : null;
  STATE.selectedUnitCoords = location;
  if (location) STATE.lastCoords = location;
  if (STATE.enabled && !STATE.pinnedCoords && location) {
    renderStatus("Selected center " + formatLocation(location) + " | click Pin Selected Center.");
  }
}

function getPinSourceCoords(event = null) {
  // Clicking a panel button: use the engine's hovered plot first (authoritative + valid),
  // then fall back to the last tracked map/unit coords.
  if (event && isPlannerUiTarget(event.target)) {
    return getEngineHoverPlot() || STATE.lastCoords || STATE.selectedUnitCoords || null;
  }

  const fromDetail = getPlotFromEventDetail(event);
  if (fromDetail) return fromDetail;

  const pointerPlot = getPointerPlot(event);
  if (pointerPlot) return pointerPlot;

  return getEngineHoverPlot() || STATE.lastCoords || STATE.selectedUnitCoords || null;
}


function requestPinCenter(event = null) {
  const coords = getPinSourceCoords(event);
  if (!coords) {
    renderStatus("No map plot detected. Move the mouse over the intended center tile, then click Pin Selected Center.");
    updatePlaceButtonState();
    return false;
  }
  pinCenter(coords);
  return true;
}

function onWorldPointerMove(event) {
  if (!STATE.enabled) return;
  if (isPlannerUiTarget(event.target)) return;
  const now = Date.now();
  if (now - STATE.lastMapPointerAt < 45) return;
  STATE.lastMapPointerAt = now;
  const coords = getEngineHoverPlot();
  if (!coords) return;
  STATE.lastCoords = coords;
  if (!STATE.pinnedCoords) renderStatus("Hover center " + formatLocation(coords) + " | click Pin Selected Center.");
}

function onWorldPointerDown(event) {
  if (!STATE.enabled) return;
  const now = Date.now();
  if (now - STATE.lastPinAt < 140) return;
  if (isPlannerUiTarget(event.target)) return;
  const pinned = requestPinCenter(event);
  if (pinned) STATE.lastPinAt = now;
}

function addWorldInputListeners(target) {
  if (!target || typeof target.addEventListener !== "function") return;
  target.addEventListener("plot-cursor-coords-updated", onPlotCursorCoordsUpdated);
  target.addEventListener("cursor-updated", onCursorUpdated);
  target.addEventListener("pointermove", onWorldPointerMove, true);
  target.addEventListener("mousemove", onWorldPointerMove, true);
  target.addEventListener("pointerdown", onWorldPointerDown, true);
  target.addEventListener("pointerup", onWorldPointerDown, true);
  target.addEventListener("mousedown", onWorldPointerDown, true);
  target.addEventListener("mouseup", onWorldPointerDown, true);
  target.addEventListener("touchstart", onWorldPointerDown, true);
  target.addEventListener("touchend", onWorldPointerDown, true);
  target.addEventListener("click", onWorldPointerDown, true);
}

function removeWorldInputListeners(target) {
  if (!target || typeof target.removeEventListener !== "function") return;
  target.removeEventListener("plot-cursor-coords-updated", onPlotCursorCoordsUpdated);
  target.removeEventListener("cursor-updated", onCursorUpdated);
  target.removeEventListener("pointermove", onWorldPointerMove, true);
  target.removeEventListener("mousemove", onWorldPointerMove, true);
  target.removeEventListener("pointerdown", onWorldPointerDown, true);
  target.removeEventListener("pointerup", onWorldPointerDown, true);
  target.removeEventListener("mousedown", onWorldPointerDown, true);
  target.removeEventListener("mouseup", onWorldPointerDown, true);
  target.removeEventListener("touchstart", onWorldPointerDown, true);
  target.removeEventListener("touchend", onWorldPointerDown, true);
  target.removeEventListener("click", onWorldPointerDown, true);
}

function isInputFinish(status) {
  if (typeof InputActionStatuses !== "undefined") {
    return status === InputActionStatuses.FINISH || status === InputActionStatuses.PRESS || status === InputActionStatuses.START;
  }
  return status === "FINISH" || status === "PRESS" || status === "START" || status === "RELEASED" || status === 1 || status === 0;
}

function getInputActionName(detail) {
  if (!detail) return "";
  return String(detail.name || detail.actionName || detail.action || detail.inputActionName || "");
}

function toggleFromInput(event) {
  const now = Date.now();
  // Ignore stray activations fired while the dock/UI is still attaching at load.
  if (STATE.loadedAt && now - STATE.loadedAt < 700) return;
  if (now - STATE.lastInputToggleAt < 220) return;
  STATE.lastInputToggleAt = now;
  setEnabled(!STATE.enabled);
  safe(() => event?.preventDefault?.());
  safe(() => event?.stopPropagation?.());
}

const PIN_CLICK_ACTIONS = new Set(["mousebutton-left", "accept", "touch-tap"]);

function onInputEvent(event) {
  const detail = event?.detail;
  const action = getInputActionName(detail);
  if (action === INPUT_TOGGLE && isInputFinish(detail?.status)) {
    toggleFromInput(event);
    return;
  }
  // Pin directly off the engine input so a map click works regardless of DOM events or the
  // world-focus guard in WorldInput.trySelectPlot. Skip clicks that land on our panel/other UI.
  if (!STATE.enabled) return;
  if (!PIN_CLICK_ACTIONS.has(action) || !isInputFinish(detail?.status)) return;
  if (safe(() => Cursor?.isOnUI, false)) return;
  const now = Date.now();
  if (now - STATE.lastPinAt < 140) return;
  const coords = getEngineHoverPlot();
  if (!coords) return;
  STATE.lastPinAt = now;
  safe(() => pinCenter(coords));
}

function onHotkeyEvent(event) {
  toggleFromInput(event);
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

function isToggleKeyboardEvent(event) {
  if (globalThis.BigWestsMapTackOptimizerHotkeys?.isToggleKeyboardEvent?.(event)) return true;
  const key = String(event?.key || "").toLowerCase();
  const code = String(event?.code || "").toLowerCase();
  const keyCode = Number(event?.keyCode || event?.which || 0);
  return !!event?.ctrlKey && !event?.altKey && !event?.metaKey && (key === "t" || code === "keyt" || keyCode === 84);
}

function onKeyDown(event) {
  if (isToggleKeyboardEvent(event)) toggleFromInput(event);
}

function onKeyPress(event) {
  if (isToggleKeyboardEvent(event)) toggleFromInput(event);
}

function onKeyUp(event) {
  if (isToggleKeyboardEvent(event)) toggleFromInput(event);
}

function onPlotCursorCoordsUpdated(event) {
  const now = Date.now();
  if (now - STATE.lastCoordsAt < 60) return;
  STATE.lastCoordsAt = now;
  const coords = getEngineHoverPlot() || getPlotFromEventDetail(event);
  if (!isValidPlot(coords)) return;
  STATE.lastCoords = coords;
  if (STATE.enabled && !STATE.pinnedCoords) renderStatus("Hover center " + formatLocation(coords) + " | click Pin Selected Center.");
  // Avoid live hover optimization; full planning runs only when a center is pinned.
}

function onCursorUpdated(event) {
  const coords = getEngineHoverPlot() || getPlotFromEventDetail(event);
  if (!isValidPlot(coords)) return;
  STATE.lastCoords = coords;
  if (STATE.enabled && !STATE.pinnedCoords) renderStatus("Hover center " + formatLocation(coords) + " | click Pin Selected Center.");
  // Avoid live hover optimization; full planning runs only when a center is pinned.
}

function createLabeledInput(labelText, min, max, defaultValue, onChanged) {
  const wrap = document.createElement("label");
  const label = document.createElement("span");
  label.textContent = labelText;
  const input = document.createElement("input");
  input.type = "number";
  input.min = String(min);
  input.max = String(max);
  input.step = "1";
  input.value = String(defaultValue);
  input.addEventListener("input", () => onChanged(input.value));
  input.addEventListener("change", () => onChanged(input.value));
  wrap.appendChild(label);
  wrap.appendChild(input);
  return { wrap, input };
}

function persistSettings() {
}

function restoreSettings() {
}

function createUI() {
  if (STATE.root) return;
  ensureStyle();

  const root = document.createElement("div");
  root.id = "bmt-root";
  root.dataset.enabled = String(STATE.enabled);
  root.className = "font-body";
  root.setAttribute("data-pointer-passthrough", "false");

  const toggle = document.createElement("fxs-activatable");
  toggle.id = "bmt-toggle";
  toggle.title = "BigWest Map Tack Planner";
  toggle.setAttribute("data-tooltip-content", "BigWest Map Tack Planner (Ctrl+T)");
  toggle.setAttribute("data-audio-group-ref", "audio-panel-sub-system-dock");
  toggle.setAttribute("data-audio-focus-ref", "data-audio-focus-small");
  toggle.setAttribute("data-audio-press-ref", "data-audio-press-small");
  toggle.setAttribute("data-audio-activate-ref", "none");
  toggle.className = "ssb__button ssb__element bmt";
  toggle.dataset.enabled = String(STATE.enabled);
  const onToggleActivate = (event) => toggleFromInput(event);
  toggle.addEventListener("action-activate", onToggleActivate, true);
  toggle.addEventListener("pointerup", onToggleActivate, true);
  toggle.addEventListener("mouseup", onToggleActivate, true);
  toggle.addEventListener("click", onToggleActivate, true);
  const button = toggle;
  const iconBg = document.createElement("div");
  iconBg.className = "ssb__button-iconbg bmt";
  applyStyles(iconBg, { width: DOCK_TOGGLE_SIZE, height: DOCK_TOGGLE_SIZE });
  const iconBgHover = iconBg.cloneNode();
  iconBgHover.classList.add("ssb__button-iconbg--hover");
  const iconBgActive = iconBg.cloneNode();
  iconBgActive.classList.add("ssb__button-iconbg--active");
  const iconBgDisabled = iconBg.cloneNode();
  iconBgDisabled.classList.add("ssb__button-iconbg--disabled");
  const icon = document.createElement("div");
  icon.className = "ssb__button-icon bmt";
  icon.setAttribute("aria-label", "Map Tack Planner");
  applyStyles(icon, {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: DOCK_TOGGLE_SIZE,
    height: DOCK_TOGGLE_SIZE,
    lineHeight: "normal"
  });
  const iconLabel = document.createElement("span");
  iconLabel.textContent = "MT";
  applyStyles(iconLabel, { display: "block", transform: "translateY(0.02rem)", fontSize: "0.62rem", fontWeight: "800", color: "#f8d887", lineHeight: "1" });
  icon.appendChild(iconLabel);
  toggle.appendChild(iconBg);
  toggle.appendChild(iconBgHover);
  toggle.appendChild(iconBgActive);
  toggle.appendChild(iconBgDisabled);
  toggle.appendChild(icon);

  const panel = document.createElement("div");
  panel.id = "bmt-panel";

  const title = document.createElement("div");
  title.id = "bmt-title";
  const titleText = document.createElement("span");
  titleText.textContent = "Map Tack Planner";
  const titleKey = document.createElement("small");
  titleKey.textContent = "Ctrl+T";
  title.appendChild(titleText);
  title.appendChild(titleKey);

  const status = document.createElement("div");
  status.id = "bmt-status";

  const controls = document.createElement("div");
  controls.id = "bmt-controls";

  const placeButton = document.createElement("button");
  placeButton.id = "bmt-place";
  placeButton.type = "button";
  placeButton.textContent = "Pin Selected Center";
  placeButton.disabled = false;
  placeButton.dataset.ready = "false";
  placeButton.setAttribute("aria-disabled", "true");
  placeButton.addEventListener("pointerdown", onPlacePointerDown, true);
  placeButton.addEventListener("mousedown", onPlacePointerDown, true);
  placeButton.addEventListener("touchstart", onPlacePointerDown, true);
  placeButton.addEventListener("click", onPlaceClick, true);
  placeButton.addEventListener("action-activate", onPlaceClick, true);
  placeButton.addEventListener("keydown", onPlaceKeyDown, true);

  const forceButton = document.createElement("button");
  forceButton.id = "bmt-force";
  forceButton.type = "button";
  forceButton.textContent = "";
  forceButton.disabled = false;
  forceButton.dataset.ready = "false";
  forceButton.setAttribute("aria-disabled", "true");
  forceButton.addEventListener("pointerdown", onForcePlacePointerDown, true);
  forceButton.addEventListener("mousedown", onForcePlacePointerDown, true);
  forceButton.addEventListener("touchstart", onForcePlacePointerDown, true);
  forceButton.addEventListener("click", onForcePlaceClick, true);
  forceButton.addEventListener("action-activate", onForcePlaceClick, true);
  forceButton.addEventListener("keydown", onForcePlaceKeyDown, true);

  controls.appendChild(placeButton);
  controls.appendChild(forceButton);

  const list = document.createElement("ol");
  list.id = "bmt-list";

  applyPlannerUiStyles({ root, toggle, toggleButton: button, panel, title, titleText, titleKey, status, controls, placeButton, forceButton, list });

  panel.appendChild(title);
  panel.appendChild(status);
  panel.appendChild(controls);
  panel.appendChild(list);

  root.appendChild(toggle);
  root.appendChild(panel);
  attachPlannerRoot(root);
  observeDockSlot();
  protectPanelInput(root);

  STATE.root = root;
  STATE.toggle = toggle;
  STATE.statusEl = status;
  STATE.placeButton = placeButton;
  STATE.forceButton = forceButton;
  STATE.listEl = list;

  applyUiEnabledStyle();
  renderStatus("Press Ctrl+T or MT, select/hover center, then Pin Selected Center.");
}

function initialize() {
  if (STATE.initialized) return;
  STATE.initialized = true;

  STATE.loadedAt = Date.now();
  createUI();
  safe(() => ensureOverlay());

  addWorldInputListeners(window);
  addWorldInputListeners(document);
  addKeyboardListeners();
  window.addEventListener("engine-input", onInputEvent);
  document.addEventListener("engine-input", onInputEvent);
  window.addEventListener(HOTKEY_EVENT, onHotkeyEvent);
  window.addEventListener(InterfaceModeChangedEventName, onInterfaceModeChanged);

  safe(() => engine?.on("UnitSelectionChanged", onUnitSelectionChanged));
  safe(() => engine?.on("BeforeUnload", shutdown));
  window.addEventListener("beforeunload", shutdown);

  if (STATE.enabled && STATE.lastCoords) refreshNow(true);
  log("loaded", { build: BUILD_VERSION });
}

function shutdown() {
  if (STATE.refreshTimer) clearTimeout(STATE.refreshTimer);

  removeWorldInputListeners(window);
  removeWorldInputListeners(document);
  removeKeyboardListeners();
  window.removeEventListener("engine-input", onInputEvent);
  document.removeEventListener("engine-input", onInputEvent);
  window.removeEventListener(HOTKEY_EVENT, onHotkeyEvent);
  window.removeEventListener(InterfaceModeChangedEventName, onInterfaceModeChanged);
  window.removeEventListener("beforeunload", shutdown);

  releasePlotPinHandler();
  safe(() => engine?.off("UnitSelectionChanged", onUnitSelectionChanged));
  safe(() => engine?.off("BeforeUnload", shutdown));
  clearOverlay();
  safe(() => STATE.overlayGroup?.destroy?.());
}

if (typeof engine !== "undefined" && engine.whenReady) {
  engine.whenReady.then(initialize);
} else if (typeof Loading !== "undefined" && Loading.runWhenLoaded) {
  Loading.runWhenLoaded(initialize);
} else {
  window.addEventListener("DOMContentLoaded", initialize, { once: true });
}
