import { Audio } from '../../../core/ui/audio-base/audio-support.js';
import ActionHandler from '../../../core/ui/input/action-handler.js';
import { Focus } from '../../../core/ui/input/focus-support.js';
import { ActiveDeviceTypeChangedEventName } from '../../../core/ui/input/input-events.js';
import { InterfaceMode } from '../../../core/ui/interface-modes/interface-modes.js';
import LensManager from '../../../core/ui/lenses/lens-manager.js';
import NavTray from '../../../core/ui/navigation-tray/model-navigation-tray.js';
import Panel from '../../../core/ui/panel-support.js';
import { HideMiniMapEvent } from '../mini-map/minimap-support.js';
import { NarrativePopupManager } from '../narrative-event/narrative-popup-manager.js';
import { TradeRoutesModel, getResourceTypeIcon } from './trade-routes-model.js';
import { UnitFlagManager } from '../unit-flags/unit-flag-manager.js';
import WorldInput from '../world-input/world-input.js';
import styles from '/base-standard/ui/trade-route-chooser/trade-route-chooser.scss.js';


const resourceTableMap = new Map()
GameInfo.Resources.forEach(i => {
    resourceTableMap.set(i.ResourceType, i)
})

const BW_COLORS = Object.freeze({
    GOOD: "#8fd16b",
    MUTED: "#b5b5b5",
    TEXT_STRONG: "#ffffff",
    TICK: "#1d2433",
    OWNED: "rgb(113, 255, 77)",
    NEW_BG: "#f2c75c",
    ENROUTE_BG: "#5d5230"
});

// "Show N on the way" / "Show N out of range": kept for the rest of the game session (not saved across game restarts).
const NEW_FILTER_KEY = "BW_NEW_RESOURCE";

const showToggleState = { showEnRoute: false, showOutOfRange: false };

const LOG_PREFIX = "[BigWestTradeScreen]";
const warned = new Set();
function warnOnce(key, error) {
    if (warned.has(key)) {
        return;
    }
    warned.add(key);
    console.warn(`${LOG_PREFIX} ${key}: ${error}`);
}

/** A stable key of a game city id ({ owner, id, type }); "" for a missing or invalid id. */
function cityKey(id) {
    if (!id || typeof id.owner !== "number" || typeof id.id !== "number" || id.owner < 0 || id.id < 0) {
        return "";
    }
    return `${id.owner}:${id.id}`;
}

function resourceTypesOf(items, into) {
    for (const item of items ?? []) {
        const type = GameInfo.Resources.lookup(item?.uniqueResource?.resource)?.ResourceType;
        if (type) {
            into.add(type);
        }
    }
}

/** Resource types the local player owns: the player's list plus what each city has assigned. */
function readOwnedResources() {
    const owned = new Set();
    try {
        const player = Players.get(GameContext.localPlayerID);
        try {
            resourceTypesOf(player?.Resources?.getResources(), owned);
        } catch (error) {
            warnOnce("player resources unreadable", error);
        }
        try {
            for (const city of player?.Cities?.getCities() ?? []) {
                resourceTypesOf(city?.Resources?.getAssignedResources(), owned);
            }
        } catch (error) {
            warnOnce("city resources unreadable", error);
        }
    } catch (error) {
        warnOnce("no local player", error);
    }
    return owned;
}

/**
 * The player's merchants that already have a destination, grouped by the city they walk to:
 * Map(cityKey -> { count, turns }), turns = fewest turns left (null when unknown).
 */
function readMerchantsEnRoute() {
    const byCity = new Map();
    try {
        const units = Players.get(GameContext.localPlayerID)?.Units?.getUnits() ?? [];
        for (const unit of units) {
            try {
                if (!GameInfo.Units.lookup(unit.type)?.MakeTradeRoute) {
                    continue;
                }
                const destination = Units.getQueuedOperationDestination(unit.id);
                if (!destination) {
                    continue;
                }
                const key = cityKey(GameplayMap.getOwningCityFromXY(destination.x, destination.y));
                if (!key) {
                    continue;
                }
                let turns = null;
                try {
                    const turnList = Units.getPathTo(unit.id, destination)?.turns;
                    if (turnList && turnList.length) {
                        turns = turnList[turnList.length - 1];
                    }
                } catch (error) {
                    warnOnce("merchant path unreadable", error);
                }
                const entry = byCity.get(key) ?? { count: 0, turns: null };
                entry.count += 1;
                if (Number.isFinite(turns) && turns > 0 && (entry.turns === null || turns < entry.turns)) {
                    entry.turns = turns;
                }
                byCity.set(key, entry);
            } catch (error) {
                warnOnce("merchant unreadable", error);
            }
        }
    } catch (error) {
        warnOnce("merchants unreadable", error);
    }
    return byCity;
}

class TradeRouteChooser extends Panel {
    static _activeChooser;
    tradeRoutes;
    isModern = Game.age == Database.makeHash("AGE_MODERN");
    isExploration = Game.age == Database.makeHash("AGE_EXPLORATION");
    frame = document.createElement("fxs-subsystem-frame");
    sortOrder = document.createElement("fxs-selector");
    routesListEl = document.createElement("fxs-vslot");
    gamePadFooter = document.createElement("div");
    selectedUnitID = UI.Player.getHeadSelectedUnit();
    selectedEl;
    selectedRoute;
    tradeRouteBanner;
    confirmButton = document.createElement("fxs-hero-button");
    sortMode = "LOC_TRADE_LENS_SORT_BY_YIELD";
    navigateInputListener = this.onNavigateInput.bind(this);
    activeDeviceTypeListener = this.updateInputDeviceType.bind(this);
    engineInputListener = this.onEngineInput.bind(this);
    interfaceModeListener = this.onInterfaceModeChange.bind(this);
    subsystemFrameCloseListener = () => this.close();

    static get activeChooser() {
        return this._activeChooser;
    }

    constructor(root) {
        super(root);
        const defaultSortMode = "LOC_TRADE_LENS_SORT_BY_YIELD";
        this.leaderTracker = this.onSwitchLeaderActivate.bind(this);
        this.resourceTracker = this.onSwitchResourceActivate.bind(this);
        this.yieldTracker = this.onSwitchYieldActivate.bind(this);
        this.classTracker = this.onSwitchClassActivate.bind(this);

        this.frame = document.createElement("fxs-subsystem-frame");
        this.sortOrder = document.createElement("fxs-selector");
        this.routesListEl = document.createElement("fxs-vslot");
        this.selectedUnitID = UI.Player.getHeadSelectedUnit();
        this.confirmButton = document.createElement("fxs-hero-button");
        this.sortMode = defaultSortMode;
        this.navigateInputListener = this.onNavigateInput.bind(this);
        this.activeDeviceTypeListener = this.updateInputDeviceType.bind(this);
        this.engineInputListener = this.onEngineInput.bind(this);
        this.subsystemFrameCloseListener = () => this.close();
        this.ownedResources = readOwnedResources();
        this.merchantsEnRoute = readMerchantsEnRoute();
        this.tradeRoutes = TradeRoutesModel.getProjectedTradeRoutes().map((route) => ({
            route,
            element: this.createTradeRouteChooserItem(route)
        }));
        const fragment = document.createDocumentFragment();
        fragment.appendChild(this.frame);
        const titleContainer = document.createElement("div");
        titleContainer.classList.add("header-container");
        titleContainer.style.display = "flex";
        titleContainer.style.flexDirection = "row";
        titleContainer.setAttribute("data-slot", "header");
        this.frame.appendChild(titleContainer);
        const title = document.createElement("fxs-header");
        title.setAttribute("data-slot", "header");
        title.setAttribute("title", this.isModern ? "LOC_TRADE_LENS_TITLE_ALT" : "LOC_TRADE_LENS_TITLE");
        title.classList.add("px-12");
        title.style.marginLeft = "1rem";
        titleContainer.appendChild(title)

        const sortOptions = [{label: "LOC_TRADE_LENS_SORT_DEFAULT"}, {label: "LOC_TRADE_LENS_SORT_BY_LEADER"},
            {label: "LOC_TRADE_LENS_SORT_BY_RESOURCE"}, {label: "LOC_TRADE_LENS_SORT_BY_YIELD"}];
        const filterControlRow = document.createElement("div");
        filterControlRow.classList.add("flex", "flex-row", "mx-4", "mb-4");
        filterControlRow.style.alignItems = "center";
        filterControlRow.style.justifyContent = "space-between";
        filterControlRow.style.width = "calc(100% - 2rem)";
        this.frame.appendChild(filterControlRow);

        this.allFilterContainer = document.createElement("div");
        this.allFilterContainer.classList.add("flex", "flex-row");
        this.allFilterContainer.style.alignItems = "center";
        this.allFilterContainer.style.justifyContent = "flex-start";
        filterControlRow.appendChild(this.allFilterContainer);

        this.sortOrder.classList.add("font-body-lg");
        this.sortOrder.style.marginLeft = "auto";
        this.sortOrder.setAttribute("enable-shell-nav", "true");
        this.sortOrder.setAttribute("selected-item-index", `${sortOptions.findIndex(item => item.label === defaultSortMode)}`);
        this.sortOrder.whenComponentCreated((component) => component.updateSelectorItems(sortOptions));
        this.sortOrder.setAttribute("data-audio-focus-ref", "none");
        this.sortOrder.addEventListener("focus", () => {
          this.selectedEl = null;
          NavTray.removeGenericSelect();
        });
        filterControlRow.appendChild(this.sortOrder);

        this.setupShowToggles(this.frame);

        this.setupResourceSelector(this.frame)
        this.setupLeaderSelector(this.frame)
        this.setupUpdateSecondSorter()
        this.setupYieldSelector(this.frame)
        this.setupClassSelector(this.frame)

        this.updateSorterVisibilityByMode(this.sortMode);

        this.routesListEl.setAttribute("disable-focus-allowed", "true");
        this.routesListEl.classList.add("mx-3");
        this.frame.appendChild(this.routesListEl);
        this.confirmButton.classList.add("mx-7", "my-5");
        this.confirmButton.setAttribute("data-slot", "footer");
        this.confirmButton.setAttribute("disabled", "true");
        this.updateConfirmButton();
        this.confirmButton.addEventListener("action-activate", () => this.checkAndStartTradeRoute());
        this.gamePadFooter.setAttribute("data-slot", "footer");
        this.gamePadFooter.classList.add("size-6", "game-pad-footer");
        this.frame.appendChild(this.confirmButton);
        this.frame.appendChild(this.gamePadFooter);
        this.updateInputDeviceType();
        this.Root.appendChild(fragment);
    }

    updateConfirmButton() {
        const isTradeRouteValid = this.selectedRoute?.status == TradeRouteStatus.SUCCESS;
        const unit = this.getValidUnitSelection(this.selectedUnitID);
        const targetLocation = this.selectedRoute?.city.location;
        let canStartTradeRoute = false;
        if (unit && targetLocation) {
            this.initializeNavTrayCancelAction();
            const actionParams = {X: targetLocation.x, Y: targetLocation.y};
            canStartTradeRoute = Game.UnitCommands.canStart(unit.id, UnitCommandTypes.MAKE_TRADE_ROUTE, actionParams, false).Success;
        }
        // Show "Confirm" text if we are in modern age or the selected merchant is in range to begin the trade route
        const caption = this.isModern || canStartTradeRoute ? "LOC_TRADE_LENS_CONFIRM_ROUTE" : "LOC_TRADE_LENS_SEND_MERCHANT";
        this.confirmButton.setAttribute("caption", caption);
        const disabled = !unit || !isTradeRouteValid;
        this.confirmButton.setAttribute("disabled", disabled.toString());
        if (unit) {
            if (!this.selectedRoute) {
                this.confirmButton.setAttribute("data-tooltip-content", "LOC_TRADE_LENS_NO_TRADE_ROUTE_SELECTED");
            } else {
                this.confirmButton.setAttribute("data-tooltip-content", this.isModern || canStartTradeRoute ? "LOC_TRADE_LENS_CONFIRM_ROUTE_TOOLTIP" : "LOC_TRADE_LENS_SEND_MERCHANT_TOOLTIP");
            }
        } else {
            this.confirmButton.setAttribute("data-tooltip-content", "LOC_TRADE_LENS_NO_MERCHANT_SELECTED_TOOLTIP");
        }
    }

    onInitialize() {
        this.updateSorterVisibilityByMode(this.sortMode);
        this.applySort();
    }

    onAttach() {
        super.onAttach();
        engine.on("UnitSelectionChanged", this.onUnitSelectionChanged, this);
        this.Root.addEventListener("navigate-input", this.navigateInputListener);
        window.addEventListener("interface-mode-changed", this.interfaceModeListener);
        this.Root.addEventListener("engine-input", this.engineInputListener);
        this.frame.addEventListener("subsystem-frame-close", this.subsystemFrameCloseListener);
        window.addEventListener(ActiveDeviceTypeChangedEventName, this.activeDeviceTypeListener, true);
        TradeRouteChooser._activeChooser = this;
        window.dispatchEvent(new HideMiniMapEvent(true));
        Focus.setContextAwareFocus(this.routesListEl, this.Root);
    }

    onDetach() {
        super.onDetach();
        TradeRouteChooser._activeChooser = void 0;
        TradeRoutesModel.clearTradeRouteVfx();
        this.tradeRouteBanner?.remove();
        engine.off("UnitSelectionChanged", this.onUnitSelectionChanged, this);
        this.Root.removeEventListener("navigate-input", this.navigateInputListener);
        this.Root.removeEventListener("engine-input", this.engineInputListener);
        this.frame.removeEventListener("subsystem-frame-close", this.subsystemFrameCloseListener);
        window.removeEventListener(ActiveDeviceTypeChangedEventName, this.activeDeviceTypeListener, true);
        window.removeEventListener("interface-mode-changed", this.interfaceModeListener);
        window.dispatchEvent(new HideMiniMapEvent(false));
    }

    onUnitSelectionChanged({selected, unit}) {
        this.handleUnitSelectionChanged(selected ? unit : null);
    }

    handleUnitSelectionChanged(unitID) {
        if (this.getValidUnitSelection(unitID)) {
            this.initializeNavTrayCancelAction();
            this.selectedUnitID = unitID;
        }
        this.updateConfirmButton();
    }

    getValidUnitSelection(unitID) {
        if (!unitID) {
            return null;
        }
        const unit = Units.get(unitID);
        if (!unit) {
            return null;
        }
        const unitDefinition = GameInfo.Units.lookup(unit.type);
        if (!unitDefinition?.MakeTradeRoute) {
            return null;
        }
        return unit;
    }

    initializeNavTrayCancelAction() {
        NavTray.clear();
        const selctedUnit = UI.Player.getHeadSelectedUnit();
        if (selctedUnit && this.isModern) {
            NavTray.addOrUpdateGenericCancel();
        } else {
            NavTray.addOrUpdateGenericBack();
        }
    }

    onReceiveFocus() {
        super.onReceiveFocus();
        Focus.setContextAwareFocus(this.routesListEl, this.Root);
        NavTray.clear();
        if (this.isModern) {
            NavTray.addOrUpdateGenericAccept();
        }
        NavTray.addOrUpdateGenericCancel();
        if (this.isModern) {
            NavTray.addOrUpdateGenericSelect();
        }
        waitForLayout(() => {
            waitForLayout(() => {
                Focus.setContextAwareFocus(this.routesListEl, this.Root);
            });
        });
    }

    onLoseFocus() {
        super.onLoseFocus();
        NavTray.clear();
    }

    close(uiViewChangeMethod) {
        super.close(uiViewChangeMethod);
        if (LensManager.getActiveLens() != "fxs-default-lens") {
            LensManager.setActiveLens("fxs-default-lens");
        }
    }

    // close panel if unit move action is selected
    onInterfaceModeChange(event) {
        if (event.detail.newMode === "INTERFACEMODE_MOVE_TO") {
            this.close();
        }
    }

    onEngineInput(inputEvent) {
        if (inputEvent.detail.status != InputActionStatuses.FINISH) {
            return;
        }
        if (inputEvent.detail.name == "cancel" || inputEvent.detail.name == "sys-menu") {
            NavTray.clear();
            this.close();
            inputEvent.stopPropagation();
            inputEvent.preventDefault();
            return;
        }
        if (inputEvent.detail.name == "mousebutton-right") {
            NavTray.clear();
            this.close();
        }
    }

    onNavigateInput(event) {
        if (event.detail.status != InputActionStatuses.FINISH) {
            return;
        }
        const direction = event.getDirection();
        if (direction == InputNavigationAction.SHELL_PREVIOUS) {
            this.sortOrder.component.selectPrevious();
            Focus.setContextAwareFocus(this.routesListEl, this.Root);
            event.stopPropagation();
        } else if (direction == InputNavigationAction.SHELL_NEXT) {
            this.sortOrder.component.selectNext();
            Focus.setContextAwareFocus(this.routesListEl, this.Root);
            event.stopPropagation();
        }
    }

    updateInputDeviceType() {
        if (this.confirmButton) {
            this.confirmButton.classList.toggle("hidden", ActionHandler.isGamepadActive);
            this.gamePadFooter.classList.toggle("hidden", !ActionHandler.isGamepadActive);
        }
    }

    defaultSort(a, b) {
        const statusComparison = this.compareRouteStatus(a, b);
        if (statusComparison !== 0) {
            return statusComparison;
        }
        return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
    }

    leaderSort(a, b) {
        const statusComparison = this.compareRouteStatus(a, b);
        if (statusComparison !== 0) {
            return statusComparison;
        }
        if (this.leaderSortBy !== undefined && this.leaderSortBy !== null) {
            const leaderComparison = Number(this.routeMatchesLeader(b.route)) - Number(this.routeMatchesLeader(a.route));
            if (leaderComparison !== 0) {
                return leaderComparison;
            }
        }
        const totalYieldComparison = this.getTotalYieldCount(b.route) - this.getTotalYieldCount(a.route);
        if (totalYieldComparison !== 0) {
            return totalYieldComparison;
        }
        const payloadComparison = this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
        if (payloadComparison !== 0) {
            return payloadComparison;
        }
        const aLeader = a.route?.leaderName ?? "";
        const bLeader = b.route?.leaderName ?? "";
        const leaderNameComparison = aLeader.localeCompare(bLeader);
        if (leaderNameComparison !== 0) {
            return leaderNameComparison;
        }
        return (a.route?.city?.name ?? "").localeCompare(b.route?.city?.name ?? "");
    }

    resourceSort(a, b) {
        const statusComparison = this.compareRouteStatus(a, b);
        if (statusComparison !== 0) {
            return statusComparison;
        }
        if (this.resourceSortBy === "ALL" || typeof this.resourceSortBy !== "string" || this.resourceSortBy.length === 0) {
            return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
        }
        const aResourceCount = this.getRouteResourceCount(a.route, this.resourceSortBy);
        const bResourceCount = this.getRouteResourceCount(b.route, this.resourceSortBy);

        const resourceComparison = bResourceCount - aResourceCount;

        if (resourceComparison === 0) {
            return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
        }

        return resourceComparison;
    }

    modernResourceSort(a, b) {
        const statusComparison = this.compareRouteStatus(a, b);
        if (statusComparison !== 0) {
            return statusComparison;
        }
        if (this.resourceSortBy === "ALL" || typeof this.resourceSortBy !== "string" || this.resourceSortBy.length === 0) {
            return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
        }
        const distantLandsKey = this.resourceSortBy + "_DISTANT_LANDS";

        const getTotalCount = (route) => {
            const baseCount = this.getRouteResourceCount(route, this.resourceSortBy);
            const distantCount = this.getRouteResourceCount(route, distantLandsKey);
            return baseCount + distantCount;
        };

        const aResourceCount = getTotalCount(a.route);
        const bResourceCount = getTotalCount(b.route);
        const resourceComparison = bResourceCount - aResourceCount;

        if (resourceComparison === 0) {
            return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
        }

        return resourceComparison;
    }

    yieldSort(a, b) {
        const statusComparison = this.compareRouteStatus(a, b);
        if (statusComparison !== 0) {
            return statusComparison;
        }
        if (this.yieldSortBy === "ALL" || typeof this.yieldSortBy !== "string" || this.yieldSortBy.length === 0) {
            const totalYieldComparison = this.getTotalYieldCount(b.route) - this.getTotalYieldCount(a.route);
            if (totalYieldComparison !== 0) {
                return totalYieldComparison;
            }
            return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
        }
        const aYieldCount = this.yieldSortBy === NEW_FILTER_KEY ? this.getNewResourceCount(a.route) : this.getRouteYieldCount(a.route, this.yieldSortBy);
        const bYieldCount = this.yieldSortBy === NEW_FILTER_KEY ? this.getNewResourceCount(b.route) : this.getRouteYieldCount(b.route, this.yieldSortBy);
        const resourceComparison = bYieldCount - aYieldCount;

        if (resourceComparison === 0) {
            const aTotalYield = this.getTotalYieldCount(a.route);
            const bTotalYield = this.getTotalYieldCount(b.route);
            const totalYieldComparison = bTotalYield - aTotalYield;
            if (totalYieldComparison === 0) {
                return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
            }
            return totalYieldComparison;
        }
        return resourceComparison;
    }

    classSort(a, b) {
        const statusComparison = this.compareRouteStatus(a, b);
        if (statusComparison !== 0) {
            return statusComparison;
        }
        const aClassCount = this.getClassCount(a.route, this.classSortBy);
        const bClassCount = this.getClassCount(b.route, this.classSortBy);
        const resourceComparison = bClassCount - aClassCount;

        if (resourceComparison === 0) {
            return this.getPayloadCount(b.route) - this.getPayloadCount(a.route);
        }
        return resourceComparison;
    }

    compareRouteStatus(a, b) {
        return Number(b.route?.status == TradeRouteStatus.SUCCESS) - Number(a.route?.status == TradeRouteStatus.SUCCESS);
    }

    routeMatchesLeader(route) {
        return this.getRouteLeaderFilterKey(route) === this.leaderSortBy;
    }

    getRouteLeaderFilterKey(route) {
        return `${route?.leaderIcon ?? ""}|${route?.leaderName || "Villages"}`;
    }

    getRouteResourceCount(route, resourceType) {
        return Number(route?.resourceCount?.get(resourceType)?.count ?? 0);
    }

    getRouteYieldCount(route, yieldType) {
        const normalizedYieldType = this.normalizeYieldType(yieldType);
        if (!(route?.yieldCountMap instanceof Map)) {
            return this.getPayloadYieldCount(route, normalizedYieldType);
        }
        const lookupKeys = [
            yieldType,
            normalizedYieldType,
            normalizedYieldType ? `LOC_${normalizedYieldType}` : void 0,
        ].filter(key => typeof key === "string" && key.length > 0);

        for (const key of lookupKeys) {
            if (route.yieldCountMap.has(key)) {
                const yieldCount = this.getNumericValue(route.yieldCountMap.get(key));
                return yieldCount > 0 ? yieldCount : this.getPayloadYieldCount(route, normalizedYieldType);
            }
        }

        for (const key of lookupKeys) {
            for (const [entryKey, value] of route.yieldCountMap.entries()) {
                if (this.normalizeYieldType(entryKey) === this.normalizeYieldType(key)) {
                    const yieldCount = this.getNumericValue(value);
                    return yieldCount > 0 ? yieldCount : this.getPayloadYieldCount(route, normalizedYieldType);
                }
            }
        }

        return this.getPayloadYieldCount(route, normalizedYieldType);
    }

    getPayloadYieldCount(route, yieldType) {
        const normalizedYieldType = this.normalizeYieldType(yieldType);
        if (!normalizedYieldType) {
            return 0;
        }
        let totalYield = 0;
        for (const payload of route?.importPayloads ?? []) {
            totalYield += this.getPayloadYieldAmount(payload, normalizedYieldType);
        }
        return totalYield;
    }

    getPayloadYieldAmount(payload, yieldType) {
        const normalizedYieldType = this.normalizeYieldType(yieldType);
        const yieldName = normalizedYieldType.replace("YIELD_", "").replace(/_/g, " ");
        const sources = [payload?.Tooltip, payload?.Description, payload?.Name]
            .map(text => this.composeTooltipLine(text))
            .filter(Boolean);
        for (const source of sources) {
            const exactPattern = new RegExp(`([+-]?\\d+(?:\\.\\d+)?)\\s*(?:\\[[^\\]]*${normalizedYieldType}[^\\]]*\\]|\\{[^}]*${normalizedYieldType}[^}]*\\}|${normalizedYieldType}|${yieldName})`, "i");
            const exactMatch = source.match(exactPattern);
            if (exactMatch) {
                return Number(exactMatch[1]);
            }
            const hasYieldMarker = source.toLowerCase().includes(normalizedYieldType.toLowerCase()) || source.toLowerCase().includes(yieldName.toLowerCase());
            if (hasYieldMarker) {
                return 1;
            }
        }
        return 0;
    }

    normalizeYieldType(yieldType) {
        if (typeof yieldType !== "string") {
            return "";
        }
        const normalized = yieldType.trim();
        return normalized.startsWith("LOC_") ? normalized.substring(4) : normalized;
    }

    getNumericValue(value) {
        const directValue = Number(value);
        if (Number.isFinite(directValue)) {
            return directValue;
        }
        if (value && typeof value === "object") {
            if (value.count !== undefined) {
                const nestedCount = this.getNumericValue(value.count);
                if (Number.isFinite(nestedCount)) {
                    return nestedCount;
                }
            }
            if (value.amount !== undefined) {
                const nestedAmount = this.getNumericValue(value.amount);
                if (Number.isFinite(nestedAmount)) {
                    return nestedAmount;
                }
            }
        }
        return 0;
    }

    getTotalYieldCount(route) {
        let total = 0;
        if (route?.yieldCountMap instanceof Map) {
            for (const value of route.yieldCountMap.values()) {
                total += this.getNumericValue(value);
            }
            if (total > 0) {
                return total;
            }
        }
        const knownYieldTypes = ['YIELD_FOOD', 'YIELD_PRODUCTION', 'YIELD_GOLD', 'YIELD_SCIENCE', 'YIELD_CULTURE',
            'YIELD_HAPPINESS'];
        for (const yieldType of knownYieldTypes) {
            total += this.getPayloadYieldCount(route, yieldType);
        }
        return total;
    }

    getPayloadCount(route) {
        return Number(route?.importPayloads?.length ?? 0);
    }

    getClassCount(route, resourceClass) {
        if (!this.routeClassCounts) {
            this.routeClassCounts = new Map();
        }
        const cacheKey = route?.cityPlotIndex ?? route?.city?.name ?? route?.city?.id;
        if (cacheKey === undefined) {
            return 0;
        }
        const value = this.routeClassCounts.get(cacheKey);
        if (value !== undefined) {
            return value.get(resourceClass) || 0
        } else {
            const routeClasses = new Map();
            for (const payload of route?.importPayloads ?? []) {
                const resourceClassType = payload.ResourceClassType;
                routeClasses.set(resourceClassType, (routeClasses.get(resourceClassType) ?? 0) + 1);
            }
            this.routeClassCounts.set(cacheKey, routeClasses)
            return routeClasses.get(resourceClass) || 0
        }
    }

    applySort() {
        this.routeClassCounts = void 0;
        if (this.sortMode == "LOC_TRADE_LENS_SORT_DEFAULT") {
            if (this.classSortBy != 'ALL') {
                this.tradeRoutes.sort((a, b) => this.classSort(a, b));
            } else {
                this.tradeRoutes.sort((a, b) => this.defaultSort(a, b));
            }
        } else if (this.sortMode == "LOC_TRADE_LENS_SORT_BY_LEADER") {
            this.tradeRoutes.sort((a, b) => this.leaderSort(a, b));
        } else if (this.sortMode == "LOC_TRADE_LENS_SORT_BY_RESOURCE") {
            if (this.isModern) {
                this.tradeRoutes.sort((a, b) => this.modernResourceSort(a, b));
            } else {
                this.tradeRoutes.sort((a, b) => this.resourceSort(a, b));
            }
        } else if (this.sortMode == "LOC_TRADE_LENS_SORT_BY_YIELD") {
            this.tradeRoutes.sort((a, b) => this.yieldSort(a, b));
        }
        this.routesListEl.innerHTML = "";
        const hiddenRoutes = this.getHiddenRoutes();
        let selectedRouteStillVisible = false;
        for (const route of this.tradeRoutes) {
            if (!route.element || hiddenRoutes.has(route.route) || !this.routeMatchesActiveFilter(route.route)) {
                continue;
            }
            if (route.route === this.selectedRoute) {
                selectedRouteStillVisible = true;
            }
            this.routesListEl.appendChild(route.element);
        }
        if (!selectedRouteStillVisible && this.selectedRoute) {
            if (this.selectedEl) {
                this.selectedEl.component.selected = false;
            }
            this.selectedRoute = void 0;
            this.selectedEl = void 0;
            this.updateConfirmButton();
        }
    }

    /** Distinct resource types on the route that the empire does not own yet. */
    getNewResourceCount(route) {
        const types = new Set();
        for (const payload of route?.importPayloads ?? []) {
            if (payload?.ResourceType && !this.ownedResources.has(payload.ResourceType)) {
                types.add(payload.ResourceType);
            }
        }
        return types.size;
    }

    /** The "NEW" chip of the yield row: routes that bring at least one resource the empire lacks, most new first. */
    createNewResourceFilterChip() {
        const selectionElement = document.createElement("fxs-chooser-item");
        selectionElement.setAttribute("select-on-focus", "true");
        selectionElement.setAttribute("show-frame-on-hover", "false");
        selectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
        selectionElement.setAttribute("data-icon-id", NEW_FILTER_KEY);
        selectionElement.setAttribute("data-tooltip-content", "LOC_BW_TRADE_NEW_FILTER_TT");
        selectionElement.setAttribute("select-on-activate", "true");
        selectionElement.addEventListener("chooser-item-selected", this.yieldTracker);
        const holder = document.createElement("div");
        holder.classList.add("flex", "items-center", "justify-center", "size-10");
        const tag = document.createElement("div");
        tag.classList.add("font-body");
        tag.textContent = Locale.compose("LOC_BW_TRADE_NEW_TAG");
        Object.assign(tag.style, {
            fontSize: "0.7rem",
            fontWeight: "bold",
            lineHeight: "1",
            padding: "0.15rem 0.3rem",
            borderRadius: "0.15rem",
            backgroundColor: BW_COLORS.NEW_BG
        });
        tag.style.setProperty("color", BW_COLORS.TICK, "important");
        holder.appendChild(tag);
        selectionElement.appendChild(holder);
        return selectionElement;
    }

    isRouteBlocked(route) {
        return route?.status != TradeRouteStatus.SUCCESS;
    }

    getEnRouteInfo(route) {
        const key = cityKey(route?.city?.id);
        return key ? this.merchantsEnRoute.get(key) ?? null : null;
    }

    /**
     * Routes hidden by the "Show N on the way" / "Show N out of range" toggles. A route in both groups stays hidden while either box is
     * unticked. If every route would be hidden, nothing is hidden (an empty list is useless).
     */
    getHiddenRoutes() {
        const hidden = new Set();
        for (const item of this.tradeRoutes) {
            const route = item.route;
            if ((!showToggleState.showEnRoute && this.getEnRouteInfo(route)) || (!showToggleState.showOutOfRange && this.isRouteBlocked(route))) {
                hidden.add(route);
            }
        }
        if (hidden.size === this.tradeRoutes.length) {
            hidden.clear();
        }
        return hidden;
    }

    setupShowToggles(frame) {
        const enRouteCount = this.tradeRoutes.filter(item => this.getEnRouteInfo(item.route)).length;
        const outOfRangeCount = this.tradeRoutes.filter(item => this.isRouteBlocked(item.route)).length;
        const toggleRow = document.createElement("div");
        toggleRow.classList.add("flex", "flex-row", "flex-wrap", "mx-4", "mb-2");
        toggleRow.style.alignItems = "center";
        toggleRow.style.justifyContent = "center";
        if (enRouteCount > 0) {
            toggleRow.appendChild(this.createShowToggle("showEnRoute", "LOC_BW_TRADE_SHOW_ENROUTE", "LOC_BW_TRADE_SHOW_ENROUTE_TT", enRouteCount));
        }
        if (outOfRangeCount > 0) {
            toggleRow.appendChild(this.createShowToggle("showOutOfRange", "LOC_BW_TRADE_SHOW_RANGE", "LOC_BW_TRADE_SHOW_RANGE_TT", outOfRangeCount));
        }
        if (toggleRow.childElementCount > 0) {
            frame.appendChild(toggleRow);
        }
    }

    /** A hand-drawn checkbox (frame, filled green with a tick when checked) and its label, toggling `showToggleState[setting]`. */
    createShowToggle(setting, labelKey, tooltipKey, count) {
        const holder = document.createElement("fxs-activatable");
        holder.classList.add("flex", "flex-row", "items-center", "mx-2", "my-1", "cursor-pointer");
        holder.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
        holder.setAttribute("data-tooltip-content", tooltipKey);
        const mark = document.createElement("div");
        mark.classList.add("flex", "items-center", "justify-center");
        Object.assign(mark.style, {
            width: "0.9rem",
            height: "0.9rem",
            boxSizing: "border-box",
            borderRadius: "0.15rem",
            marginRight: "0.35rem",
            borderWidth: "0.1rem",
            borderStyle: "solid"
        });
        const tick = document.createElement("div");
        Object.assign(tick.style, {
            width: "0.25rem",
            height: "0.5rem",
            marginBottom: "0.1rem",
            borderStyle: "solid",
            borderColor: BW_COLORS.TICK,
            borderWidth: "0 0.1rem 0.1rem 0",
            transform: "rotate(45deg)"
        });
        mark.appendChild(tick);
        const label = document.createElement("div");
        label.classList.add("font-body-sm");
        label.style.whiteSpace = "nowrap";
        label.textContent = Locale.compose(labelKey, count);
        holder.appendChild(mark);
        holder.appendChild(label);
        const render = () => {
            const checked = showToggleState[setting];
            mark.style.borderColor = checked ? BW_COLORS.GOOD : BW_COLORS.MUTED;
            mark.style.backgroundColor = checked ? BW_COLORS.GOOD : "transparent";
            tick.style.display = checked ? "flex" : "none";
            label.style.color = checked ? BW_COLORS.TEXT_STRONG : BW_COLORS.MUTED;
        };
        render();
        holder.addEventListener("action-activate", () => {
            showToggleState[setting] = !showToggleState[setting];
            render();
            this.applySort();
        });
        return holder;
    }

    /** The mark on a resource icon: a gold NEW tag when the empire lacks the resource, a green dot when it owns it. */
    createOwnershipBadge(owned) {
        if (owned) {
            const dot = document.createElement("div");
            Object.assign(dot.style, {
                position: "absolute",
                right: "0",
                top: "0",
                width: "0.55rem",
                height: "0.55rem",
                borderRadius: "50%",
                backgroundColor: BW_COLORS.OWNED
            });
            return dot;
        }
        const tag = document.createElement("div");
        tag.classList.add("font-body");
        tag.textContent = Locale.compose("LOC_BW_TRADE_NEW_TAG");
        Object.assign(tag.style, {
            position: "absolute",
            right: "0",
            top: "0",
            fontSize: "0.55rem",
            fontWeight: "bold",
            lineHeight: "1",
            padding: "0.05rem 0.25rem",
            borderRadius: "0.15rem",
            backgroundColor: BW_COLORS.NEW_BG
        });
        tag.style.setProperty("color", BW_COLORS.TICK, "important");
        return tag;
    }

    /** A gold-ringed trade icon at the left of the city name, for a route a merchant is already walking to. */
    createEnRouteMark(tradeRoute) {
        const mark = document.createElement("div");
        mark.classList.add("flex", "items-center", "justify-center");
        Object.assign(mark.style, {
            position: "absolute",
            left: "-0.9rem",
            top: "-0.4rem",
            width: "1.6rem",
            height: "1.6rem",
            boxSizing: "border-box",
            borderRadius: "50%",
            border: "0.1rem solid " + BW_COLORS.NEW_BG,
            backgroundColor: BW_COLORS.ENROUTE_BG
        });
        const icon = document.createElement("fxs-icon");
        icon.style.width = "1.1rem";
        icon.style.height = "1.1rem";
        icon.setAttribute("data-icon-id", tradeRoute.statusIcon === "TRADE_ROUTE_SEA" ? "TRADE_ROUTE_SEA" : "TRADE_ROUTE_LAND");
        icon.setAttribute("data-icon-context", "TRADE");
        mark.appendChild(icon);
        return mark;
    }

    routeMatchesActiveFilter(route) {
        if (this.sortMode === "LOC_TRADE_LENS_SORT_BY_LEADER") {
            return this.leaderSortBy === "ALL" || this.leaderSortBy === undefined || this.leaderSortBy === null || this.leaderSortBy === "" || this.routeMatchesLeader(route);
        }
        if (this.sortMode === "LOC_TRADE_LENS_SORT_BY_RESOURCE") {
            if (this.resourceSortBy === "ALL" || typeof this.resourceSortBy !== "string" || this.resourceSortBy.length === 0) {
                return true;
            }
            const distantLandsKey = this.resourceSortBy + "_DISTANT_LANDS";
            return this.getRouteResourceCount(route, this.resourceSortBy) + this.getRouteResourceCount(route, distantLandsKey) > 0;
        }
        if (this.sortMode === "LOC_TRADE_LENS_SORT_BY_YIELD") {
            if (this.yieldSortBy === "ALL") {
                return true;
            }
            if (this.yieldSortBy === NEW_FILTER_KEY) {
                return this.getNewResourceCount(route) > 0;
            }
            return typeof this.yieldSortBy === "string"
                && this.yieldSortBy.length > 0
                && this.getRouteYieldCount(route, this.yieldSortBy) > 0;
        }
        if (this.sortMode === "LOC_TRADE_LENS_SORT_DEFAULT" && this.classSortBy !== "ALL") {
            return typeof this.classSortBy === "string" && this.getClassCount(route, this.classSortBy) > 0;
        }
        return true;
    }

    createTradeRouteChooserItem(tradeRoute) {
        const isInvalidRoute = tradeRoute.status != TradeRouteStatus.SUCCESS;
        const routeEle = document.createElement("fxs-chooser-item");
        routeEle.setAttribute("content-direction", "flex-col");
        routeEle.setAttribute("selectable-when-disabled", "true");
        routeEle.setAttribute("select-on-focus", "true");
        routeEle.setAttribute("select-on-activate", "true");
        routeEle.setAttribute("show-frame-on-hover", "false");
        routeEle.setAttribute("data-tooltip-content", this.getTradeRouteTooltipText(tradeRoute));
        routeEle.setAttribute("data-tooltip-anchor", "right");
        routeEle.setAttribute("data-tooltip-anchor-offset", "10");
        routeEle.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
        routeEle.setAttribute("disabled", isInvalidRoute.toString());
        routeEle.classList.add("mx-3", "my-1\\.5", "flex", "flex-col", "flex-auto");
        const routeContent = document.createElement("div");
        routeContent.classList.add("bigwest-trade-route-content", "flex", "flex-col", "flex-auto");
        routeContent.style.boxSizing = "border-box";
        routeContent.style.width = "100%";
        routeEle.appendChild(routeContent);
        const topInfo = document.createElement("div");
        topInfo.classList.add("flex", "flex-row", "mx-4", "mt-4");
        topInfo.style.position = "relative";
        routeContent.appendChild(topInfo);
        if (this.getEnRouteInfo(tradeRoute)) {
            topInfo.appendChild(this.createEnRouteMark(tradeRoute));
            routeEle.style.opacity = "0.8";
        }
        const leftInfo = document.createElement("div");
        leftInfo.classList.add("flex", "flex-col", "flex-auto");
        topInfo.appendChild(leftInfo);
        const cityName = document.createElement("fxs-header");
        cityName.classList.add("text-base");
        cityName.setAttribute("title", tradeRoute.city.name);
        cityName.setAttribute("filigree-style", "none");
        leftInfo.appendChild(cityName);
        const tradeAction = document.createElement("div");
        tradeAction.classList.add("font-body-sm", "mr-2");
        tradeAction.innerHTML = Locale.stylize(tradeRoute.statusText);
        leftInfo.appendChild(tradeAction);
        const rightInfo = document.createElement("div");
        rightInfo.classList.add("flex", "flex-row");
        topInfo.appendChild(rightInfo);
        const routeIcon = document.createElement("fxs-icon");
        routeIcon.classList.add("size-8");
        routeIcon.setAttribute("data-icon-id", tradeRoute.statusIcon);
        routeIcon.setAttribute("data-icon-context", "TRADE");
        rightInfo.appendChild(routeIcon);
        const leaderBg = document.createElement("div");
        leaderBg.classList.add("trade-route-chooser-leader-bg", "size-8", "relative");
        rightInfo.appendChild(leaderBg);
        const playerColor = UI.Color.getPlayerColors(tradeRoute.city.owner)?.primaryColor ?? {r: 0, g: 0, b: 0, a: 1};
        const playerColorCss = `rgb(${playerColor.r} ${playerColor.g} ${playerColor.b})`;
        const leaderColor = document.createElement("div");
        leaderColor.classList.add("trade-route-chooser-leader-color", "size-8");
        leaderColor.style.filter = `fxs-color-tint(${playerColorCss})`;
        leaderBg.appendChild(leaderColor);
        const leaderIcon = document.createElement("fxs-icon");
        leaderIcon.classList.add("size-8", "absolute", "inset-0");
        leaderIcon.setAttribute("data-icon-id", tradeRoute.leaderIcon);
        leaderIcon.setAttribute("data-icon-context", "CIRCLE_MASK");
        leaderBg.appendChild(leaderIcon);
        const payloadInfo = document.createElement("div");
        payloadInfo.classList.add("flex", "flex-row", "mx-4", "mb-4");
        routeContent.appendChild(payloadInfo);
        for (const payload of tradeRoute.importPayloads) {
            const resourceActivatable = document.createElement('fxs-activatable');
            resourceActivatable.setAttribute("data-audio-press-ref", "data-audio-select-press");
            resourceActivatable.classList.add('empire-resource', 'relative');
            resourceActivatable.classList.add('selected');
            resourceActivatable.setAttribute("tabindex", "-1");
            resourceActivatable.classList.add('city-resource', "mr-px", "hover\\:bg-secondary", "focus\\:bg-secondary");
            const isOwned = this.ownedResources.has(payload.ResourceType);
            const tooltipText = Locale.stylize("{1_Name: upper}[N]{2_Class}[N]{3_Tooltip}[N]{4_Owned}",
                payload.Name, Locale.compose("LOC_RESOURCECLASS_TOOLTIP_NAME",
                    Locale.compose("LOC_" + payload.ResourceClassType + "_NAME")), payload.Tooltip,
                Locale.compose(isOwned ? "LOC_BW_TRADE_RES_OWNED" : "LOC_BW_TRADE_RES_NEW"));
            resourceActivatable.setAttribute('data-tooltip-content', tooltipText);

            const payloadIcon = document.createElement("fxs-icon");
            payloadIcon.classList.add("size-10", "relative");
            payloadIcon.setAttribute("data-icon-id", payload.ResourceType);
            payloadIcon.setAttribute("data-icon-context", "RESOURCE");
            resourceActivatable.appendChild(payloadIcon);
            const payloadType = document.createElement("fxs-icon");
            const resourceTypeIcon = getResourceTypeIcon(payload, tradeRoute.city);
            if (resourceTypeIcon == "RESOURCECLASS_TREASURE_FLEET") {
                payloadType.classList.add("size-8", "absolute", "left-0", "-bottom-2");
            } else {
                payloadType.classList.add("size-4", "absolute", "left-0", "bottom-0");
            }
            payloadType.setAttribute("data-icon-id", resourceTypeIcon);
            payloadType.setAttribute("data-icon-context", "RESOURCECLASS");
            resourceActivatable.appendChild(payloadType);
            resourceActivatable.appendChild(this.createOwnershipBadge(isOwned));
            payloadInfo.appendChild(resourceActivatable);
        }
        routeEle.addEventListener("chooser-item-selected", (event) => {
            this.handleTradeRouteSelected(routeEle, tradeRoute);
            event.stopPropagation();
        });
        routeEle.addEventListener("action-activate", () => {
            this.checkAndStartTradeRoute();
        });
        return routeEle;
    }

    getTradeRouteTooltipText(tradeRoute) {
        const cityName = tradeRoute?.city?.name ?? "";
        const titleText = Locale.stylize("{1_Name: upper}", cityName);
        const routeDetails = [tradeRoute?.statusText, tradeRoute?.statusTooltip, tradeRoute?.statusTooltipReason, tradeRoute?.exportYieldsString,
            ...this.getEnRouteTooltipLines(tradeRoute)]
            .map(line => this.composeTooltipLine(line))
            .filter(Boolean)
            .filter((line, index, lines) => lines.indexOf(line) === index);
        if (routeDetails.length === 0) {
            return titleText;
        }
        return Locale.stylize(`${titleText}[N]${routeDetails.join("[N]")}`);
    }

    getEnRouteTooltipLines(tradeRoute) {
        const info = this.getEnRouteInfo(tradeRoute);
        if (!info) {
            return [];
        }
        const lines = [info.count > 1 ? Locale.compose("LOC_BW_TRADE_ENROUTE_MANY", info.count) : Locale.compose("LOC_BW_TRADE_ENROUTE_ONE")];
        if (info.turns) {
            lines.push(info.turns === 1 ? Locale.compose("LOC_BW_TRADE_ENROUTE_ARRIVES_ONE") : Locale.compose("LOC_BW_TRADE_ENROUTE_ARRIVES_MANY", info.turns));
        }
        return lines;
    }

    composeTooltipLine(line) {
        if (!line || typeof line !== "string") {
            return "";
        }
        if (line.startsWith("LOC_")) {
            return Locale.compose(line);
        }
        return line;
    }

    handleTradeRouteSelected(routeEle, tradeRoute) {
        UI.sendAudioEvent(Audio.getSoundTag("data-audio-trade-route-activate", "audio-trade-route-chooser"));
        Camera.lookAtPlot(tradeRoute.cityPlotIndex);
        if (this.selectedEl) {
            if (this.selectedEl == routeEle) {
                return;
            }
            this.selectedEl.component.selected = false;
        }
        this.selectedEl = routeEle;
        this.selectedRoute = tradeRoute;
        this.updateConfirmButton();
        NavTray.addOrUpdateGenericBack();
        const isValidRoute = tradeRoute.status == TradeRouteStatus.SUCCESS;
        const unit = this.getValidUnitSelection(this.selectedUnitID);
        if (isValidRoute && unit) {
            NavTray.addOrUpdateGenericSelect();
            this.showTradeRoutePathAndBanner();
        }
    }

    tryIssueMoveCommand(city) {
        const unit = this.getValidUnitSelection(this.selectedUnitID);
        if (!unit) {
            console.error("TradeRouteChooser: No valid unit selected to create a trade route with");
            return false;
        }
        this.initializeNavTrayCancelAction();
        const targetCityPlots = city.getPurchasedPlots();
        const distanceCache = /* @__PURE__ */ new Map();
        const locationCache = /* @__PURE__ */ new Map();
        targetCityPlots.sort((a, b) => {
            let distA = distanceCache.get(a);
            let distB = distanceCache.get(b);
            if (distA === void 0) {
                let locationA = locationCache.get(a);
                if (!locationA) {
                    locationA = GameplayMap.getLocationFromIndex(a);
                    locationCache.set(a, locationA);
                }
                distA = GameplayMap.getPlotDistance(unit.location.x, unit.location.y, locationA.x, locationA.y);
                distanceCache.set(a, distA);
            }
            if (distB === void 0) {
                let locationB = locationCache.get(b);
                if (!locationB) {
                    locationB = GameplayMap.getLocationFromIndex(b);
                    locationCache.set(b, locationB);
                }
                distB = GameplayMap.getPlotDistance(unit.location.x, unit.location.y, locationB.x, locationB.y);
                distanceCache.set(b, distB);
            }
            return distA - distB;
        });
        for (const plotIndex of targetCityPlots) {
            const location = locationCache.get(plotIndex) ?? GameplayMap.getLocationFromIndex(plotIndex);
            const pathTo = Units.getPathTo(unit.id, location);
            if (pathTo.plots.length === 0) {
                continue;
            }
            const success = WorldInput.requestMoveOperation(unit.id, {X: location.x, Y: location.y});
            if (success) {
                return true;
            }
        }
        return false;
    }

    showTradeRoutePathAndBanner() {
        TradeRoutesModel.clearTradeRouteVfx();
        this.tradeRouteBanner?.remove();
        if (this.selectedRoute) {
            TradeRoutesModel.showTradeRouteVfx(this.selectedRoute.pathPlots);
            this.tradeRouteBanner = document.createElement("trade-route-banner");
      this.tradeRouteBanner.whenComponentCreated((banner) => {
        banner.routeInfo = this.selectedRoute;
      });
      UnitFlagManager.instance.Root.appendChild(this.tradeRouteBanner);
        }
    }

    checkAndStartTradeRoute(checkOnly = false) {
        if (!this.selectedRoute) {
            console.log(`TradeRouteChooser: No route to create a trade with`);
            return false;
        }
        const selectedUnitID = UI.Player.getHeadSelectedUnit();
        if (!selectedUnitID) {
            console.log("TradeRouteChooser: No merchant selected to create a trade route with");
            return false;
        }
        const targetLocation = this.selectedRoute.city.location;
        const actionParams = {X: targetLocation.x, Y: targetLocation.y};
        if (checkOnly) {
            return !this.isModern || Game.UnitCommands.canStart(selectedUnitID, UnitCommandTypes.MAKE_TRADE_ROUTE, actionParams, false).Success;
        } else {
            let commandValid = Game.UnitCommands.canStart(selectedUnitID, UnitCommandTypes.MAKE_TRADE_ROUTE, actionParams, false).Success;
            if (commandValid) {
                Game.UnitCommands.sendRequest(selectedUnitID, UnitCommandTypes.MAKE_TRADE_ROUTE, actionParams);
            } else {
                commandValid = this.tryIssueMoveCommand(this.selectedRoute.city);
            }
            InterfaceMode.switchToDefault();
            this.close();
            return commandValid;
        }
    }

    setupLeaderSelector(frame) {
        const leadersByKey = new Map();
        this.tradeRoutes.forEach(item => {
            const route = item.route;
            const owner = route?.city?.owner;
            const key = this.getRouteLeaderFilterKey(route);
            if (owner === undefined || owner === null || leadersByKey.has(key)) {
                return;
            }
            const playerColor = UI.Color.getPlayerColors(owner)?.primaryColor ?? {r: 0, g: 0, b: 0, a: 1};
            leadersByKey.set(key, {
                key,
                owner,
                leaderIcon: route?.leaderIcon ?? "",
                leaderName: route?.leaderName || "Villages",
                playerColor
            });
        });

        const leaders = Array.from(leadersByKey.values()).sort((a, b) => a.leaderName.localeCompare(b.leaderName));
        this.leaderSortBy = "ALL";

        this.leaderSelector = document.createElement("div");
        this.leaderSelector.classList.add("flex", "flex-row", "mx-4", "mb-4");
        this.leaderSelector.style.justifyContent = "center";
        frame.appendChild(this.leaderSelector);

        const allSelectionElement = document.createElement("fxs-chooser-item");
        allSelectionElement.setAttribute("select-on-focus", "true");
        allSelectionElement.setAttribute("show-frame-on-hover", "false");
        allSelectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
        allSelectionElement.setAttribute("data-leader-key", "ALL");
        allSelectionElement.setAttribute("data-tooltip-content", "All");
        allSelectionElement.setAttribute("select-on-activate", "true");
        allSelectionElement.addEventListener("chooser-item-selected", this.leaderTracker);
        this.leaderAllSelectionElement = allSelectionElement;
        this.leaderSelectionComponent = allSelectionElement;
        allSelectionElement.whenComponentCreated((component) => {
            component.selected = true;
        });
        allSelectionElement.classList.add("hidden");
        this.allFilterContainer.appendChild(allSelectionElement);
        const allDescription = document.createElement("div");
        allDescription.classList.add("text-center", "mx-2\\.5", "font-body-sm");
        allDescription.style.width = "2.5rem";
        allDescription.style.minWidth = "2.5rem";
        allDescription.style.height = "2.5rem";
        allDescription.style.display = "flex";
        allDescription.style.alignItems = "center";
        allDescription.style.justifyContent = "center";
        allDescription.style.textAlign = "center";
        allDescription.innerHTML = "All";
        allSelectionElement.appendChild(allDescription);

        for (const leader of leaders) {
            const selectionElement = document.createElement("fxs-chooser-item");
            selectionElement.setAttribute("select-on-focus", "true");
            selectionElement.setAttribute("show-frame-on-hover", "false");
            selectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
            selectionElement.setAttribute("data-leader-key", leader.key);
            selectionElement.setAttribute("data-tooltip-content", leader.leaderName);
            selectionElement.setAttribute("select-on-activate", "true");
            selectionElement.addEventListener("chooser-item-selected", this.leaderTracker);
            this.leaderSelector.appendChild(selectionElement);

            const leaderBg = document.createElement("div");
            leaderBg.classList.add("trade-route-chooser-leader-bg", "size-10", "relative");
            selectionElement.appendChild(leaderBg);

            const playerColorCss = `rgb(${leader.playerColor.r} ${leader.playerColor.g} ${leader.playerColor.b})`;
            const leaderColor = document.createElement("div");
            leaderColor.classList.add("trade-route-chooser-leader-color", "size-10");
            leaderColor.style.filter = `fxs-color-tint(${playerColorCss})`;
            leaderBg.appendChild(leaderColor);

            if (leader.leaderIcon) {
                const leaderIcon = document.createElement("fxs-icon");
                leaderIcon.classList.add("size-10", "absolute", "inset-0");
                leaderIcon.setAttribute("data-icon-id", leader.leaderIcon);
                leaderIcon.setAttribute("data-icon-context", "CIRCLE_MASK");
                leaderBg.appendChild(leaderIcon);
            }
        }
        this.leaderSelector.classList.add("hidden");
    }

    setupResourceSelector(frame) {
        let resourceTypes = new Set();

        this.tradeRoutes.forEach(item => {
            if (item.route?.resourceCount instanceof Map) {
                for (const key of item.route.resourceCount.keys()) {
                    if (typeof key === "string") {
                        resourceTypes.add(key);
                    }
                }
            }
        });

        resourceTypes = Array.from(resourceTypes).filter(resource => typeof resource === "string" && !(resource.includes("DISTANT_LANDS")));

        const resourceOptions = new Map();
        for (const resource of resourceTypes) {
            const resourceMeta = resourceTableMap.get(resource) ?? { Name: "Resource", ResourceClassType: "RESOURCECLASS_BONUS", Tooltip: " " };
            const resourceSimple = resource.replace("RESOURCE_", "");
            const displayText = resourceSimple.charAt(0).toUpperCase() + resourceSimple.slice(1).toLowerCase();
            const resourceClassType = resourceMeta.ResourceClassType || "RESOURCECLASS_BONUS";

            if (!resourceOptions.has(resourceClassType)) {
                resourceOptions.set(resourceClassType, []);
            }

            resourceOptions.get(resourceClassType).push({
                key: resource,
                label: displayText,
                meta: resourceMeta,
                classType: resourceClassType,
            });
        }

        for (const group of resourceOptions.values()) {
            group.sort((a, b) => a.label.localeCompare(b.label));
        }

        const classOrder = ["RESOURCECLASS_BONUS", "RESOURCECLASS_CITY", "RESOURCECLASS_EMPIRE"];
        const orderedClassTypes = classOrder.filter((classType) => resourceOptions.has(classType));
        for (const classType of resourceOptions.keys()) {
            if (!orderedClassTypes.includes(classType)) {
                orderedClassTypes.push(classType);
            }
        }

        this.resourceSortBy = "ALL";

        this.resourceSelector = document.createElement("div");
        this.resourceSelector.classList.add("flex", "flex-col", "mx-4", "mb-4");
        this.resourceSelector.style.alignItems = "center";
        frame.appendChild(this.resourceSelector);
        const limiter = 8;
        const allSelectionElement = document.createElement("fxs-chooser-item");
        allSelectionElement.setAttribute("select-on-focus", "true");
        allSelectionElement.setAttribute("show-frame-on-hover", "false");
        allSelectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
        allSelectionElement.setAttribute("data-icon-id", "ALL");
        allSelectionElement.setAttribute("data-tooltip-content", "All");
        allSelectionElement.setAttribute("select-on-activate", "true");
        allSelectionElement.addEventListener("chooser-item-selected", this.resourceTracker);
        this.resourceAllSelectionElement = allSelectionElement;
        this.resourceSelectionComponent = allSelectionElement;
        allSelectionElement.whenComponentCreated((component) => {
            component.selected = true;
        });
        const allDescription = document.createElement("div");
        allDescription.classList.add("text-center", "mx-2\\.5", "font-body-sm");
        allDescription.style.width = "2.5rem";
        allDescription.style.minWidth = "2.5rem";
        allDescription.style.height = "2.5rem";
        allDescription.style.display = "flex";
        allDescription.style.alignItems = "center";
        allDescription.style.justifyContent = "center";
        allDescription.style.textAlign = "center";
        allDescription.innerHTML = "All";
        allSelectionElement.appendChild(allDescription);
        allSelectionElement.classList.add("hidden");
        this.allFilterContainer.appendChild(allSelectionElement);

        const classNameFallbacks = {
            RESOURCECLASS_BONUS: "Bonus",
            RESOURCECLASS_CITY: "City",
            RESOURCECLASS_EMPIRE: "Empire"
        };

        for (const classType of orderedClassTypes) {
            const resourcesInClass = resourceOptions.get(classType);
            if (!resourcesInClass || resourcesInClass.length === 0) {
                continue;
            }

            const classContainer = document.createElement("div");
            classContainer.classList.add("flex", "flex-col", "mx-4", "mb-4", "w-full");

            const classLabel = document.createElement("div");
            classLabel.classList.add("mx-1", "mb-2", "font-body-sm");
            classLabel.style.display = "flex";
            classLabel.style.justifyContent = "center";
            classLabel.style.width = "100%";
            classLabel.style.alignItems = "center";
            const localizedClassLabel = Locale.compose("LOC_" + classType + "_NAME");
            const fallbackLabel = classNameFallbacks[classType] || classType.replace("RESOURCECLASS_", "").replace("_", " ");
            const safeClassLabel = (localizedClassLabel && !localizedClassLabel.startsWith("LOC_"))
                ? localizedClassLabel
                : fallbackLabel;
            classLabel.textContent = safeClassLabel;
            classContainer.appendChild(classLabel);

            let i = 0;
            let gridLine = document.createElement("div");
            gridLine.classList.add("flex", "flex-row", "mx-4", "mb-4");
            gridLine.style.justifyContent = "center";

            for (const resourceSelection of resourcesInClass) {
                if (i >= limiter) {
                    classContainer.appendChild(gridLine);
                    gridLine = document.createElement("div");
                    gridLine.classList.add("flex", "flex-row", "mx-4", "mb-4");
                    gridLine.style.justifyContent = "center";
                    i = 0;
                }

                const selectionElement = document.createElement("fxs-chooser-item");
                selectionElement.setAttribute("select-on-focus", "true");
                selectionElement.setAttribute("show-frame-on-hover", "false");
                selectionElement.setAttribute('data-tooltip-anchor', "right");
                selectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
                selectionElement.setAttribute("data-icon-id", resourceSelection.key);
                selectionElement.setAttribute("select-on-activate", "true");
                const classTypeText = resourceSelection.classType;
                const tooltipText = Locale.stylize("{1_Name: upper}[N]{2_Class}[N]{3_Tooltip}",
                    resourceSelection.meta.Name ?? resourceSelection.key, Locale.compose("LOC_RESOURCECLASS_TOOLTIP_NAME",
                        Locale.compose("LOC_" + classTypeText + "_NAME")), resourceSelection.meta.Tooltip ?? " ");
                selectionElement.setAttribute('data-tooltip-content', tooltipText);
                selectionElement.addEventListener('chooser-item-selected', this.resourceTracker);

                const resourceIcon = document.createElement("fxs-icon");
                resourceIcon.classList.add("size-10", "relative");
                resourceIcon.setAttribute("data-icon-id", resourceSelection.key);
                resourceIcon.setAttribute("data-icon-context", "RESOURCE");
                selectionElement.appendChild(resourceIcon);

                i += 1;
                gridLine.appendChild(selectionElement);
            }

            classContainer.appendChild(gridLine);
            this.resourceSelector.appendChild(classContainer);
        }

        this.resourceSelector.classList.add("hidden");
    }

    setupYieldSelector(frame) {
        const yieldTypes = new Set([]);
        this.tradeRoutes.forEach(item => {
            if (item.route?.yieldCountMap instanceof Map) {
                for (const [key, value] of item.route.yieldCountMap.entries()) {
                    const canonicalYieldType = this.normalizeYieldType(key);
                    const normalizedYieldAmount = this.getNumericValue(value);
                    if (canonicalYieldType.length > 0 && normalizedYieldAmount > 0) {
                        yieldTypes.add(canonicalYieldType);
                    }
                }
            }
        });

        // Predefined order
        const order = ['YIELD_FOOD', 'YIELD_PRODUCTION', 'YIELD_GOLD', 'YIELD_SCIENCE', 'YIELD_CULTURE',
            'YIELD_HAPPINESS'];

        const orderedYields = [...order];

        // Then add remaining items that weren't in the predefined order
        yieldTypes.forEach(item => {
            const canonicalYieldType = this.normalizeYieldType(item);
            if (canonicalYieldType.length > 0 && !orderedYields.includes(canonicalYieldType)) {
                orderedYields.push(canonicalYieldType);
            }
        });
        this.yieldSortBy = "ALL";

        this.yieldSelector = document.createElement("div");
        this.yieldSelector.classList.add("flex", "flex-row", "mx-4", "mb-4");
        this.yieldSelector.style.justifyContent = "center";
        frame.appendChild(this.yieldSelector);
        const allSelectionElement = document.createElement("fxs-chooser-item");
        allSelectionElement.setAttribute("select-on-focus", "true");
        allSelectionElement.setAttribute("show-frame-on-hover", "false");
        allSelectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
        allSelectionElement.setAttribute("data-icon-id", "ALL");
        allSelectionElement.setAttribute("data-tooltip-content", "All");
        allSelectionElement.setAttribute("select-on-activate", "true");
        allSelectionElement.addEventListener("chooser-item-selected", this.yieldTracker);
        this.yieldAllSelectionElement = allSelectionElement;
        this.yieldSelectionComponent = allSelectionElement;
        allSelectionElement.whenComponentCreated((component) => {
            component.selected = true;
        });
        allSelectionElement.classList.add("hidden");
        this.allFilterContainer.appendChild(allSelectionElement);
        const allDescription = document.createElement("div");
        allDescription.classList.add("text-center", "mx-2\\.5", "font-body-sm");
        allDescription.style.width = "2.5rem";
        allDescription.style.minWidth = "2.5rem";
        allDescription.style.height = "2.5rem";
        allDescription.style.display = "flex";
        allDescription.style.alignItems = "center";
        allDescription.style.justifyContent = "center";
        allDescription.style.textAlign = "center";
        allDescription.innerHTML = "All";
        allSelectionElement.appendChild(allDescription);
        this.yieldSelector.appendChild(this.createNewResourceFilterChip());
        for (const yieldType of orderedYields) {
            const selectionElement = document.createElement("fxs-chooser-item");
            selectionElement.setAttribute("select-on-focus", "true");
            selectionElement.setAttribute("show-frame-on-hover", "false");
            selectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
            selectionElement.setAttribute("data-icon-id", yieldType);
            selectionElement.setAttribute("data-tooltip-content", this.getYieldFilterTooltipText(yieldType));
            selectionElement.setAttribute("select-on-activate", "true");
            selectionElement.addEventListener('chooser-item-selected', this.yieldTracker);
            this.yieldSelector.appendChild(selectionElement);
            const yieldTypeIcon = document.createElement("fxs-icon");
            yieldTypeIcon.classList.add("size-10", "relative");
            yieldTypeIcon.setAttribute("data-icon-id", yieldType);
            yieldTypeIcon.setAttribute("data-icon-context", "DEFAULT");
            selectionElement.appendChild(yieldTypeIcon);
        }
        this.yieldSelector.classList.add("hidden");
    }

    getYieldFilterTooltipText(yieldType) {
        const localizationKey = `LOC_${yieldType}_NAME`;
        const localizedName = Locale.compose(localizationKey);
        if (localizedName && localizedName !== localizationKey) {
            return localizedName;
        }
        return yieldType.replace("YIELD_", "").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
    }

    updateSorterVisibilityByMode(sortMode) {
        if (!this.resourceSelector || !this.leaderSelector || !this.yieldSelector || !this.classSelector) {
            return;
        }
        this.updateAllFilterVisibility(sortMode);
        if (sortMode === "LOC_TRADE_LENS_SORT_BY_RESOURCE") {
            this.resourceSelector.classList.remove("hidden");
            this.leaderSelector.classList.add("hidden");
            this.yieldSelector.classList.add("hidden");
            this.classSelector.classList.add("hidden");
            return;
        }
        if (sortMode === "LOC_TRADE_LENS_SORT_BY_LEADER") {
            this.leaderSelector.classList.remove("hidden");
            this.resourceSelector.classList.add("hidden");
            this.yieldSelector.classList.add("hidden");
            this.classSelector.classList.add("hidden");
            return;
        }
        if (sortMode === "LOC_TRADE_LENS_SORT_BY_YIELD") {
            this.yieldSelector.classList.remove("hidden");
            this.leaderSelector.classList.add("hidden");
            this.resourceSelector.classList.add("hidden");
            this.classSelector.classList.add("hidden");
            return;
        }
        if (sortMode === "LOC_TRADE_LENS_SORT_DEFAULT") {
            this.classSelector.classList.remove("hidden");
            this.resourceSelector.classList.add("hidden");
            this.leaderSelector.classList.add("hidden");
            this.yieldSelector.classList.add("hidden");
            return;
        }
        this.resourceSelector.classList.add("hidden");
        this.leaderSelector.classList.add("hidden");
        this.yieldSelector.classList.add("hidden");
        this.classSelector.classList.add("hidden");
    }

    updateAllFilterVisibility(sortMode) {
        this.resourceAllSelectionElement?.classList.add("hidden");
        this.leaderAllSelectionElement?.classList.add("hidden");
        this.yieldAllSelectionElement?.classList.add("hidden");
        this.classAllSelectionElement?.classList.add("hidden");

        if (sortMode === "LOC_TRADE_LENS_SORT_BY_RESOURCE") {
            this.resourceAllSelectionElement?.classList.remove("hidden");
        } else if (sortMode === "LOC_TRADE_LENS_SORT_BY_LEADER") {
            this.leaderAllSelectionElement?.classList.remove("hidden");
        } else if (sortMode === "LOC_TRADE_LENS_SORT_BY_YIELD") {
            this.yieldAllSelectionElement?.classList.remove("hidden");
        } else if (sortMode === "LOC_TRADE_LENS_SORT_DEFAULT") {
            this.classAllSelectionElement?.classList.remove("hidden");
        }
    }

    setupClassSelector(frame) {
        const resourceClasses = ['RESOURCECLASS_BONUS', 'RESOURCECLASS_CITY', 'RESOURCECLASS_EMPIRE']
        if (this.isModern) {
            resourceClasses.push('RESOURCECLASS_FACTORY')
        }
        if (this.isExploration) {
            resourceClasses.push('RESOURCECLASS_TREASURE')
        }

        this.classSortBy = 'ALL';

        this.classSelector = document.createElement("div");
        this.classSelector.classList.add("flex", "flex-row", "mx-4", "mb-4");
        this.classSelector.style.justifyContent = "center";
        frame.appendChild(this.classSelector);

        const allSelectionElement = document.createElement("fxs-chooser-item");
        allSelectionElement.setAttribute("select-on-focus", "true");
        allSelectionElement.setAttribute("show-frame-on-hover", "false");
        allSelectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
        allSelectionElement.setAttribute("data-icon-id", "ALL");
        allSelectionElement.setAttribute("data-tooltip-content", "All");
        allSelectionElement.setAttribute("select-on-activate", "true");
        allSelectionElement.addEventListener('chooser-item-selected', this.classTracker);
        this.classAllSelectionElement = allSelectionElement;
        this.classSelectionComponent = allSelectionElement;
        allSelectionElement.whenComponentCreated((component) => {
            component.selected = true;
        });
        allSelectionElement.classList.add("hidden");
        const description = document.createElement("div");
        description.classList.add("text-center", "mx-2\\.5", "font-body-sm");
        description.style.width = "2.5rem";
        description.style.minWidth = "2.5rem";
        description.style.height = "2.5rem";
        description.style.display = "flex";
        description.style.alignItems = "center";
        description.style.justifyContent = "center";
        description.style.textAlign = "center";
        description.innerHTML = 'All';
        allSelectionElement.appendChild(description);
        this.allFilterContainer.appendChild(allSelectionElement);

        for (const classType of resourceClasses) {
            const selectionElement = document.createElement("fxs-chooser-item");
            selectionElement.setAttribute("select-on-focus", "true");
            selectionElement.setAttribute("show-frame-on-hover", "false");
            selectionElement.setAttribute("data-audio-group-ref", "audio-trade-route-chooser");
            selectionElement.setAttribute("data-icon-id", classType);                   // dont work
            selectionElement.setAttribute("select-on-activate", "true");
            selectionElement.addEventListener('chooser-item-selected', this.classTracker);
            const tooltipText = Locale.compose(`LOC_${classType}_NAME`)
            selectionElement.setAttribute('data-tooltip-content', tooltipText);
            this.classSelector.appendChild(selectionElement);
            const classTypeIcon = document.createElement("fxs-icon");
            classTypeIcon.classList.add("size-10", "relative");
            classTypeIcon.setAttribute("data-icon-id", classType);
            classTypeIcon.setAttribute("data-icon-context", "RESOURCECLASS");
            selectionElement.appendChild(classTypeIcon);
        }
    }

    setupUpdateSecondSorter() {
        this.sortOrder.addEventListener("dropdown-selection-change", (ev) => {
            this.sortMode = ev.detail.selectedItem?.label ?? "LOC_TRADE_LENS_SORT_DEFAULT";
            this.updateSorterVisibilityByMode(this.sortMode);
            this.applySort();
        });
    }

    onSwitchLeaderActivate(event) {
        const target = event.currentTarget;
        if (target && this.leaderSelectionComponent != target) {
            if (this.leaderSelectionComponent) {
                this.leaderSelectionComponent.component.selected = false;
            }
            this.leaderSelectionComponent = target;
            if (event.target instanceof HTMLElement) {
                this.leaderSortBy = target.getAttribute('data-leader-key');
                this.applySort();
            }
        }
    }

    onSwitchResourceActivate(event) {
        const target = event.currentTarget;
        if (target && this.resourceSelectionComponent != target) {
            if (this.resourceSelectionComponent) {
                this.resourceSelectionComponent.component.selected = false;
            }
            this.resourceSelectionComponent = target;
            if (event.target instanceof HTMLElement) {
                this.resourceSortBy = target.getAttribute('data-icon-id');
                this.applySort();
            }
        }
    }

    onSwitchYieldActivate(event) {
        const target = event.currentTarget;
        if (target && this.yieldSelectionComponent != target) {
            if (this.yieldSelectionComponent) {
                this.yieldSelectionComponent.component.selected = false;
            }
            this.yieldSelectionComponent = target;
            if (event.target instanceof HTMLElement) {
                this.yieldSortBy = target.getAttribute('data-icon-id');
                this.applySort();
            }
        }
    }

    onSwitchClassActivate(event) {
        const target = event.currentTarget;
        if (target && this.classSelectionComponent != target) {
            if (this.classSelectionComponent) {
                this.classSelectionComponent.component.selected = false;
            }
            this.classSelectionComponent = target;
            if (event.target instanceof HTMLElement) {
                this.classSortBy = target.getAttribute('data-icon-id');
                this.applySort();
            }
        }
    }

}

Controls.define("trade-route-chooser", {
    createInstance: TradeRouteChooser,
    description: "Select and get info on trade routes.",
    classNames: ["trade-route-chooser", "top-12"],
    styles: [styles],
    tabIndex: -1
});
NarrativePopupManager.addIgnoredPanelClass("trade-route-chooser");

//# sourceMappingURL=trade-route-chooser.js.map
