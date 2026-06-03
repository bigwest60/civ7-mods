import { Icon } from '/core/ui/utilities/utilities-image.js';
import { ComponentID } from '/core/ui/utilities/utilities-component-id.js';
import { STATIC_WONDER_DEFINITIONS, STATIC_WONDER_UNLOCKS } from '/bigwests-wonder-screen/code/wonder-static-data.js';

const getPerfNow = () => globalThis.performance?.now?.() ?? Date.now();
const logPerfDuration = (label, start, details = '') => {
    const duration = (getPerfNow() - start).toFixed(1);
    console.log(`bigwests-wonder-screen perf: ${label} ${duration}ms${details ? ` ${details}` : ''}`);
};

const HEALTH_STORAGE_KEY = 'bigwest-wonder-screen:model-health';
const getSafeRequestFrame = callback => {
    if (typeof window.requestAnimationFrame == 'function') {
        return window.requestAnimationFrame(callback);
    }
    return window.setTimeout(callback, 16);
};
const getSafeCancelFrame = handle => {
    if (typeof window.cancelAnimationFrame == 'function') {
        window.cancelAnimationFrame(handle);
    }
    else {
        window.clearTimeout(handle);
    }
};
const writeHealthMarker = (tag, error) => {
    try {
        const marker = { tag, at: (new Date()).toISOString() };
        if (error instanceof Error) {
            marker.message = error.message;
            marker.stack = error.stack;
        }
        window.localStorage?.setItem(HEALTH_STORAGE_KEY, JSON.stringify(marker));
    }
    catch (_) {
    }
};

export class WonderScreenModel {
    constructor() {
        this._availableWonders = [];
        this._completedWonders = new Map();
        this._wondersBuildableByCity = new Map();
        this._wondersInProgress = new Map();
        this._wonderData = [];
        this._kanbanEnemyData = [];
        this._kanbanBuildingData = [];
        this._kanbanReadyData = [];
        this._kanbanNoSiteData = [];
        this._kanbanLockedData = [];
        this._kanbanBuiltData = [];
        this._ageWonderSummary = [];
        this._completedSortMode = 'chronological';
        this._attributeFilter = 'all';
        this.kanbanEnemyCount = 0;
        this.kanbanBuildingCount = 0;
        this.kanbanReadyCount = 0;
        this.kanbanNoSiteCount = 0;
        this.kanbanLockedCount = 0;
        this.kanbanBuiltCount = 0;
        this._constructibleIconCache = new Map();
        this._compactBonusCache = new Map();
        this._cultureVictoryHash = undefined;
        this.markNeedsRefresh('init');

        // Model version number for external compatibility such as claimed-wonders-notation mod
        this._version = 2;
        this._screenOpen = false;
        this._isInitialized = false;
        this._refreshHandle = 0;
        this._healthWarnings = new Set();
        this._warnedEventWarnings = new Set();
        this._pendingEventRefresh = false;
        this._onEventUpdate = this.onEventUpdate.bind(this);
        this._onConstructibleAdded = this.onConstructibleAddedToMap.bind(this);
        this._onConstructibleVisibilityChanged = this.onConstructibleVisibilityChanged.bind(this);
        this._onWonderCompleted = this.onWonderCompleted.bind(this);
        this._onCultureTreeRevealed = this.onCultureTreeRevealed.bind(this);
    }

    normalizeId(value) {
        const parsed = Number.parseInt(value, 10);
        return Number.isFinite(parsed) ? parsed : -1;
    }

    warnOnce(tag, ...args) {
        if (this._healthWarnings.has(tag)) {
            return;
        }
        this._healthWarnings.add(tag);
        console.warn(`bigwests-wonder-screen: ${tag}`, ...args);
    }

    reportError(tag, error) {
        this.warnOnce(tag, error);
        writeHealthMarker(tag, error);
    }

    getLocalPlayerId() {
        return this.normalizeId(GameContext?.localPlayerID);
    }

    getPlayerIdFromEvent(event) {
        return this.normalizeId(event?.playerID ?? event?.player ?? event?.PlayerID ?? event?.Player);
    }

    getConstructibleTypeFromEvent(event) {
        return event?.constructibleType
            ?? event?.ConstructibleType
            ?? event?.Data?.constructibleType
            ?? this.lookupConstructibleTypeFromComponentId(event?.constructible ?? event?.constructibleID ?? event?.constructibleId ?? event?.ComponentID);
    }

    getConstructibleByComponentID(componentId) {
        return Constructibles?.getByComponentID?.(componentId) ?? null;
    }

    lookupConstructibleTypeFromComponentId(componentId) {
        return this.getConstructibleByComponentID(componentId)?.type ?? null;
    }

    getLocationFromEvent(event) {
        const loc = event?.location ?? event?.loc ?? event?.Location ?? event?.Position;
        const x = loc?.x ?? loc?.X;
        const y = loc?.y ?? loc?.Y;
        if (Number.isFinite(x) && Number.isFinite(y)) {
            return { x, y };
        }
        return null;
    }

    getConstructibleTable() {
        return GameInfo?.Constructibles;
    }

    getPlayer(playerId) {
        return Players?.get?.(playerId) ?? null;
    }

    getCity(cityId) {
        return Cities?.get?.(cityId) ?? null;
    }

    getMapCityFromXY(location) {
        if (!GameplayMap?.getOwningCityFromXY || !location || !Number.isFinite(location.x) || !Number.isFinite(location.y)) {
            return null;
        }
        try {
            return GameplayMap.getOwningCityFromXY(location.x, location.y);
        }
        catch (error) {
            this.reportError('failed to read owning city', error);
            return null;
        }
    }

    getMapRevealedState(cityId, location) {
        if (!GameplayMap?.getRevealedState || !location || !Number.isFinite(this.getLocalPlayerId())) {
            return RevealedStates?.HIDDEN ?? 0;
        }
        try {
            return GameplayMap.getRevealedState(this.getLocalPlayerId(), location.x, location.y);
        }
        catch (error) {
            this.reportError('failed to read map reveal state', error);
            return RevealedStates?.HIDDEN ?? 0;
        }
    }

    getMapConstructibles(location) {
        const mapConstructibles = MapConstructibles?.getConstructibles;
        if (!mapConstructibles || !location || !Number.isFinite(location.x) || !Number.isFinite(location.y)) {
            return [];
        }
        try {
            return MapConstructibles.getConstructibles(location.x, location.y) ?? [];
        }
        catch (error) {
            this.reportError('failed to get map constructibles', error);
            return [];
        }
    }

    getHeadSelectedCity() {
        return UI?.Player?.getHeadSelectedCity?.() ?? null;
    }

    getBuildableWondersForCity(city) {
        const cityOps = Game?.CityOperations;
        const operationTypes = CityOperationTypes;
        const queryTypes = CityQueryType;
        if (!cityOps?.canStartQuery || !operationTypes?.BUILD || !queryTypes?.Constructible || !city?.id) {
            return [];
        }
        try {
            return cityOps.canStartQuery(city.id, CityOperationTypes.BUILD, CityQueryType.Constructible);
        }
        catch (error) {
            this.reportError('failed to query city wonder buildability', error);
            return [];
        }
    }

    getLocalPlayerCity() {
        const player = this.getPlayer(this.getLocalPlayerId());
        return player ?? null;
    }

    markNeedsRefresh(source) {
        this._needsOpenRefresh = true;
        this.queueRefresh(source);
    }

    queueRefresh(source = 'event') {
        this._needsOpenRefresh = true;
        if (!this._isInitialized) {
            return;
        }

        if (!this._screenOpen) {
            return;
        }

        if (this._refreshHandle) {
            return;
        }
        this._refreshHandle = getSafeRequestFrame(() => {
            this._refreshHandle = 0;
            this._pendingEventRefresh = false;
            this.update();
        });
    }

    clearRefreshRequest() {
        if (!this._refreshHandle) {
            return;
        }
        getSafeCancelFrame(this._refreshHandle);
        this._refreshHandle = 0;
        this._pendingEventRefresh = false;
    }

    onEventUpdate(event) {
        this.markNeedsRefresh(`event:${event?.type ?? 'unknown'}`);
    }

    setScreenOpen(isOpen) {
        const next = !!isOpen;
        if (this._screenOpen === next) {
            return;
        }
        this._screenOpen = next;
        if (!next) {
            this.clearRefreshRequest();
        }
        if (this._screenOpen && this._needsOpenRefresh) {
            this.queueRefresh('screen-open');
        }
    }

    get wonderData() {
        return this._wonderData;
    }

    get kanbanEnemyData() {
        return this._kanbanEnemyData;
    }

    get kanbanBuildingData() {
        return this._kanbanBuildingData;
    }

    get kanbanReadyData() {
        return this._kanbanReadyData;
    }

    get kanbanNoSiteData() {
        return this._kanbanNoSiteData;
    }

    get kanbanLockedData() {
        return this._kanbanLockedData;
    }

    get kanbanBuiltData() {
        return this._kanbanBuiltData;
    }

    get ageWonderSummary() {
        return this._ageWonderSummary;
    }

    setCompletedSortMode(sortMode) {
        const normalizedSortMode = sortMode == 'alpha' ? 'alpha' : 'chronological';
        if (this._completedSortMode == normalizedSortMode) {
            return false;
        }
        this._completedSortMode = normalizedSortMode;
        this.sortWonderData();
        if (this.onUpdate) {
            this.onUpdate(this);
        }
        return true;
    }

    setSortMode(sortMode) {
        this.setCompletedSortMode(sortMode);
    }

    setAttributeFilter(attributeFilter) {
        const validFilters = ['all', 'cultural', 'economic', 'militaristic', 'scientific'];
        const normalizedFilter = validFilters.includes(attributeFilter) ? attributeFilter : 'all';
        if (this._attributeFilter == normalizedFilter) {
            return false;
        }
        this._attributeFilter = normalizedFilter;
        this.updateAttributeFilterMatches();
        if (this.onUpdate) {
            this.onUpdate(this);
        }
        return true;
    }

    wonderMatchesAttributeFilter(attributeTypes) {
        return this._attributeFilter == 'all'
            || attributeTypes.includes(this._attributeFilter);
    }

    updateAttributeFilterMatches() {
        for (const entry of this._wonderData) {
            entry.matchesAttributeFilter = this.wonderMatchesAttributeFilter(entry.attributeTypes ?? []);
        }
    }

    updateKanbanCounts() {
        this._kanbanEnemyData = [];
        this._kanbanBuildingData = [];
        this._kanbanReadyData = [];
        this._kanbanNoSiteData = [];
        this._kanbanLockedData = [];
        this._kanbanBuiltData = [];
        this.kanbanEnemyCount = 0;
        this.kanbanBuildingCount = 0;
        this.kanbanReadyCount = 0;
        this.kanbanNoSiteCount = 0;
        this.kanbanLockedCount = 0;
        this.kanbanBuiltCount = 0;

        for (const entry of this._wonderData) {
            if (entry.completed) {
                this._kanbanBuiltData.push(entry);
                this.kanbanBuiltCount++;
                continue;
            }
            if (entry.isNonPlayerConstructing) {
                this._kanbanEnemyData.push(entry);
                this.kanbanEnemyCount++;
            }
            else if (entry.isPlayerConstructing) {
                this._kanbanBuildingData.push(entry);
                this.kanbanBuildingCount++;
            }
            else if (entry.isBuildable) {
                this._kanbanReadyData.push(entry);
                this.kanbanReadyCount++;
            }
            else if (entry.isBlocked) {
                this._kanbanNoSiteData.push(entry);
                this.kanbanNoSiteCount++;
            }
            else if (!entry.isUnlocked) {
                this._kanbanLockedData.push(entry);
                this.kanbanLockedCount++;
            }
        }
    }

    /**
     * Singleton accessor
     */
    static getInstance() {
        if (!WonderScreenModel._Instance) {
            WonderScreenModel._Instance = new WonderScreenModel();
        }
        return WonderScreenModel._Instance;
    }

    static HasWonder(x, y) {
        const constructibles = MapConstructibles?.getConstructibles?.(x, y) ?? [];
        for (let i = 0; i < constructibles.length; i++) {
            const constructibleID = constructibles[i];
            const existingConstructible = Constructibles?.getByComponentID?.(constructibleID);
            if (!existingConstructible?.type) {
                continue;
            }

            const constructibleDef = GameInfo?.Constructibles?.lookup?.(existingConstructible.type);
            if (constructibleDef != null && constructibleDef.ConstructibleClass == "WONDER") {
                const localPlayerId = GameContext?.localPlayerID;
                const revealedState = localPlayerId != null ? GameplayMap?.getRevealedState?.(localPlayerId, x, y) ?? (RevealedStates?.HIDDEN ?? 0) : (RevealedStates?.HIDDEN ?? 0);
                return { wonder: constructibleDef.ConstructibleType, complete: existingConstructible.complete, visible: revealedState, constructibleId: existingConstructible.id?.id ?? constructibleID?.id ?? null };
            }
        }

        return null;
    }

    onWonderCompleted(event) {
        const constructibleType = this.getConstructibleTypeFromEvent(event);
        if (!constructibleType) {
            return;
        }
        const wonder = this.lookupGameInfo('Wonders', constructibleType);
        if (!wonder) {
            return;
        }
        const location = this.getLocationFromEvent(event);
        if (!location) {
            return;
        }
        const owningCityID = this.getMapCityFromXY(location);
        if (!owningCityID) {
            return;
        }
        const revealedState = this.getMapRevealedState(owningCityID, location);
        const wonderInfo = WonderScreenModel.HasWonder(location.x, location.y);

        const city = this.getCity(owningCityID);
        if (!city) {
            return;
        }
        const player = this.getPlayer(owningCityID.owner);
        if (!player) {
            return;
        }
        const leaderType = player.leaderType;
        const leader = this.lookupGameInfo('Leaders', leaderType);
        if (!leader) {
            return;
        }
        const data = { wonder: wonder, city: owningCityID, cityName: city.name, leaderName: leader.Name, owningPlayerId: owningCityID.owner, visible: revealedState, constructibleId: wonderInfo?.constructibleId ?? null, completionTurn: Game.turn };
        this._completedWonders.set(wonder.ConstructibleType, data);
        this._wondersInProgress.delete(wonder.ConstructibleType);
        this._wondersBuildableByCity.delete(wonder.ConstructibleType);
        this.markNeedsRefresh('wonder-completed');
    }

    onConstructibleAddedToMap(event) {
        const constructibleType = this.getConstructibleTypeFromEvent(event);
        const constructibleInfo = this.lookupGameInfo('Constructibles', constructibleType);
        if (!constructibleInfo || constructibleInfo.ConstructibleClass != 'WONDER') {
            return;
        }
        const location = this.getLocationFromEvent(event);
        if (!location) {
            return;
        }
        const owningCityID = this.getMapCityFromXY(location);
        if (!owningCityID) {
            return;
        }
        const revealedState = this.getMapRevealedState(owningCityID, location);
        const completed = (event?.percentComplete ?? 0) == 100;
        const wonderInfo = WonderScreenModel.HasWonder(location.x, location.y);

        const wonder = constructibleInfo.ConstructibleType;
        const city = this.getCity(owningCityID);
        if (!city) {
            return;
        }
        const player = this.getPlayer(owningCityID.owner);
        if (!player) {
            return;
        }
        const leaderType = player.leaderType;
        const leader = this.lookupGameInfo('Leaders', leaderType);
        const leaderName = leader?.Name ?? leaderType ?? '';
        const data = { wonder: wonder, city: owningCityID, cityName: city.name, leaderName: leaderName, owningPlayerId: owningCityID.owner, visible: revealedState, constructibleId: wonderInfo?.constructibleId ?? null };
        if (!completed) {
            if (!this._wondersInProgress.has(wonder)) {
                this._wondersInProgress.set(wonder, []);
            }
            this._wondersInProgress.get(wonder).push(data);
        }
        else {
            this._completedWonders.set(wonder, data);
        }
        this.markNeedsRefresh('constructible-added');
    }


    onConstructibleVisibilityChanged(event) {
        const constructibleType = this.getConstructibleTypeFromEvent(event);
        const constructibleInfo = this.lookupGameInfo('Constructibles', constructibleType);
        if (constructibleInfo?.ConstructibleClass != 'WONDER') {
            return;
        }

        const existingConstructible = this.getConstructibleByComponentID(
            event?.constructible ?? event?.constructibleID ?? event?.constructibleId ?? event?.ComponentID ?? event?.Data?.constructible
        );
        if (!existingConstructible) {
            return;
        }
        const location = this.getLocationFromEvent(event);
        const owningCityID = this.getMapCityFromXY(location);
        const revealedState = this.getMapRevealedState(owningCityID, location);
        if (existingConstructible.complete) {
            let data = this._completedWonders.get(constructibleType);
            if (!data) {
                return;
            }
            // Use event visibility as getRevealedState doesn't seem to be up to date yet.
            data.visible = event?.visibility ?? revealedState;
            this._completedWonders.set(constructibleType, data);
            this.markNeedsRefresh('constructible-visibility-complete');
            return;
        }

        let inProgressWonders = this._wondersInProgress.get(constructibleType);
        if (!inProgressWonders) {
            return;
        }
        if (!owningCityID) {
            return;
        }
        for (let i = 0; i < inProgressWonders.length; ++i) {
            let wonderData = inProgressWonders[i];
            if (ComponentID.isMatch(wonderData.city, owningCityID)) {
                if (wonderData.visible != revealedState) {
                    // constructible visiblity changed is also called when placing constructibles
                    // don't needlessly recalc our model if the visibility isn't changing
                    inProgressWonders[i].visible = revealedState;
                    this._wondersInProgress.set(constructibleType, inProgressWonders);
                    this.markNeedsRefresh('constructible-visibility-progress');
                }
                break;
            }
        }
    }


    updateBuildableWonders() {
        const start = getPerfNow();
        this._wondersBuildableByCity = new Map();
        const completedWondersData = [...this._completedWonders.values()];
        const incompleteWonders = this._availableWonders.filter(w => !completedWondersData.some(c => c.wonder == w.ConstructibleType));
        const incompleteWonderTypes = new Set(incompleteWonders.map(w => w.ConstructibleType));
        const selectedCityID = this.getHeadSelectedCity();

        const player = this.getPlayer(this.getLocalPlayerId());
        if (!player?.Cities) {
            logPerfDuration('updateBuildableWonders', start, '(no player cities)');
            return;
        }
        const cities = player.Cities.getCities();
        if (!Array.isArray(cities)) {
            logPerfDuration('updateBuildableWonders', start, '(no cities list)');
            return;
        }
        let queriedCities = 0;
        let queryResults = 0;
        let validWonderEntries = 0;

        for (let city of cities) {
            if (city.isTown) {
                continue;
            }

            queriedCities++;
            const cityQueryResults = this.getBuildableWondersForCity(city);
            queryResults += cityQueryResults.length;
            for (const { index, result } of cityQueryResults) {
                if (!result) {
                    continue;
                }
                const constructible = this.lookupGameInfo('Constructibles', index);
                if (!constructible || constructible.ConstructibleClass != "WONDER" || !incompleteWonderTypes.has(constructible.ConstructibleType)) {
                    continue;
                }

                const possibleLocations = [];
                result.Plots?.forEach(plot => possibleLocations.push(plot));
                result.ExpandUrbanPlots?.forEach(plot => possibleLocations.push(plot));
                const inProgress = result.InProgress ?? false;
                const canPlace = (result.Success ?? false) && possibleLocations.length > 0 && !result.InQueue && !result.InsufficientFunds;

                if (inProgress || canPlace) {
                    validWonderEntries++;
                    const wonderType = constructible.ConstructibleType;
                    const validCities = this._wondersBuildableByCity.get(wonderType) ?? [];
                    const turns = city.BuildQueue.getTurnsLeft(wonderType);
                    const isSelected = selectedCityID ? ComponentID.isMatch(city.id, selectedCityID) : false;
                    const data = { city: city.id, inProgress: inProgress, turns: turns, isSelected: isSelected, placements: possibleLocations.length };
                    validCities.push(data);
                    this._wondersBuildableByCity.set(wonderType, validCities);
                }
            }
        }
        logPerfDuration('updateBuildableWonders', start, `(cities=${cities.length}, queried=${queriedCities}, queryResults=${queryResults}, wonderEntries=${validWonderEntries})`);
    }

    intializeCompletedWonders() {
        this._completedWonders = new Map();
        this._wondersInProgress = new Map();
        const width = GameplayMap?.getGridWidth?.();
        const height = GameplayMap?.getGridHeight?.();
        if (!Number.isFinite(width) || !Number.isFinite(height)) {
            return;
        }
        for (let x = 0; x < width; x++) {
            for (let y = 0; y < height; y++) {
                let wonderInfo = WonderScreenModel.HasWonder(x, y);
                if (wonderInfo != null) {
                    let wonder = wonderInfo.wonder;

                    const owningCityID = this.getMapCityFromXY({x, y});

                    const city = this.getCity(owningCityID);
                    if (!city) {
                        continue;
                    }
                    const player = this.getPlayer(owningCityID.owner);
                    if (!player) {
                        continue;
                    }
                    const leaderType = player.leaderType;
                    const leader = this.lookupGameInfo('Leaders', leaderType);
                    const data = {
                        wonder: wonder,
                        city: owningCityID,
                        cityName: city.name,
                        leaderName: leader?.Name ?? '',
                        owningPlayerId: owningCityID.owner,
                        visible: wonderInfo.visible,
                        constructibleId: wonderInfo.constructibleId,
                    };

                    if (wonderInfo.complete) {
                        this._completedWonders.set(wonder, data);
                    }
                    else {
                        if (!this._wondersInProgress.has(wonder)) {
                            this._wondersInProgress.set(wonder, []);
                        }
                        this._wondersInProgress.get(wonder).push(data);
                    }
                }
            }
        }
    }

    initialize() {
        console.log(`bigwests-wonder-screen: WonderScreenModel::initialize`);
        this._availableWonders = [];
        const constructibles = this.getGameInfoRows('Constructibles', row => row.ConstructibleClass == 'WONDER');
        for (const constructible of constructibles) {
            this.ensureAvailableWonder(constructible.ConstructibleType, constructible.Age);
        }

        this.getGameInfoRows('Wonders').forEach(wonderInfo => {
            const constructibleType = this.getGameInfoType(wonderInfo, 'ConstructibleType', 'Type');
            if (constructibleType) {
                this.ensureAvailableWonder(constructibleType, wonderInfo.Age, wonderInfo);
            }
        });

        STATIC_WONDER_DEFINITIONS.forEach(wonderInfo => this.ensureAvailableWonder(wonderInfo.ConstructibleType, wonderInfo.Age, wonderInfo));

        this.intializeCompletedWonders();
        this.initializeUnlockData();
        this.updateBuildableWonders();
        this.rebuildWonderData();
        this._needsOpenRefresh = false;

        this._isInitialized = true;

        if (!engine?.on) {
            this.warnOnce('engine event registration unavailable');
            this._isInitialized = true;
            return;
        }
        engine.on("WonderCompleted", this._onWonderCompleted, this);
        engine.on('ConstructibleAddedToMap', this._onConstructibleAdded, this);
        engine.on('ConstructibleVisibilityChanged', this._onConstructibleVisibilityChanged, this);
        engine.on('CultureTreeRevealed', this._onCultureTreeRevealed, this);
        engine.on('CityAddedToMap', this._onEventUpdate, this);
        engine.on('CityRemovedFromMap', this._onEventUpdate, this);
        engine.on('CityTileOwnershipChanged', this._onEventUpdate, this);
        engine.on('CitySelectionChanged', this._onEventUpdate, this);
        engine.on('CityProductionChanged', this._onEventUpdate, this);
        engine.on('CityProductionQueueChanged', this._onEventUpdate, this);

    }

    onCultureTreeRevealed(event) {
        if (!event) {
            return;
        }
        if (this.getPlayerIdFromEvent(event) == this.getLocalPlayerId()) {
            this.initalizeUnlocksForTree(event.tree);
            this.markNeedsRefresh('culture tree revealed');
        }
    }

    addUnlockData(wonder, unlockData) {
        if (!wonder || !unlockData?.node) {
            return;
        }
        if (!wonder.unlocks) {
            wonder.unlocks = [];
        }
        const alreadyTracked = wonder.unlocks.some(existingUnlock => existingUnlock.node == unlockData.node
            && existingUnlock.depth == unlockData.depth
            && existingUnlock.requiredTraitType == unlockData.requiredTraitType
            && existingUnlock.notTraitType == unlockData.notTraitType
            && existingUnlock.treeType == unlockData.treeType);
        if (!alreadyTracked) {
            wonder.unlocks.push(unlockData);
        }
    }

    initalizeUnlocksForTree(tree) {
        const localPlayerId = this.getLocalPlayerId();
        const treeObject = Game?.ProgressionTrees?.getTree?.(localPlayerId, tree);
        if (!treeObject) {
            return;
        }
        for (let eNode of treeObject?.nodes ?? []) {
            const nodeInfo = GameInfo.ProgressionTreeNodes.lookup(eNode.nodeType);
            if (!nodeInfo) {
                continue;
            }
            const nodeData = Game.ProgressionTrees.getNode(localPlayerId, eNode.nodeType);
            if (!nodeData) {
                continue;
            }
            const unlockedWonders = this.getUnlockedWonders(nodeData);
            if (unlockedWonders.length > 0) {
                unlockedWonders.forEach(w => {
                    let data = this.ensureAvailableWonder(w.wonder, this.getAgeTypeFromProgressionSource(nodeInfo.ProgressionTree, nodeInfo.ProgressionTreeNodeType));
                    const unlockData = {node: nodeInfo.ProgressionTreeNodeType, nodeName: nodeInfo.Name, depth: w.unlockDepth, requiredTraitType: w.requiredTraitType, notTraitType: w.notTraitType, treeType: nodeInfo.ProgressionTree};
                    this.addUnlockData(data, unlockData);

                });
            }
        }
    }

    initializeGlobalWonderUnlockData() {
        const unlockRows = this.getGameInfoRows('ProgressionTreeNodeUnlocks');
        for (const unlockInfo of unlockRows) {
            if (!unlockInfo || unlockInfo.Hidden || unlockInfo.TargetKind != "KIND_CONSTRUCTIBLE") {
                continue;
            }
            const constructibleInfo = this.lookupGameInfo('Constructibles', unlockInfo.TargetType);
            const targetType = constructibleInfo?.ConstructibleType ?? unlockInfo.TargetType;
            if ((!constructibleInfo || constructibleInfo.ConstructibleClass != "WONDER") && !`${targetType}`.startsWith('WONDER_')) {
                continue;
            }
            const nodeInfo = this.lookupGameInfo('ProgressionTreeNodes', unlockInfo.ProgressionTreeNodeType);
            const wonder = this.ensureAvailableWonder(targetType, this.getAgeTypeFromProgressionSource(nodeInfo?.ProgressionTree, unlockInfo.ProgressionTreeNodeType));
            this.addUnlockData(wonder, {
                node: nodeInfo?.ProgressionTreeNodeType ?? unlockInfo.ProgressionTreeNodeType,
                nodeName: nodeInfo?.Name,
                depth: unlockInfo.UnlockDepth,
                requiredTraitType: unlockInfo.RequiredTraitType,
                notTraitType: unlockInfo.NotTraitType,
                treeType: nodeInfo?.ProgressionTree,
            });
        }

        STATIC_WONDER_UNLOCKS.forEach(staticUnlock => {
            const nodeInfo = this.lookupGameInfo('ProgressionTreeNodes', staticUnlock.node);
            const treeType = nodeInfo?.ProgressionTree ?? staticUnlock.treeType;
            const wonder = this.ensureAvailableWonder(staticUnlock.targetType, staticUnlock.age ?? this.getAgeTypeFromProgressionSource(treeType, staticUnlock.node));
            this.addUnlockData(wonder, {
                node: nodeInfo?.ProgressionTreeNodeType ?? staticUnlock.node,
                nodeName: nodeInfo?.Name ?? staticUnlock.nodeName,
                depth: staticUnlock.depth ?? 1,
                requiredTraitType: staticUnlock.requiredTraitType,
                notTraitType: staticUnlock.notTraitType,
                treeType: treeType,
            });
        });
    }

    initializeUnlockData() {
        console.log(`bigwests-wonder-screen: initalizeUnlockData`);
        this.initializeGlobalWonderUnlockData();
        const player = this.getPlayer(this.getLocalPlayerId());
        if (!player) {
            return;
        }

        if (player.Techs?.getTreeType) {
            this.initalizeUnlocksForTree(player.Techs.getTreeType());
        }

        const cultureTrees = player.Culture?.getAvailableTrees?.() ?? [];
        for (let treeType of cultureTrees) {
            this.initalizeUnlocksForTree(treeType);
        }
    }

    getUnlockedWonders(nodeData) {
        let unlockedWonders = [];
        const unlockIndices = nodeData?.unlockIndices ?? [];
        for (let i of unlockIndices) {
            const unlockInfo = GameInfo.ProgressionTreeNodeUnlocks[i];
            if (unlockInfo && !unlockInfo.Hidden) {
                if (unlockInfo.TargetKind == "KIND_CONSTRUCTIBLE") {
                    let targetType = unlockInfo.TargetType;
                    const constructibleInfo = this.lookupGameInfo('Constructibles', targetType);
                    if ((constructibleInfo != null && constructibleInfo.ConstructibleClass == "WONDER") || `${targetType}`.startsWith('WONDER_')) {
                        unlockedWonders.push({
                            wonder: constructibleInfo?.ConstructibleType ?? targetType,
                            unlockDepth: unlockInfo.UnlockDepth,
                            requiredTraitType: unlockInfo.RequiredTraitType,
                            notTraitType: unlockInfo.NotTraitType,
                        });
                    }
                }
            }
        }
        return unlockedWonders;
    }

    getCompactBonuses(description) {
        const compactBonuses = [];
        const descriptionText = Locale.compose(description);
        const seen = new Set();

        const addBonus = (amount, icon) => {
            if (!amount || !icon || compactBonuses.length >= 6) {
                return;
            }

            const normalizedIcon = icon.startsWith("[icon:") ? icon : `[icon:${icon}]`;
            const key = `${amount}|${normalizedIcon}`;
            if (seen.has(key)) {
                return;
            }

            seen.add(key);
            compactBonuses.push({
                amount: amount,
                icon: normalizedIcon,
            });
        };

        const cleanClause = (text) => text
            .replace(/\[TIP:[^\]]+\]/g, "")
            .replace(/\[\/TIP\]/g, "")
            .replace(/<[^>]+>/g, "")
            .replace(/\s+/g, " ")
            .trim();

        const clauses = descriptionText.split(/[.!?]/).map(cleanClause).filter(Boolean);
        for (const clause of clauses) {
            const amountThenIcon = /([+-]\d+%?)\s*(\[icon:[^\]]+\])/g;
            const iconThenAmount = /(\[icon:[^\]]+\])[^+-]{0,48}([+-]\d+%?)/g;
            let match = amountThenIcon.exec(clause);
            while (match) {
                addBonus(match[1], match[2]);
                match = amountThenIcon.exec(clause);
            }

            match = iconThenAmount.exec(clause);
            while (match) {
                addBonus(match[2], match[1]);
                match = iconThenAmount.exec(clause);
            }
        }

        if (compactBonuses.length == 0) {
            compactBonuses.push({ amount: "", icon: "[icon:WONDER]" });
        }
        return compactBonuses;
    }

    getWonderAttributes(wonder) {
        const text = `${Locale.compose(wonder.Description ?? '')} ${Locale.compose(wonder.Tooltip ?? '')}`.toLowerCase();
        const attributes = new Set();
        const hasAny = patterns => patterns.some(pattern => pattern.test(text));

        if (hasAny([
            /\[icon:attribute_economic\]/,
            /\[icon:yield_gold\]/,
            /\[icon:radial_resources\]/,
            /\[icon:trade_route\]/,
            /\[icon:unit_merchant\]/,
            /\[icon:unit_treasure_fleet\]/,
            /resource capacity/,
            /treasure (resource|convoy|fleet)/,
            /trade route/,
        ])) {
            attributes.add('economic');
        }

        if (hasAny([
            /\[icon:attribute_cultural\]/,
            /\[icon:culture_vp\]/,
            /\[icon:yield_culture\]/,
            /tourism/,
        ])) {
            attributes.add('cultural');
        }

        if (hasAny([
            /\[icon:attribute_militaristic\]/,
            /\[icon:war_support\]/,
            /\[icon:war\]/,
            /\[icon:nar_rew_combat\]/,
            /\[icon:unit_army_commander\]/,
            /\[icon:city_fortified\]/,
            /\[icon:action_fortify\]/,
            /\[icon:action_heal\]/,
            /war support/,
            /combat strength/,
            /fortification/,
            /fortified/,
            /defen[cs]e/,
            /army commander/,
            /commander experience/,
            /military units/,
            /cavalry unit/,
            /nuclear weapon/,
            /must be conquered/,
        ])) {
            attributes.add('militaristic');
        }

        if (hasAny([
            /\[icon:attribute_scientific\]/,
            /\[icon:science_vp\]/,
            /\[icon:yield_science\]/,
            /\[icon:radial_tech\]/,
            /\[icon:default_project\]/,
            /codex/,
            /codices/,
            /innovation/,
            /science/,
            /technolog/,
            /project/,
        ])) {
            attributes.add('scientific');
        }

        return [...attributes];
    }

    hasWonderAttribute(attributes, attributeType) {
        return attributes.includes(attributeType);
    }

    getCompactBonusOverrides(constructibleType) {
        const overrides = {
            WONDER_COLOSSEUM: [
                { amount: "+3", icon: "[icon:YIELD_CULTURE]" },
                { amount: "+1", icon: "[icon:YIELD_HAPPINESS]" },
                { amount: "+1", icon: "[icon:YIELD_GOLD]" },
            ],
            WONDER_DUR_SHARRUKIN: [
                { amount: "+5", icon: "[icon:NAR_REW_COMBAT]" },
                { amount: "+1", icon: "[icon:YIELD_SCIENCE]" },
            ],
            WONDER_HA_AMONGA_A_MAUI: [
                { amount: "+2", icon: "[icon:YIELD_CULTURE]" },
                { amount: "+1", icon: "[icon:ATTRIBUTE_CULTURAL]" },
                { amount: "+1", icon: "[icon:YIELD_CULTURE]" },
                { amount: "+1", icon: "[icon:YIELD_FOOD]" },
            ],
            WONDER_HANGING_GARDENS: [
                { amount: "+1", icon: "[icon:YIELD_FOOD]" },
                { amount: "+1", icon: "[icon:ATTRIBUTE_EXPANSIONIST]" },
                { amount: "+10%", icon: "[icon:GROWTH_RATE]" },
            ],
            WONDER_MAUSOLEUM_OF_THEODORIC: [
                { amount: "+3", icon: "[icon:YIELD_PRODUCTION]" },
                { amount: "+1", icon: "[icon:ATTRIBUTE_MILITARISTIC]" },
                { amount: "+100%", icon: "[icon:Action_Pillage]" },
            ],
            WONDER_PETRA: [
                { amount: "+1", icon: "[icon:YIELD_PRODUCTION]" },
                { amount: "+1", icon: "[icon:YIELD_GOLD]" },
            ],
            WONDER_PYRAMIDS: [
                { amount: "+1", icon: "[icon:YIELD_GOLD]" },
                { amount: "+1", icon: "[icon:YIELD_PRODUCTION]" },
            ],
            WONDER_SANCHI_STUPA: [
                { amount: "+3", icon: "[icon:YIELD_HAPPINESS]" },
            ],
            WONDER_TERRACOTTA_ARMY: [
                { amount: "+2", icon: "[icon:YIELD_PRODUCTION]" },
                { amount: "+1", icon: "[icon:UNIT_ARMY_COMMANDER]" },
            ],
        };
        return overrides[constructibleType] ?? null;
    }

    getConstructibleIcon(wonder) {
        const constructibleType = wonder.ConstructibleType;
        if (!this._constructibleIconCache.has(constructibleType)) {
            let icon = '/bigwests-wonder-screen/data/wonder.png';
            try {
                icon = Icon.getConstructibleIconFromDefinition(wonder) ?? icon;
            }
            catch (error) {
                console.warn('bigwests-wonder-screen: failed to resolve wonder icon', constructibleType, error);
            }
            this._constructibleIconCache.set(constructibleType, icon);
        }
        return this._constructibleIconCache.get(constructibleType);
    }

    getCompactBonusesForWonder(wonder) {
        const constructibleType = wonder.ConstructibleType;
        if (!this._compactBonusCache.has(constructibleType)) {
            const compactBonuses = this.getCompactBonusOverrides(constructibleType) ?? this.getCompactBonuses(wonder.Description);
            this._compactBonusCache.set(constructibleType, compactBonuses);
        }
        return this._compactBonusCache.get(constructibleType);
    }

    getStatusText(statusTag, constructingCities, owningText, isUnlocked) {
        const status = Locale.compose(statusTag);
        if (owningText) {
            return `${status}: ${owningText}`;
        }
        if (constructingCities.length > 0) {
            return `${status}: ${constructingCities.join(", ")}`;
        }
        if (!isUnlocked) {
            return status;
        }
        return status;
    }

    getStatusGlyph(statusTag) {
        switch (statusTag) {
            case 'LOC_UI_WONDER_SCREEN_STATUS_COMPLETED':
                return "OK";
            case 'LOC_UI_WONDER_SCREEN_STATUS_COMPETING':
                return "!";
            case 'LOC_UI_WONDER_SCREEN_STATUS_BUILDING':
                return "B";
            case 'LOC_UI_WONDER_SCREEN_STATUS_RACED':
                return "!";
            case 'LOC_UI_WONDER_SCREEN_STATUS_LOCKED':
                return "L";
            case 'LOC_UI_WONDER_SCREEN_STATUS_READY':
                return "+";
            case 'LOC_UI_WONDER_SCREEN_STATUS_BLOCKED':
                return "X";
            default:
                return "?";
        }
    }

    getStatusBadgeText(statusTag) {
        switch (statusTag) {
            case 'LOC_UI_WONDER_SCREEN_STATUS_COMPLETED':
                return "BUILT";
            case 'LOC_UI_WONDER_SCREEN_STATUS_COMPETING':
            case 'LOC_UI_WONDER_SCREEN_STATUS_BUILDING':
                return "BUILD";
            case 'LOC_UI_WONDER_SCREEN_STATUS_LOCKED':
                return "LOCKED";
            case 'LOC_UI_WONDER_SCREEN_STATUS_READY':
                return "READY";
            case 'LOC_UI_WONDER_SCREEN_STATUS_BLOCKED':
                return "NO SITE";
            default:
                return "?";
        }
    }

    getCultureVictoryHash() {
        if (this._cultureVictoryHash !== undefined) {
            return this._cultureVictoryHash;
        }
        const cultureVictoryType = GameInfo.VictoryTypes.find(victoryType => {
            const victory = GameInfo.Victories.find(v => v.VictoryType == victoryType.VictoryType);
            return victory?.VictoryClassType == "VICTORY_CLASS_CULTURE";
        });
        this._cultureVictoryHash = cultureVictoryType?.$hash ?? null;
        return this._cultureVictoryHash;
    }

    getCompletedWonderTurn(completedData, constructibleType) {
        if (!completedData) {
            return null;
        }
        if (completedData.completionTurn != null) {
            return completedData.completionTurn;
        }

        const player = Players.get(completedData.owningPlayerId);
        const cultureVictoryHash = this.getCultureVictoryHash();
        if (!player?.Victories || !cultureVictoryHash) {
            return null;
        }

        const scoring = player.Victories.getScoringForVictoryType(cultureVictoryHash) ?? [];
        const completedConstructibleId = completedData.constructibleId ?? player.Constructibles?.getConstructibles()?.find(c => {
            const constructible = GameInfo.Constructibles.lookup(c.type);
            return constructible?.ConstructibleType == constructibleType && c.complete;
        })?.id?.id;

        const scoringEntry = scoring.find(point => point.trackerType == VictoryTrackerTypes.VICTORY_TRACKER_WONDER && point.id == completedConstructibleId);
        return scoringEntry?.turn ?? null;
    }

    getCompletedLeaderInfo(completedData, unmetOwner) {
        const unknownLeaderInfo = {
            leaderType: "UNKNOWN_LEADER",
            backgroundColor: "#343842",
            foregroundColor: "#d8cfbd",
        };
        if (!completedData || unmetOwner) {
            return unknownLeaderInfo;
        }

        const player = Players.get(completedData.owningPlayerId);
        if (!player) {
            return unknownLeaderInfo;
        }

        const leaderType = GameInfo.Leaders.lookup(player.leaderType)?.LeaderType ?? "UNKNOWN_LEADER";
        return {
            leaderType: leaderType,
            backgroundColor: UI.Player.getSecondaryColorValueAsString(completedData.owningPlayerId),
            foregroundColor: UI.Player.getPrimaryColorValueAsString(completedData.owningPlayerId),
        };
    }

    getGameInfoRows(tableName, predicate = null) {
        const table = GameInfo?.[tableName];
        if (!table) {
            return [];
        }
        const rows = [];
        const addRow = row => {
            if (row && (!predicate || predicate(row))) {
                rows.push(row);
            }
        };
        try {
            if (typeof table[Symbol.iterator] == "function") {
                for (const row of table) {
                    addRow(row);
                }
            }
            else if (Number.isFinite(table.length)) {
                for (let i = 0; i < table.length; i++) {
                    addRow(table[i]);
                }
            }
        }
        catch (e) {
            console.warn(`bigwests-wonder-screen: unable to read GameInfo.${tableName}`, e);
        }
        return rows;
    }

    lookupGameInfo(tableName, type) {
        if (!type) {
            return null;
        }
        const table = GameInfo?.[tableName];
        if (!table) {
            return null;
        }
        try {
            return table.lookup?.(type) ?? table.find?.(row => Object.values(row).includes(type)) ?? null;
        }
        catch (e) {
            console.warn(`bigwests-wonder-screen: unable to lookup ${type} in GameInfo.${tableName}`, e);
            return null;
        }
    }

    getGameInfoType(row, ...columns) {
        for (const column of columns) {
            if (row?.[column]) {
                return row[column];
            }
        }
        return null;
    }

    getCivilizationTypeFromValue(value) {
        if (value == null) {
            return null;
        }
        if (typeof value == 'string' && value.startsWith('CIVILIZATION_')) {
            return value;
        }

        const civilization = this.lookupGameInfo('Civilizations', value) ?? this.lookupGameInfo('LegacyCivilizations', value);
        return this.getGameInfoType(civilization, 'CivilizationType', 'Type');
    }

    getCivilizationToken(civilizationType) {
        return civilizationType && `${civilizationType}`.startsWith('CIVILIZATION_')
            ? `${civilizationType}`.replace(/^CIVILIZATION_/, '')
            : null;
    }

    getCivilizationTokenFromCultureTree(treeType) {
        const match = `${treeType ?? ''}`.match(/^TREE_CIVICS_(?:AQ|EX|MO)_(.+)$/);
        const token = match?.[1];
        return token && token != 'MAIN' && token != 'TEST_OF_TIME' ? token : null;
    }

    treeMatchesCivilizationToken(treeType, token) {
        if (!treeType || !token) {
            return false;
        }
        return `_${treeType}_`.includes(`_${token}_`);
    }

    isCivilizationIdentityTrait(civilizationType, traitType) {
        const token = this.getCivilizationToken(civilizationType);
        if (!token || !traitType) {
            return false;
        }
        const traitToken = `${traitType}`.replace(/^TRAIT_/, '');
        return traitToken == token || traitToken == `${token}_ABILITY`;
    }

    getAgeTypeFromProgressionSource(treeType, nodeType) {
        const source = `${treeType ?? ''}_${nodeType ?? ''}`;
        if (source.includes('_AQ_') || source.includes('TREE_TECH_AQ') || source.includes('TREE_CIVICS_AQ')) {
            return 'AGE_ANTIQUITY';
        }
        if (source.includes('_EX_') || source.includes('TREE_TECH_EX') || source.includes('TREE_CIVICS_EX')) {
            return 'AGE_EXPLORATION';
        }
        if (source.includes('_MO_') || source.includes('TREE_TECH_MO') || source.includes('TREE_CIVICS_MO')) {
            return 'AGE_MODERN';
        }
        return null;
    }

    getFallbackConstructibleTag(constructibleType, suffix) {
        return `LOC_${constructibleType}_${suffix}`;
    }

    ensureAvailableWonder(constructibleType, fallbackAge = null, wonderInfo = null) {
        if (!constructibleType) {
            return null;
        }

        const existingWonder = this._availableWonders.find(wonder => wonder.ConstructibleType == constructibleType);
        if (existingWonder) {
            if (!existingWonder.Age && fallbackAge) {
                existingWonder.Age = fallbackAge;
            }
            return existingWonder;
        }

        const constructibleInfo = this.lookupGameInfo('Constructibles', constructibleType);
        const supplementalWonderInfo = wonderInfo ?? this.lookupGameInfo('Wonders', constructibleType);
        const wonder = {
            ...(supplementalWonderInfo ?? {}),
            ...(constructibleInfo ?? {}),
            ConstructibleType: constructibleType,
            ConstructibleClass: 'WONDER',
            Name: constructibleInfo?.Name ?? supplementalWonderInfo?.Name ?? this.getFallbackConstructibleTag(constructibleType, 'NAME'),
            Description: constructibleInfo?.Description ?? supplementalWonderInfo?.Description ?? this.getFallbackConstructibleTag(constructibleType, 'DESCRIPTION'),
            Tooltip: constructibleInfo?.Tooltip ?? supplementalWonderInfo?.Tooltip ?? this.getFallbackConstructibleTag(constructibleType, 'TOOLTIP'),
            Cost: constructibleInfo?.Cost ?? supplementalWonderInfo?.Cost ?? 0,
            Age: constructibleInfo?.Age ?? supplementalWonderInfo?.Age ?? fallbackAge,
        };

        this._availableWonders.push(wonder);
        return wonder;
    }

    formatTypeName(type) {
        if (!type) {
            return "";
        }
        return `${type}`
            .replace(/^(WONDER|BUILDING|IMPROVEMENT|DISTRICT|TERRAIN|FEATURE|FEATURECLASS|BIOME|RESOURCE|TRAIT|CIVILIZATION|LEADER|ROUTE)_/, "")
            .replaceAll("_", " ")
            .toLowerCase()
            .replace(/\b\w/g, c => c.toUpperCase());
    }

    composeGameInfoName(tableName, type) {
        const definition = this.lookupGameInfo(tableName, type);
        return Locale.compose(definition?.Name ?? definition?.Description ?? this.formatTypeName(type));
    }

    getUniqueNames(rows, typeColumn, tableName) {
        const names = rows
            .map(row => this.composeGameInfoName(tableName, row[typeColumn]))
            .filter(name => name && name.trim().length > 0);
        return [...new Set(names)];
    }

    compactNameList(names, maxNames = 4) {
        const uniqueNames = [...new Set(names.filter(name => name && name.trim().length > 0))];
        if (uniqueNames.length <= maxNames) {
            return uniqueNames.join(", ");
        }
        return `${uniqueNames.slice(0, maxNames).join(", ")} +${uniqueNames.length - maxNames}`;
    }

    getLocalPlayerTraitTypes() {
        const traits = new Set();
        const player = Players.get(GameContext.localPlayerID);
        if (!player) {
            return traits;
        }

        const addTraitRows = (tableName, typeColumn, typeValue) => {
            this.getGameInfoRows(tableName, row => row[typeColumn] == typeValue).forEach(row => traits.add(row.TraitType));
        };

        this.getLocalPlayerCivilizationTypes(player).forEach(civilizationType => {
            addTraitRows('CivilizationTraits', 'CivilizationType', civilizationType);
            addTraitRows('LegacyCivilizationTraits', 'CivilizationType', civilizationType);
        });
        addTraitRows('LeaderTraits', 'LeaderType', player.leaderType);
        return traits;
    }

    getLocalPlayerCivilizationTypes(player = Players.get(GameContext.localPlayerID), localTraitTypes = null) {
        const civilizationTypes = new Set();
        if (!player) {
            return civilizationTypes;
        }

        const addCivilizationType = value => {
            const civilizationType = this.getCivilizationTypeFromValue(value);
            if (civilizationType) {
                civilizationTypes.add(civilizationType);
            }
        };

        addCivilizationType(player.civilizationType);
        addCivilizationType(player.previousAgeCivilizationType);

        if (localTraitTypes?.size > 0) {
            ['CivilizationTraits', 'LegacyCivilizationTraits'].forEach(tableName => {
                this.getGameInfoRows(tableName).forEach(row => {
                    if (localTraitTypes.has(row.TraitType) && this.isCivilizationIdentityTrait(row.CivilizationType, row.TraitType)) {
                        addCivilizationType(row.CivilizationType);
                    }
                });
            });
        }

        return civilizationTypes;
    }

    getLocalPlayerCivilizationTokens(player = Players.get(GameContext.localPlayerID), localTraitTypes = null) {
        const tokens = new Set();
        this.getLocalPlayerCivilizationTypes(player, localTraitTypes).forEach(civilizationType => {
            const token = this.getCivilizationToken(civilizationType);
            if (token) {
                tokens.add(token);
            }
        });
        return tokens;
    }

    getAllCivilizationTokens() {
        const tokens = new Set();
        [...this.getGameInfoRows('Civilizations'), ...this.getGameInfoRows('LegacyCivilizations')].forEach(row => {
            const civilizationType = row.CivilizationType ?? row.Type;
            if (civilizationType && `${civilizationType}`.startsWith('CIVILIZATION_')) {
                tokens.add(`${civilizationType}`.replace(/^CIVILIZATION_/, ''));
            }
        });
        this.getGameInfoRows('ProgressionTrees').forEach(row => {
            const token = this.getCivilizationTokenFromCultureTree(row.ProgressionTreeType ?? row.TreeType ?? row.Type);
            if (token) {
                tokens.add(token);
            }
        });
        STATIC_WONDER_UNLOCKS.forEach(unlock => {
            const token = this.getCivilizationTokenFromCultureTree(unlock.treeType);
            if (token) {
                tokens.add(token);
            }
        });
        return tokens;
    }

    getLocalPlayerTreeTypes(localTraitTypes = null) {
        const trees = new Set();
        const player = Players.get(GameContext.localPlayerID);
        if (!player) {
            return trees;
        }
        const addTree = treeType => {
            if (treeType) {
                trees.add(treeType);
            }
        };

        addTree(player.Techs?.getTreeType?.());
        for (const treeType of player.Culture?.getAvailableTrees?.() ?? []) {
            addTree(treeType);
        }
        const civilizationTypes = this.getLocalPlayerCivilizationTypes(player, localTraitTypes);
        civilizationTypes.forEach(civilizationType => {
            const civilization = this.lookupGameInfo('Civilizations', civilizationType);
            addTree(civilization?.UniqueCultureProgressionTree);
        });

        const civilizationTokens = this.getLocalPlayerCivilizationTokens(player, localTraitTypes);
        if (civilizationTokens.size > 0) {
            this.getGameInfoRows('ProgressionTrees').forEach(row => {
                const treeType = row.ProgressionTreeType ?? row.TreeType ?? row.Type;
                if ([...civilizationTokens].some(token => this.treeMatchesCivilizationToken(treeType, token))) {
                    addTree(treeType);
                }
            });
        }
        return trees;
    }

    unlockMatchesLocalPlayer(unlock, localTraitTypes) {
        if (unlock.requiredTraitType && !localTraitTypes.has(unlock.requiredTraitType)) {
            return false;
        }
        if (unlock.notTraitType && localTraitTypes.has(unlock.notTraitType)) {
            return false;
        }
        return true;
    }

    unlockTreeAvailableToLocalPlayer(unlock, localTreeTypes, localCivilizationTokens, allCivilizationTokens) {
        if (!unlock.treeType || localTreeTypes.has(unlock.treeType)) {
            return true;
        }

        if ([...localCivilizationTokens].some(token => this.treeMatchesCivilizationToken(unlock.treeType, token))) {
            return true;
        }

        return ![...allCivilizationTokens].some(token => this.treeMatchesCivilizationToken(unlock.treeType, token));
    }

    unlockAvailableToLocalPlayer(unlock, localTraitTypes, localTreeTypes, localCivilizationTokens, allCivilizationTokens) {
        if (!this.unlockMatchesLocalPlayer(unlock, localTraitTypes)) {
            return false;
        }
        return this.unlockTreeAvailableToLocalPlayer(unlock, localTreeTypes, localCivilizationTokens, allCivilizationTokens);
    }

    getUnlockDisplayName(unlock) {
        const nodeInfo = this.lookupGameInfo('ProgressionTreeNodes', unlock.node);
        const nodeName = nodeInfo?.Name ?? unlock.nodeName;
        return nodeName ? `${Locale.compose(nodeName)}${unlock.depth > 1 ? ' II' : ''}` : "";
    }

    getUnlockDisplayWeight(unlock) {
        const treeType = `${unlock.treeType ?? ''}`;
        return treeType.includes('TREE_TECH') || treeType.includes('_MAIN') ? 0 : 1;
    }

    sortUnlocksForDisplay(unlocks) {
        return [...unlocks].sort((a, b) => {
            const weightDelta = this.getUnlockDisplayWeight(a) - this.getUnlockDisplayWeight(b);
            if (weightDelta != 0) {
                return weightDelta;
            }
            return this.getUnlockDisplayName(a).localeCompare(this.getUnlockDisplayName(b));
        });
    }

    getProgressionRequirementLines(unlocks) {
        const names = [];
        for (const unlock of this.sortUnlocksForDisplay(unlocks)) {
            const displayName = this.getUnlockDisplayName(unlock);
            if (!displayName) {
                continue;
            }
            names.push(displayName);
        }
        if (names.length == 0) {
            return [];
        }
        const orStr = ` ${Locale.compose('LOC_UI_WONDER_SCREEN_REQUIREMENT_OR')} `;
        return [`Unlock: ${[...new Set(names)].join(orStr)}`];
    }

    getTraitOwnerNames(traitType) {
        const civRows = this.getGameInfoRows('CivilizationTraits', row => row.TraitType == traitType);
        const legacyCivRows = this.getGameInfoRows('LegacyCivilizationTraits', row => row.TraitType == traitType);
        const leaderRows = this.getGameInfoRows('LeaderTraits', row => row.TraitType == traitType);
        const civNames = this.getUniqueNames([...civRows, ...legacyCivRows], 'CivilizationType', 'Civilizations');
        const leaderNames = this.getUniqueNames(leaderRows, 'LeaderType', 'Leaders');
        return [...civNames, ...leaderNames];
    }

    formatTraitRequirementLine(traitType, excluded = false) {
        const ownerNames = this.getTraitOwnerNames(traitType);
        const traitName = this.composeGameInfoName('Traits', traitType);
        const target = ownerNames.length > 0 ? this.compactNameList(ownerNames) : traitName;
        if (!target) {
            return "";
        }
        return excluded ? `Not available to: ${target}` : `Civ/Leader: ${target}`;
    }

    getTraitRequirementLines(constructibleType, unlocks) {
        const requiredTraits = new Set();
        const excludedTraits = new Set();
        const addRequiredTrait = traitType => {
            if (traitType) {
                requiredTraits.add(traitType);
            }
        };

        addRequiredTrait(this.lookupGameInfo('Buildings', constructibleType)?.TraitType);
        addRequiredTrait(this.lookupGameInfo('Improvements', constructibleType)?.TraitType);
        addRequiredTrait(this.lookupGameInfo('Routes', constructibleType)?.TraitType);

        for (const unlock of unlocks) {
            addRequiredTrait(unlock.requiredTraitType);
            if (unlock.notTraitType) {
                excludedTraits.add(unlock.notTraitType);
            }
            this.getGameInfoRows('ProgressionTreeNodeTraits', row => row.ProgressionTreeNodeType == unlock.node).forEach(row => addRequiredTrait(row.RequiredTraitType));
        }

        return [
            ...[...requiredTraits].map(traitType => this.formatTraitRequirementLine(traitType, false)),
            ...[...excludedTraits].map(traitType => this.formatTraitRequirementLine(traitType, true)),
        ].filter(line => line.length > 0);
    }

    appendRequirementLine(lines, label, value) {
        if (value) {
            lines.push(`${label}: ${value}`);
        }
    }

    appendRequirementNames(lines, label, tableName, typeColumn, lookupTableName, constructibleType) {
        const rows = this.getGameInfoRows(tableName, row => row.ConstructibleType == constructibleType);
        const names = this.getUniqueNames(rows, typeColumn, lookupTableName);
        if (names.length > 0) {
            this.appendRequirementLine(lines, label, this.compactNameList(names));
        }
    }

    getPlacementRequirementLines(wonder) {
        const constructibleType = wonder.ConstructibleType;
        const wonderDefinition = this.lookupGameInfo('Wonders', constructibleType);
        const lines = [];

        if (wonder.AdjacentDistrict) {
            lines.push(`Adjacent to ${this.composeGameInfoName('Districts', wonder.AdjacentDistrict)}`);
        }
        if (wonder.AdjacentTerrain) {
            lines.push(`Adjacent to ${this.composeGameInfoName('Terrains', wonder.AdjacentTerrain)}`);
        }
        if (wonder.AdjacentRiver) {
            lines.push('Adjacent to river');
        }
        if (wonder.AdjacentLake) {
            lines.push('Adjacent to lake');
        }
        if (wonder.RiverPlacement == 'RIVER') {
            lines.push('On river');
        }
        else if (wonder.RiverPlacement == 'ANCHORED') {
            lines.push('On navigable water');
        }
        if (wonder.RequiresHomeland) {
            lines.push('Homeland only');
        }
        if (wonder.RequiresDistantLands) {
            lines.push('Distant lands only');
        }
        if (wonder.RequiresAppealPlacement) {
            lines.push('Requires appeal placement');
        }
        if (wonder.NoRiver) {
            lines.push('Not on river');
        }
        if (wonder.NoFeature) {
            lines.push('No feature on tile');
        }

        if (wonderDefinition?.AdjacentCapital) {
            lines.push('Adjacent to capital');
        }
        if (wonderDefinition?.AdjacentConstructible) {
            lines.push(`Adjacent to ${this.composeGameInfoName('Constructibles', wonderDefinition.AdjacentConstructible)}`);
        }
        if (wonderDefinition?.AdjacentResource) {
            lines.push(`Adjacent to ${this.composeGameInfoName('Resources', wonderDefinition.AdjacentResource)}`);
        }
        if (wonderDefinition?.AdjacentToLand) {
            lines.push('Adjacent to land');
        }
        if (wonderDefinition?.AdjacentToMountain) {
            lines.push('Adjacent to mountain');
        }
        if (wonderDefinition?.BuildOnFrontier) {
            lines.push('Frontier settlement');
        }
        if (wonderDefinition?.MustBeLake) {
            lines.push('Lake tile');
        }
        if (wonderDefinition?.MustNotBeLake) {
            lines.push('Not lake tile');
        }
        if (wonderDefinition?.RequiredConstructibleInSettlement) {
            const count = wonderDefinition.RequiredConstructibleInSettlementCount ?? 1;
            const requirementName = this.composeGameInfoName('Constructibles', wonderDefinition.RequiredConstructibleInSettlement);
            lines.push(`Settlement has ${count} ${requirementName}`);
        }

        this.appendRequirementNames(lines, 'Biome', 'Constructible_ValidBiomes', 'BiomeType', 'Biomes', constructibleType);
        this.appendRequirementNames(lines, 'District', 'Constructible_ValidDistricts', 'DistrictType', 'Districts', constructibleType);
        this.appendRequirementNames(lines, 'Feature', 'Constructible_ValidFeatures', 'FeatureType', 'Features', constructibleType);
        this.appendRequirementNames(lines, 'Required feature', 'Constructible_RequiredFeatures', 'FeatureType', 'Features', constructibleType);
        this.appendRequirementNames(lines, 'Feature class', 'Constructible_RequiredFeatureClasses', 'FeatureClassType', 'FeatureClasses', constructibleType);
        this.appendRequirementNames(lines, 'Resource', 'Constructible_ValidResources', 'ResourceType', 'Resources', constructibleType);
        this.appendRequirementNames(lines, 'Terrain', 'Constructible_ValidTerrains', 'TerrainType', 'Terrains', constructibleType);
        this.appendRequirementNames(lines, 'Invalid feature', 'Constructible_InvalidFeatures', 'FeatureType', 'Features', constructibleType);
        this.appendRequirementNames(lines, 'Invalid adjacent biome', 'Constructible_InvalidAdjacentBiomes', 'BiomeType', 'Biomes', constructibleType);

        return [...new Set(lines)];
    }

    getWonderRequirementLines(wonder, unlocks) {
        return [...new Set([
            ...this.getProgressionRequirementLines(unlocks),
            ...this.getTraitRequirementLines(wonder.ConstructibleType, unlocks),
            ...this.getPlacementRequirementLines(wonder),
        ])];
    }

    getUnlockRequirementLines(wonder, unlocks) {
        return [...new Set([
            ...this.getProgressionRequirementLines(unlocks),
            ...this.getTraitRequirementLines(wonder.ConstructibleType, unlocks),
        ])];
    }

    getLockedRequirementSummary(costString, requirementDetails) {
        const summaryParts = requirementDetails.slice(0, 3).filter(part => part && part.length > 0);
        return summaryParts.length > 0 ? summaryParts.join(' | ') : costString;
    }

    getOrderedWonderAgeTypes() {
        const presentAgeTypes = new Set(this._wonderData.map(entry => entry.ageType).filter(ageType => ageType));
        const preferredOrder = ['AGE_ANTIQUITY', 'AGE_EXPLORATION', 'AGE_MODERN'];
        const gameAgeTypes = this.getGameInfoRows('Ages')
            .map(row => row.AgeType ?? row.Type ?? row.Age)
            .filter(ageType => ageType && presentAgeTypes.has(ageType));
        return [...new Set([
            ...preferredOrder.filter(ageType => presentAgeTypes.has(ageType)),
            ...gameAgeTypes,
            ...presentAgeTypes,
        ])];
    }

    updateAgeWonderSummary() {
        const availableCounts = new Map();
        for (const entry of this._wonderData) {
            if (!entry.isAvailableToLocalPlayer || !entry.ageType) {
                continue;
            }
            availableCounts.set(entry.ageType, (availableCounts.get(entry.ageType) ?? 0) + 1);
        }

        this._ageWonderSummary = this.getOrderedWonderAgeTypes().map(ageType => {
            const ageInfo = this.lookupGameInfo('Ages', ageType);
            const ageName = Locale.compose(ageInfo?.Name ?? this.formatTypeName(ageType));
            const count = availableCounts.get(ageType) ?? 0;
            return {
                ageType: ageType,
                count: count,
                text: `${ageName}: ${count}`,
            };
        });
    }

    update() {
        const start = getPerfNow();
        console.log(`bigwests-wonder-screen: WonderScreenModel::update`);
        // If the game is in an environment where the player cannot interact (e.g., auto-play); early out.
        if ((GameContext.localObserverID == PlayerIds.NO_PLAYER) || (GameContext.localObserverID == PlayerIds.OBSERVER_ID) || Autoplay.isActive) {
            logPerfDuration('model update skipped', start, '(observer/autoplay)');
            return;
        }

        this.updateBuildableWonders();
        this.rebuildWonderData();
        this._needsOpenRefresh = false;
        this.onUpdate(this);
        logPerfDuration('model update total', start);
    }

    updateForOpen() {
        const start = getPerfNow();
        if (!this._needsOpenRefresh) {
            logPerfDuration('updateForOpen skipped', start, '(cached)');
            return false;
        }
        this.update();
        logPerfDuration('updateForOpen refreshed', start);
        return true;
    }

    rebuildWonderData() {
        const start = getPerfNow();
        console.log(`bigwests-wonder-screen: WonderScreenModel::rebuildWonderData`);
        const localPlayerDiplomacy = Players.get(GameContext.localPlayerID)?.Diplomacy;
        const localPlayer = Players.get(GameContext.localPlayerID);
        const selectedCityID = UI.Player.getHeadSelectedCity();
        const selectedCity = selectedCityID ? Cities.get(selectedCityID) : null;
        const hasSelectedCity = selectedCity && selectedCity.owner == GameContext.localPlayerID && !selectedCity.isTown;
        const localTraitTypes = this.getLocalPlayerTraitTypes();
        const localTreeTypes = this.getLocalPlayerTreeTypes(localTraitTypes);
        const localCivilizationTokens = this.getLocalPlayerCivilizationTokens(localPlayer, localTraitTypes);
        const allCivilizationTokens = this.getAllCivilizationTokens();

        this._wonderData = [];
        this._availableWonders.forEach(wonder => {
            let constructibleType = wonder.ConstructibleType;
            let completedData = this._completedWonders.get(wonder.ConstructibleType);
            let completedLeader = completedData?.leaderName ?? null;
            let completedCity = completedData?.cityName ?? null;
            let icon = this.getConstructibleIcon(wonder);

            let buildableCities = [];
            let constructingCities = [];
            let buildableInfo = this._wondersBuildableByCity.get(constructibleType);
            let isPlayerConstructing = false;
            let isNonPlayerConstructing = false;
            let selectedCityBuildable = false;
            if (buildableInfo) {
                for (let buildableData of buildableInfo) {
                    const city = Cities.get(buildableData.city);
                    if (!city) {
                        continue;
                    }
                    if (!buildableData.inProgress) {
                        const displayString = `${Locale.compose(city.name)} (${buildableData.turns} turns)`;
                        const data = { city: city.name, isTown: city.isTown, turns: buildableData.turns, displayString: displayString, isSelected: buildableData.isSelected, placements: buildableData.placements };
                        buildableCities.push(data);
                        if (buildableData.isSelected) {
                            selectedCityBuildable = true;
                        }
                    }
                    else {
                        const player = Players.get(buildableData.city.owner);
                        if (!player) {
                            continue;
                        }
                        const localPlayerConstructing = buildableData.city.owner == GameContext.localPlayerID;
                        const leaderType = player.leaderType;
                        const leader = GameInfo.Leaders.lookup(leaderType);

                        const cityStr = localPlayerConstructing ? `${Locale.compose(city.name)} (${Locale.compose('LOC_UI_WONDER_SCREEN_YOU')}) (${buildableData.turns} turns)`
                            : `${Locale.compose(city.name)} (${Locale.compose(leader.Name)})`;

                        constructingCities.push(cityStr);

                        if (buildableData.city.owner == GameContext.localPlayerID) {
                            isPlayerConstructing = true;
                        }
                        else {
                            isNonPlayerConstructing = true;
                        }
                    }
                }
            }

            let progressInfo = this._wondersInProgress.get(constructibleType);
            if (progressInfo) {
                for (let buildableData of progressInfo) {
                    const player = Players.get(buildableData.city.owner);
                    if (!player) {
                        continue;
                    }
                    const leaderType = player.leaderType;
                    const leader = GameInfo.Leaders.lookup(leaderType);
                    const playerOwned = buildableData.city.owner == GameContext.localPlayerID;
                    const unmetOwner = !playerOwned && !localPlayerDiplomacy?.hasMet(buildableData.city.owner);

                    const displayInfo = buildableData.visible != RevealedStates.HIDDEN;

                    const cityStr = playerOwned ? `${Locale.compose(buildableData.cityName)} (${Locale.compose('LOC_UI_WONDER_SCREEN_YOU')})`
                        : unmetOwner ? Locale.compose('LOC_UI_WONDER_SCREEN_UNMET_CONSTRUCTOR')
                            : `${Locale.compose(buildableData.cityName)} (${Locale.compose(leader.Name)})`;

                    if (displayInfo && buildableData.city.owner != GameContext.localPlayerID) {
                        constructingCities.push(cityStr);
                        isNonPlayerConstructing = true;
                    }
                    else if (displayInfo && buildableData.city.owner == GameContext.localPlayerID) {
                        if (!constructingCities.includes(cityStr)) {
                            constructingCities.push(cityStr);
                        }
                        isPlayerConstructing = true;
                    }
                }
            }


            const ownerId = completedData?.owningPlayerId ?? -1;
            const playerOwned = ownerId == GameContext.localPlayerID;
            const unmetOwner = completedData && !playerOwned && !localPlayerDiplomacy?.hasMet(completedData.owningPlayerId);
            const hideCityLocation = completedData?.visible == RevealedStates.HIDDEN;

            const ownerStr = !completedData ? ''
                : playerOwned ? `${Locale.compose('LOC_UI_WONDER_SCREEN_YOU')} (${Locale.compose(completedCity)})`
                : unmetOwner ? Locale.compose('LOC_UI_WONDER_SCREEN_UNMET_OWNER')
                : hideCityLocation ? `${Locale.compose(completedLeader)} (${Locale.compose('LOC_UI_WONDER_SCREEN_UNKNOWN_LOCATION')})`
                : `${Locale.compose(completedLeader)} (${Locale.compose(completedCity)})`;

            const wonderAge = wonder.Age;
            const ageDefinition = GameInfo.Ages.lookup(Game.age);
            const previousAge = wonderAge != ageDefinition.AgeType;
            const ageName = GameInfo.Ages.lookup(wonderAge)?.Name ?? (wonderAge ? this.formatTypeName(wonderAge) : ageDefinition?.Name ?? '');
            const cost = wonder.Cost ?? 0;

            buildableCities.sort((a, b) => a.turns - b.turns);

            const unlocks = wonder.unlocks ?? [];
            const matchingUnlocks = unlocks.filter(unlock => this.unlockAvailableToLocalPlayer(unlock, localTraitTypes, localTreeTypes, localCivilizationTokens, allCivilizationTokens));
            const isAvailableToLocalPlayer = unlocks.length == 0 || matchingUnlocks.length > 0;
            let isUnlocked = unlocks.length == 0;
            unlocks.forEach(u => {
                if (!this.unlockAvailableToLocalPlayer(u, localTraitTypes, localTreeTypes, localCivilizationTokens, allCivilizationTokens)) {
                    return;
                }
                const nodeInfo = this.lookupGameInfo('ProgressionTreeNodes', u.node);
                if (!nodeInfo?.$hash) {
                    return;
                }
                const nodeData = Game.ProgressionTrees.getNode(GameContext.localPlayerID, nodeInfo.$hash);
                if (nodeData?.depthUnlocked >= u.depth)
                {
                    isUnlocked = true;
                }
            });

            if (buildableCities.length > 0 || isPlayerConstructing) {
                isUnlocked = true;
            }

            if (!isUnlocked) {
                buildableCities = [];
                selectedCityBuildable = false;
            }
            const buildableOnlyInTowns = !buildableCities.some(c => !c.isTown) && buildableCities.some(c => c.isTown);
            const canBuildInSelectedContext = hasSelectedCity ? selectedCityBuildable : buildableCities.length > 0;
            const isBuildable = !completedData && isUnlocked && canBuildInSelectedContext;
            const isUnlockedNotSelectedCityBuildable = !completedData && isUnlocked && !isBuildable && !isPlayerConstructing && !isNonPlayerConstructing;
            const isBlocked = isUnlockedNotSelectedCityBuildable;

            const orStr = ` ${Locale.compose('LOC_UI_WONDER_SCREEN_REQUIREMENT_OR')} `;
            const requirementsStr = this.sortUnlocksForDisplay(matchingUnlocks)
                .map(u => this.getUnlockDisplayName(u))
                .filter(requirement => requirement.length > 0)
                .join(orStr);
            const unlockStr = requirementsStr.length > 0 ? Locale.compose('LOC_UI_PRODUCTION_REQUIRES', requirementsStr) : "";
            const costString = `Cost: ${cost} [icon:YIELD_PRODUCTION]`;
            const unlockRequirementDetails = this.getUnlockRequirementLines(wonder, matchingUnlocks);
            const requirementDetails = this.getWonderRequirementLines(wonder, matchingUnlocks);
            const lockedRequirementSummary = this.getLockedRequirementSummary(costString, unlockRequirementDetails);
            const statusTag = completedData ? 'LOC_UI_WONDER_SCREEN_STATUS_COMPLETED'
                : isPlayerConstructing && isNonPlayerConstructing ? 'LOC_UI_WONDER_SCREEN_STATUS_COMPETING'
                : isPlayerConstructing ? 'LOC_UI_WONDER_SCREEN_STATUS_BUILDING'
                : isNonPlayerConstructing ? 'LOC_UI_WONDER_SCREEN_STATUS_RACED'
                : !isUnlocked ? 'LOC_UI_WONDER_SCREEN_STATUS_LOCKED'
                : isBuildable ? 'LOC_UI_WONDER_SCREEN_STATUS_READY'
                : 'LOC_UI_WONDER_SCREEN_STATUS_BLOCKED';
            const cardStatusTag = completedData ? 'LOC_UI_WONDER_SCREEN_STATUS_COMPLETED'
                : isPlayerConstructing ? 'LOC_UI_WONDER_SCREEN_STATUS_BUILDING'
                : !isUnlocked ? 'LOC_UI_WONDER_SCREEN_STATUS_LOCKED'
                : isBuildable ? 'LOC_UI_WONDER_SCREEN_STATUS_READY'
                : 'LOC_UI_WONDER_SCREEN_STATUS_BLOCKED';
            const enemyBadgeText = !completedData && isNonPlayerConstructing ? "ENEMY" : "";
            const metaString = `${Locale.compose(ageName)} | ${Locale.compose(statusTag)} | ${cost}`;
            const opponentOwned = completedData && !playerOwned;
            const completedTurn = this.getCompletedWonderTurn(completedData, constructibleType);
            const completedTurnText = completedTurn != null ? Locale.compose('LOC_UI_WONDER_SCREEN_TURN_LABEL', completedTurn) : "";
            const completedLeaderInfo = completedData ? this.getCompletedLeaderInfo(completedData, unmetOwner) : null;

            const compactBonuses = this.getCompactBonusesForWonder(wonder);
            const attributeTypes = this.getWonderAttributes(wonder);
            const data = {
                name: wonder.Name,
                type: constructibleType,
                description: wonder.Description,
                completed: completedData ? true : false,
                owningCity: completedCity,
                owningLeader: completedLeader,
                owningText: ownerStr,
                icon: icon,
                buildableCities: buildableCities,
                buildableOnlyInTowns: buildableOnlyInTowns,
                constructingCities: constructingCities,
                isPlayerConstructing: isPlayerConstructing,
                isNonPlayerConstructing: isNonPlayerConstructing,
                isCompeting: isPlayerConstructing && isNonPlayerConstructing,
                playerOwned: playerOwned,
                opponentOwned: opponentOwned,
                previousAge: previousAge,
                ageType: wonderAge,
                isCurrentAge: !previousAge,
                unlocks: wonder.unlocks ?? [],
                unlockString: unlockStr,
                isAvailableToLocalPlayer: isAvailableToLocalPlayer,
                isCurrentAgeAvailableToLocalPlayer: !previousAge && isAvailableToLocalPlayer,
                isUnlocked: isUnlocked,
                isBuildable: isBuildable,
                isBlocked: isBlocked,
                isUnlockedNotSelectedCityBuildable: isUnlockedNotSelectedCityBuildable,
                selectedCityBuildable: selectedCityBuildable,
                ageName: ageName,
                cost: cost,
                costString: costString,
                requirementDetails: requirementDetails,
                lockedRequirementSummary: lockedRequirementSummary,
                metaString: metaString,
                compactBonuses: compactBonuses,
                attributeTypes: attributeTypes,
                matchesAttributeFilter: this.wonderMatchesAttributeFilter(attributeTypes),
                hasCulturalAttribute: this.hasWonderAttribute(attributeTypes, 'cultural'),
                hasEconomicAttribute: this.hasWonderAttribute(attributeTypes, 'economic'),
                hasMilitaristicAttribute: this.hasWonderAttribute(attributeTypes, 'militaristic'),
                hasScientificAttribute: this.hasWonderAttribute(attributeTypes, 'scientific'),
                statusText: this.getStatusText(statusTag, constructingCities, ownerStr, isUnlocked),
                statusGlyph: this.getStatusGlyph(statusTag),
                statusBadgeText: this.getStatusBadgeText(cardStatusTag),
                enemyBadgeText: enemyBadgeText,
                hasEnemyBadge: enemyBadgeText != "",
                completedTurn: completedTurn,
                completedTurnText: completedTurnText,
                hasCompletedTurn: completedTurnText != "",
                completedLeaderType: completedLeaderInfo?.leaderType ?? "",
                completedLeaderBackgroundColor: completedLeaderInfo?.backgroundColor ?? "",
                completedLeaderForegroundColor: completedLeaderInfo?.foregroundColor ?? "",
                hasCompletedLeaderPortrait: completedLeaderInfo != null,
            };

            this._wonderData.push(data);
        });

        this.updateAgeWonderSummary();
        this.sortWonderData();
        this.updateKanbanCounts();
        logPerfDuration('rebuildWonderData', start, `(wonders=${this._wonderData.length}, completed=${this._completedWonders.size}, inProgress=${this._wondersInProgress.size})`);
    }

    sortWonderData() {
        this._wonderData.sort((a, b) => this.wonderDataSorter(a, b));
    }

    wonderDataSorter(a, b) {
        if (a.completed && b.completed) {
            return this.completedWonderDataSorter(a, b);
        }
        if (a.completed != b.completed) {
            return a.completed ? 1 : -1;
        }

        const aPriority = WonderScreenModel.wonderPriority(a);
        const bPriority = WonderScreenModel.wonderPriority(b);
        if (aPriority != bPriority) {
            return aPriority - bPriority;
        }

        const aName = Locale.compose(a.name);
        const bName = Locale.compose(b.name);
        return aName.localeCompare(bName);
    }

    completedWonderDataSorter(a, b) {
        const aName = Locale.compose(a.name);
        const bName = Locale.compose(b.name);
        if (this._completedSortMode == 'alpha') {
            return aName.localeCompare(bName);
        }

        const aTurn = a.completedTurn ?? Number.MAX_SAFE_INTEGER;
        const bTurn = b.completedTurn ?? Number.MAX_SAFE_INTEGER;
        if (aTurn != bTurn) {
            return aTurn - bTurn;
        }
        return aName.localeCompare(bName);
    }

    static wonderPriority(entry) {
        if (entry.completed) {
            return 5;
        }
        if (entry.isCompeting || entry.isNonPlayerConstructing) {
            return 0;
        }
        if (entry.isPlayerConstructing) {
            return 1;
        }
        if (entry.isBuildable) {
            return 2;
        }
        if (entry.isBlocked) {
            return 3;
        }
        return 4;
    }

    set updateCallback(callback) {
        this.onUpdate = callback;
    }

};

const WonderScreenModelInstance = WonderScreenModel.getInstance();
engine.whenReady.then(() => {
    WonderScreenModel.getInstance().initialize();
    const updateModel = () => {
        engine.updateWholeModel(WonderScreenModelInstance);
    };
    engine.createJSModel('g_BigWestWondersScreenModel', WonderScreenModelInstance);
    WonderScreenModelInstance.updateCallback = updateModel;
});

export { WonderScreenModelInstance as default };
