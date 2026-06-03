import Panel from '/core/ui/panel-support.js';
import Databind from '/core/ui/utilities/utilities-core-databinding.js';
import { InputEngineEventName } from '/core/ui/input/input-support.js';
import { MustGetElement } from '/core/ui/utilities/utilities-dom.js';
import { WonderScreenModel } from '/bigwests-wonder-screen/code/wonders-screen-model.js';
import '/core/ui/save-load/leader-icon.js';
import '/core/ui/components/fxs-checkbox.js';

const WONDER_SCREEN_MOD_ID = 'bigwests-wonder-screen';
const WONDER_SCREEN_SETTINGS_KEY = 'modSettings';
const WONDER_SCREEN_VIEW_STORAGE_KEY = 'bigwest-wonder-screen:view-mode';
const WONDER_SCREEN_COMPLETED_SORT_STORAGE_KEY = 'bigwest-wonder-screen:completed-sort-mode';
const WONDER_SCREEN_SCOPE_STORAGE_KEY = 'bigwest-wonder-screen:wonder-scope-v3';
const WONDER_SCREEN_ATTRIBUTE_FILTER_STORAGE_KEY = 'bigwest-wonder-screen:attribute-filter-v1';
const WONDER_SCREEN_SETTING_BY_STORAGE_KEY = {
    [WONDER_SCREEN_VIEW_STORAGE_KEY]: 'viewMode',
    [WONDER_SCREEN_COMPLETED_SORT_STORAGE_KEY]: 'completedSortMode',
    [WONDER_SCREEN_SCOPE_STORAGE_KEY]: 'wonderScopeV3',
    [WONDER_SCREEN_ATTRIBUTE_FILTER_STORAGE_KEY]: 'attributeFilterV1',
};
const WONDER_SCREEN_LEGACY_STORAGE_VALID_VALUES = {
    [WONDER_SCREEN_VIEW_STORAGE_KEY]: ['default', 'kanban'],
    [WONDER_SCREEN_COMPLETED_SORT_STORAGE_KEY]: ['chronological', 'alpha'],
    [WONDER_SCREEN_SCOPE_STORAGE_KEY]: ['all', 'available'],
    [WONDER_SCREEN_ATTRIBUTE_FILTER_STORAGE_KEY]: ['all', 'cultural', 'economic', 'militaristic', 'scientific'],
};
const WONDER_SCREEN_ATTRIBUTE_FILTERS = ['all', 'cultural', 'economic', 'militaristic', 'scientific'];
console.log('bigwests-wonder-screen: BigWest local Wonder Screen loaded');
const getPerfNow = () => globalThis.performance?.now?.() ?? Date.now();
const logPerfDuration = (label, start, details = '') => {
    const duration = (getPerfNow() - start).toFixed(1);
    console.log(`bigwests-wonder-screen perf: ${label} ${duration}ms${details ? ` ${details}` : ''}`);
};

class ScreenWonders extends Panel {
    constructor() {
        super(...arguments);
        this.closeListener = this.close.bind(this);
        this.engineInputListener = this.onEngineInput.bind(this);
        this.escapeKeyListener = this.onEscapeKey.bind(this);
        this.closeForInterruptionListener = this.closeForInterruption.bind(this);
        this.contextOpenListener = this.onContextOpen.bind(this);
        this.hideVisibleDetailsListener = this.hideVisibleDetails.bind(this);
        this.showDetailsListener = this.onDetailsPointerMove.bind(this);
        this.hideDetailsListener = this.onDetailsPointerLeave.bind(this);
        this.focusDetailsListener = this.onDetailsFocusIn.bind(this);
        this.blurDetailsListener = this.onDetailsFocusOut.bind(this);
        this.refreshKanbanColumnsListener = this.queueKanbanColumnRefresh.bind(this);
        this.dismissEventNames = ['LocalPlayerTurnEnd', 'TurnEnd', 'TechNodeCompleted', 'CultureNodeCompleted'];
        this.kanbanRefreshEventNames = ['WonderCompleted', 'ConstructibleAddedToMap', 'ConstructibleVisibilityChanged', 'CultureTreeRevealed', 'CityAddedToMap', 'CityRemovedFromMap', 'CityTileOwnershipChanged', 'CitySelectionChanged', 'CityProductionChanged', 'CityProductionQueueChanged'];
        this.activeDetails = null;
        this.activeDetailsEntry = null;
        this.kanbanColumnRefreshHandle = 0;
        this.escapeCloseHandle = 0;
        this.defaultWonderListsBuilt = false;
        this.kanbanWonderListsBuilt = false;
        this.ageCountListBuilt = false;
        this.wonderScope = 'available';
        this.attributeFilter = 'all';
        this.model = WonderScreenModel.getInstance();
        this.closeButton = null;
    }

    getModel() {
        if (!this.model) {
            this.model = WonderScreenModel.getInstance();
        }
        return this.model;
    }
    onEngineInput(inputEvent) {
        if (inputEvent.isCancelInput() || inputEvent.detail.name == 'sys-menu') {
            this.clearPendingEscapeClose();
            inputEvent.stopPropagation();
            inputEvent.preventDefault();
            if (inputEvent.detail.status == InputActionStatuses.FINISH) {
                this.close();
            }
        }
    }

    onEscapeKey(event) {
        if (event.key != 'Escape' && event.code != 'Escape') {
            return;
        }
        if (typeof event.stopImmediatePropagation == 'function') {
            event.stopImmediatePropagation();
        }
        event.stopPropagation();
        event.preventDefault();
        if (event.type == 'keyup' && !this.escapeCloseHandle) {
            this.escapeCloseHandle = window.setTimeout(() => {
                this.escapeCloseHandle = 0;
                this.close();
            }, 0);
        }
    }

    clearPendingEscapeClose() {
        if (!this.escapeCloseHandle) {
            return;
        }
        window.clearTimeout(this.escapeCloseHandle);
        this.escapeCloseHandle = 0;
    }

    onInitialize() {
        this.Root.classList.add('relative');
        this.Root.style.overflow = 'visible';
        this.wonderList = MustGetElement('.wonder-list', this.Root);
        this.completedWonderList = MustGetElement('.completed-wonder-list', this.Root);
        this.kanbanEnemyList = MustGetElement('.kanban-enemy-list', this.Root);
        this.kanbanBuildingList = MustGetElement('.kanban-building-list', this.Root);
        this.kanbanReadyList = MustGetElement('.kanban-ready-list', this.Root);
        this.kanbanNoSiteList = MustGetElement('.kanban-no-site-list', this.Root);
        this.kanbanLockedList = MustGetElement('.kanban-locked-list', this.Root);
        this.kanbanBuiltList = MustGetElement('.kanban-built-list', this.Root);
        this.ageCountList = this.Root.querySelector('.wonder-age-count-list');
        this.showAllCheckbox = this.Root.querySelector('.wonder-show-all-checkbox');

        this.Root.querySelectorAll('.wonder-sort-pill').forEach(sortPill => {
            sortPill.addEventListener('click', () => {
                this.setCompletedSortMode(sortPill.getAttribute('data-sort-mode') ?? 'chronological', true);
            });
        });

        this.Root.querySelectorAll('.wonder-view-pill').forEach(viewPill => {
            viewPill.addEventListener('click', () => {
                this.setViewMode(viewPill.getAttribute('data-view-mode') ?? 'default', true);
            });
        });

        this.Root.querySelectorAll('.wonder-attribute-pill').forEach(attributePill => {
            attributePill.addEventListener('click', () => {
                this.setAttributeFilter(attributePill.getAttribute('data-attribute-filter') ?? 'all', true);
            });
        });

        this.showAllCheckbox?.addEventListener('component-value-changed', event => {
            this.setWonderScope(event.detail.value ? 'all' : 'available', true);
        });

        this.setCompletedSortMode(this.getStoredPreference(WONDER_SCREEN_COMPLETED_SORT_STORAGE_KEY, 'chronological', ['chronological', 'alpha']), false);
        this.setWonderScope(this.getStoredPreference(WONDER_SCREEN_SCOPE_STORAGE_KEY, 'available', ['all', 'available']), false);
        this.setAttributeFilter(this.getStoredPreference(WONDER_SCREEN_ATTRIBUTE_FILTER_STORAGE_KEY, 'all', WONDER_SCREEN_ATTRIBUTE_FILTERS), false);
        this.setViewMode(this.getStoredPreference(WONDER_SCREEN_VIEW_STORAGE_KEY, 'default', ['default', 'kanban']), false);
        this.buildAgeCountList();
    }

    getStoredPreference(key, fallback, validValues) {
        const settingName = WONDER_SCREEN_SETTING_BY_STORAGE_KEY[key];
        const settings = this.readModSettings();
        const storedValue = settings?.[WONDER_SCREEN_MOD_ID]?.[settingName];
        if (validValues.includes(storedValue)) {
            return storedValue;
        }

        try {
            const legacyValue = window.localStorage?.getItem(key);
            if (validValues.includes(legacyValue)) {
                this.writeStoredPreference(key, legacyValue);
                window.localStorage?.removeItem(key);
                return legacyValue;
            }
        }
        catch (error) {
            console.warn('bigwests-wonder-screen: failed to load stored preference', key, error);
        }

        this.writeStoredPreference(key, fallback);
        return fallback;
    }

    setStoredPreference(key, value) {
        this.writeStoredPreference(key, value);
    }

    readModSettings() {
        const legacyPreferences = {};
        for (const [key, settingName] of Object.entries(WONDER_SCREEN_SETTING_BY_STORAGE_KEY)) {
            try {
                const legacyValue = window.localStorage?.getItem(key);
                if (WONDER_SCREEN_LEGACY_STORAGE_VALID_VALUES[key]?.includes(legacyValue)) {
                    legacyPreferences[settingName] = legacyValue;
                }
                window.localStorage?.removeItem(key);
            }
            catch (error) {
                console.warn('bigwests-wonder-screen: failed to migrate legacy preference', key, error);
            }
        }

        let settings = {};
        try {
            const parsedSettings = JSON.parse(window.localStorage?.getItem(WONDER_SCREEN_SETTINGS_KEY) || '{}');
            settings = parsedSettings && typeof parsedSettings == 'object' && !Array.isArray(parsedSettings)
                ? parsedSettings
                : {};
        }
        catch (error) {
            console.warn('bigwests-wonder-screen: failed to read modSettings', error);
        }

        if (Object.keys(legacyPreferences).length > 0) {
            settings[WONDER_SCREEN_MOD_ID] = {
                ...(settings[WONDER_SCREEN_MOD_ID] ?? {}),
                ...legacyPreferences,
            };
            try {
                window.localStorage?.setItem(WONDER_SCREEN_SETTINGS_KEY, JSON.stringify(settings));
            }
            catch (error) {
                console.warn('bigwests-wonder-screen: failed to save migrated legacy preferences', error);
            }
        }

        return settings;
    }

    writeStoredPreference(key, value) {
        const settingName = WONDER_SCREEN_SETTING_BY_STORAGE_KEY[key];
        if (!settingName) {
            return;
        }

        try {
            const settings = this.readModSettings();
            settings[WONDER_SCREEN_MOD_ID] = {
                ...(settings[WONDER_SCREEN_MOD_ID] ?? {}),
                [settingName]: value,
            };
            window.localStorage?.setItem(WONDER_SCREEN_SETTINGS_KEY, JSON.stringify(settings));
            window.localStorage?.removeItem(key);
        }
        catch (error) {
            console.warn('bigwests-wonder-screen: failed to save stored preference', key, error);
        }
    }

    setActivePill(selector, attributeName, activeValue) {
        this.Root.querySelectorAll(selector).forEach(pill => {
            pill.classList.toggle('active', pill.getAttribute(attributeName) == activeValue);
        });
    }

    setCompletedSortMode(sortMode, persist) {
        const normalizedSortMode = sortMode == 'alpha' ? 'alpha' : 'chronological';
        this.setActivePill('.wonder-sort-pill', 'data-sort-mode', normalizedSortMode);
        const modelChanged = this.getModel().setCompletedSortMode(normalizedSortMode);
        if (persist) {
            this.setStoredPreference(WONDER_SCREEN_COMPLETED_SORT_STORAGE_KEY, normalizedSortMode);
        }
        if (modelChanged) {
            engine.synchronizeModels();
        }
    }

    setViewMode(viewMode, persist = false) {
        const kanban = viewMode == 'kanban';
        this.hideVisibleDetails();
        this.Root.classList.toggle('kanban-view', kanban);
        this.Root.classList.toggle('default-view', !kanban);
        this.setActivePill('.wonder-view-pill', 'data-view-mode', kanban ? 'kanban' : 'default');
        if (kanban && this.Root.isConnected) {
            const builtKanbanLists = this.buildKanbanWonderLists();
            if (builtKanbanLists) {
                engine.synchronizeModels();
            }
        }
        this.queueKanbanColumnRefresh();
        if (persist) {
            this.setStoredPreference(WONDER_SCREEN_VIEW_STORAGE_KEY, kanban ? 'kanban' : 'default');
        }
    }

    setWonderScope(scope, persist = false) {
        const normalizedScope = scope == 'available' ? 'available' : 'all';
        const showAll = normalizedScope == 'all';
        this.wonderScope = normalizedScope;
        this.hideVisibleDetails();
        this.Root.classList.toggle('available-only-view', !showAll);
        if (this.showAllCheckbox?.getAttribute('selected') != (showAll ? 'true' : 'false')) {
            this.showAllCheckbox?.setAttribute('selected', showAll ? 'true' : 'false');
        }
        this.queueKanbanColumnRefresh();
        if (persist) {
            this.setStoredPreference(WONDER_SCREEN_SCOPE_STORAGE_KEY, normalizedScope);
        }
    }

    setAttributeFilter(attributeFilter, persist = false) {
        const normalizedFilter = WONDER_SCREEN_ATTRIBUTE_FILTERS.includes(attributeFilter) ? attributeFilter : 'all';
        this.attributeFilter = normalizedFilter;
        this.hideVisibleDetails();
        WONDER_SCREEN_ATTRIBUTE_FILTERS.forEach(filter => {
            this.Root.classList.toggle(`attribute-filter-${filter}`, filter == normalizedFilter);
        });
        this.setActivePill('.wonder-attribute-pill', 'data-attribute-filter', normalizedFilter);
        if (persist) {
            this.setStoredPreference(WONDER_SCREEN_ATTRIBUTE_FILTER_STORAGE_KEY, normalizedFilter);
        }
        const modelChanged = this.getModel().setAttributeFilter(normalizedFilter);
        if (modelChanged) {
            engine.synchronizeModels();
        }
    }

    getKanbanColumnConfigs() {
        const model = this.getModel();
        return [
            {
                column: this.Root.querySelector('.kanban-enemy-column'),
                list: this.kanbanEnemyList,
                count: model.kanbanEnemyCount,
            },
            {
                column: this.Root.querySelector('.kanban-building-column'),
                list: this.kanbanBuildingList,
                count: model.kanbanBuildingCount,
            },
            {
                column: this.Root.querySelector('.kanban-ready-column'),
                list: this.kanbanReadyList,
                count: model.kanbanReadyCount,
            },
            {
                column: this.Root.querySelector('.kanban-no-site-column'),
                list: this.kanbanNoSiteList,
                count: model.kanbanNoSiteCount,
            },
            {
                column: this.Root.querySelector('.kanban-locked-column'),
                list: this.kanbanLockedList,
                count: model.kanbanLockedCount,
            },
            {
                column: this.Root.querySelector('.kanban-built-column'),
                list: this.kanbanBuiltList,
                count: model.kanbanBuiltCount,
            },
        ];
    }

    queueKanbanColumnRefresh(delay = 100) {
        const refreshDelay = Number.isFinite(delay) ? delay : 100;
        if (this.kanbanColumnRefreshHandle) {
            window.clearTimeout(this.kanbanColumnRefreshHandle);
        }
        this.kanbanColumnRefreshHandle = window.setTimeout(() => {
            this.kanbanColumnRefreshHandle = 0;
            this.refreshKanbanColumns();
        }, refreshDelay);
    }

    refreshKanbanColumns() {
        if (!this.Root.isConnected) {
            return;
        }
        const configs = this.getKanbanColumnConfigs();
        configs.forEach(config => {
            config.column?.classList.toggle('kanban-column-empty', config.count == 0);
        });
    }

    getCompactBonusesElement() {
        const bonusList = document.createElement('div');
        bonusList.classList.add('wonder-bonus-list');
        {
            const bonusItem = document.createElement('div');
            bonusItem.classList.add('wonder-bonus-token');
            Databind.for(bonusItem, 'entry.compactBonuses', 'bonus');

            const bonusAmount = document.createElement('span');
            bonusAmount.classList.add('wonder-bonus-amount');
            Databind.locText(bonusAmount, 'bonus.amount');
            bonusItem.appendChild(bonusAmount);

            const bonusIcon = document.createElement('span');
            bonusIcon.classList.add('wonder-bonus-icon');
            Databind.locText(bonusIcon, 'bonus.icon');
            bonusItem.appendChild(bonusIcon);

            bonusList.appendChild(bonusItem);
        }
        return bonusList;
    }

    appendDetailList(parent, className, condition, headerLoc, bindArray, bindItem) {
        const block = document.createElement('div');
        block.classList.add(className);
        Databind.if(block, condition);

        const header = document.createElement('p');
        header.classList.add('wonder-detail-header');
        header.textContent = Locale.compose(headerLoc);
        block.appendChild(header);

        const list = document.createElement('div');
        list.classList.add('wonder-detail-list');
        Databind.for(list, bindArray, bindItem);
        {
            const item = document.createElement('p');
            item.classList.add('wonder-detail-item');
            Databind.locText(item, bindItem == 'buildableCity' ? 'buildableCity.displayString' : bindItem);
            list.appendChild(item);
        }
        block.appendChild(list);
        parent.appendChild(block);
    }

    buildAgeCountList() {
        if (this.ageCountListBuilt || !this.ageCountList) {
            return false;
        }

        const ageCount = document.createElement('div');
        ageCount.classList.add('wonder-age-count');
        Databind.for(ageCount, 'g_BigWestWondersScreenModel.ageWonderSummary', 'ageCount');
        {
            const text = document.createElement('span');
            Databind.locText(text, 'ageCount.text');
            ageCount.appendChild(text);
        }
        this.ageCountList.appendChild(ageCount);
        this.ageCountListBuilt = true;
        return true;
    }

    getDetailsElement(completed) {
        const details = document.createElement('div');
        details.classList.add('wonder-hover-details');

        const detailTitle = document.createElement('p');
        detailTitle.classList.add('wonder-detail-title');
        Databind.locText(detailTitle, 'entry.name');
        details.appendChild(detailTitle);

        const detailStatus = document.createElement('p');
        detailStatus.classList.add('wonder-detail-status');
        Databind.locText(detailStatus, 'entry.statusText');
        details.appendChild(detailStatus);

        const detailDescription = document.createElement('p');
        detailDescription.classList.add('wonder-detail-description');
        Databind.locText(detailDescription, 'entry.description');
        details.appendChild(detailDescription);

        if (!completed) {
            const cost = document.createElement('p');
            cost.classList.add('wonder-detail-cost');
            Databind.locText(cost, 'entry.costString');
            details.appendChild(cost);

            this.appendDetailList(details, 'wonder-detail-requirements', `{{entry.requirementDetails}}.length > 0`, 'LOC_UI_WONDER_SCREEN_REQUIREMENTS_HEADER', 'entry.requirementDetails', 'requirementDetail');
        }

        this.appendDetailList(details, 'wonder-detail-construction', `{{entry.constructingCities}}.length > 0`, 'LOC_UI_WONDER_SCREEN_UNDER_CONSTRUCTION_IN', 'entry.constructingCities', 'constructingCity');
        this.appendDetailList(details, 'wonder-detail-buildable', `{{entry.buildableCities}}.length > 0`, 'LOC_UI_WONDER_SCREEN_BUILDABLE_IN', 'entry.buildableCities', 'buildableCity');

        const owner = document.createElement('p');
        owner.classList.add('wonder-detail-owner');
        Databind.if(owner, '{{entry.completed}}');
        Databind.locText(owner, 'entry.owningText');
        details.appendChild(owner);

        return details;
    }

    closeForInterruption(event) {
        const eventPlayer = event?.player ?? event?.playerID ?? event?.Player ?? event?.PlayerID;
        if (eventPlayer != undefined && eventPlayer != GameContext.localPlayerID) {
            return;
        }
        this.hideVisibleDetails();
        this.close();
    }

    onContextOpen(event) {
        const tagName = event?.detail?.activatedElement?.tagName?.toLowerCase();
        if (!tagName || tagName == 'screen-bigwest-wonders' || tagName == 'mouse-guard') {
            return;
        }
        this.closeForInterruption();
    }

    getEventWonderEntry(event) {
        const target = event.target;
        if (!target || typeof target.closest != 'function') {
            return null;
        }
        const wonderElement = target.closest('.wonder-entry, .wonder-outer');
        if (!wonderElement || !this.Root.contains(wonderElement)) {
            return null;
        }
        return wonderElement.classList.contains('wonder-entry') ? wonderElement : wonderElement.querySelector('.wonder-entry');
    }

    isWithinWonderEntry(wonderEntry, target) {
        return !!(target && typeof target.nodeType == 'number' && wonderEntry.contains(target));
    }

    getWonderEntryAtPoint(clientX, clientY) {
        const entries = Array.from(this.Root.querySelectorAll('.wonder-entry'));
        for (let i = entries.length - 1; i >= 0; i--) {
            const entry = entries[i];
            const hitTarget = entry.closest('.wonder-outer') || entry;
            const rect = hitTarget.getBoundingClientRect();
            if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
                return entry;
            }
        }
        return null;
    }

    showDetailsForEntry(wonderEntry) {
        if (this.activeDetailsEntry == wonderEntry && this.activeDetails) {
            return;
        }

        this.hideVisibleDetails();

        const details = wonderEntry.querySelector('.wonder-hover-details');
        if (!details) {
            return;
        }

        const completed = wonderEntry.closest('.wonder-outer')?.classList.contains('completed') ?? false;
        this.activeDetails = details;
        this.activeDetailsEntry = wonderEntry;
        this.positionDetails(wonderEntry, details, completed);
    }

    onDetailsPointerMove(event) {
        const wonderEntry = this.getWonderEntryAtPoint(event.clientX, event.clientY);
        if (wonderEntry) {
            this.showDetailsForEntry(wonderEntry);
        }
        else if (this.activeDetailsEntry) {
            this.hideVisibleDetails();
        }
    }

    onDetailsPointerLeave() {
        this.hideVisibleDetails();
    }

    onDetailsFocusIn(event) {
        const wonderEntry = this.getEventWonderEntry(event);
        if (wonderEntry) {
            this.showDetailsForEntry(wonderEntry);
        }
    }

    onDetailsFocusOut(event) {
        const wonderEntry = this.getEventWonderEntry(event);
        if (!wonderEntry || this.isWithinWonderEntry(wonderEntry, event.relatedTarget)) {
            return;
        }
        this.hideVisibleDetails();
    }

    getDetailsRectForPositioning(details, maxWidth) {
        const measureDetails = details.cloneNode(true);
        measureDetails.classList.remove('visible');
        measureDetails.style.display = 'block';
        measureDetails.style.opacity = '0';
        measureDetails.style.pointerEvents = 'none';
        measureDetails.style.left = '-10000px';
        measureDetails.style.top = '-10000px';
        measureDetails.style.maxHeight = '';
        measureDetails.style.maxWidth = `${maxWidth}px`;
        this.Root.appendChild(measureDetails);

        const detailsRect = measureDetails.getBoundingClientRect();
        const width = detailsRect.width || measureDetails.offsetWidth || measureDetails.scrollWidth || 352;
        const height = detailsRect.height || measureDetails.offsetHeight || measureDetails.scrollHeight || 180;
        this.Root.removeChild(measureDetails);
        return {
            width,
            height,
        };
    }

    getDetailsBoundaryRect(wonderEntry, rootRect) {
        const scrollable = this.Root.querySelector('.wonders-screen-scrollable');
        const section = wonderEntry.closest('.all-wonders-box, .completed-wonders-box, .kanban-board, .wonder-column');
        const scrollableRect = scrollable?.getBoundingClientRect() ?? rootRect;
        const sectionRect = section?.getBoundingClientRect() ?? rootRect;
        return {
            left: Math.max(rootRect.left, scrollableRect.left, sectionRect.left),
            right: Math.min(rootRect.right, scrollableRect.right, sectionRect.right),
            top: Math.max(rootRect.top, scrollableRect.top, sectionRect.top),
            bottom: Math.min(rootRect.bottom, scrollableRect.bottom, sectionRect.bottom),
        };
    }

    getWonderRowInfo(wonderEntry) {
        const outer = wonderEntry.closest('.wonder-outer') || wonderEntry;
        const list = outer.closest('.wonder-list, .completed-wonder-list, .kanban-wonder-list') || outer.parentElement;
        const outerRect = outer.getBoundingClientRect();
        const rowTolerance = Math.max(6, outerRect.height * 0.25);
        const rowItems = Array.from(list?.querySelectorAll('.wonder-outer') || [])
            .filter(item => {
                const rect = item.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0 && Math.abs(rect.top - outerRect.top) <= rowTolerance;
            })
            .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        const index = rowItems.indexOf(outer);
        return {
            index,
            count: rowItems.length,
        };
    }

    positionDetails(wonderEntry, details, completed) {
        if (!details.bigwestHomeParent) {
            details.bigwestHomeParent = details.parentElement;
        }
        details.classList.remove('visible');
        details.style.display = 'none';
        details.style.visibility = 'hidden';

        try {
            const cardRect = wonderEntry.getBoundingClientRect();
            const rootRect = this.Root.getBoundingClientRect();
            const anchorRect = rootRect;
            const boundaryRect = this.getDetailsBoundaryRect(wonderEntry, rootRect);
            const viewportWidth = document.documentElement.clientWidth || window.innerWidth || rootRect.right;
            const viewportHeight = document.documentElement.clientHeight || window.innerHeight || rootRect.bottom;
            const margin = 10;
            const boundaryLeft = Math.max(boundaryRect.left, 0) + margin;
            const boundaryRight = Math.min(boundaryRect.right, viewportWidth) - margin;
            const boundaryTop = Math.max(boundaryRect.top, 0) + margin;
            const boundaryBottom = Math.min(boundaryRect.bottom, viewportHeight) - margin;
            const maxDetailsWidth = Math.max(220, boundaryRight - boundaryLeft);
            const detailsRect = this.getDetailsRectForPositioning(details, maxDetailsWidth);
            const spaceBelow = boundaryBottom - cardRect.bottom - margin;
            const spaceAbove = cardRect.top - boundaryTop - margin;
            const openUp = completed || (detailsRect.height > spaceBelow && spaceAbove > spaceBelow);
            const preferredTop = openUp ? cardRect.top - detailsRect.height - margin : cardRect.bottom + margin;
            const maxTop = Math.max(boundaryTop, boundaryBottom - detailsRect.height);
            const viewportTop = Math.min(Math.max(preferredTop, boundaryTop), maxTop);
            const rowInfo = this.getWonderRowInfo(wonderEntry);
            const inRightEdgeColumns = rowInfo.index >= 0 && rowInfo.count > 1 && rowInfo.index >= rowInfo.count - 2;
            const wouldOverflowRight = cardRect.left + detailsRect.width > boundaryRight;
            const preferredLeft = inRightEdgeColumns || wouldOverflowRight ? cardRect.right - detailsRect.width : cardRect.left;
            const maxLeft = Math.max(boundaryLeft, boundaryRight - detailsRect.width);
            const viewportLeft = Math.min(Math.max(preferredLeft, boundaryLeft), maxLeft);

            details.style.left = `${viewportLeft - anchorRect.left}px`;
            details.style.top = `${viewportTop - anchorRect.top}px`;
            details.style.maxHeight = `${boundaryBottom - boundaryTop}px`;
            details.style.maxWidth = `${maxDetailsWidth}px`;
        }
        catch (error) {
            console.warn('bigwests-wonder-screen: failed to position wonder details', error);
            details.style.left = '0px';
            details.style.top = '7.6rem';
        }

        details.style.display = 'block';
        if (details.parentElement != this.Root) {
            this.Root.appendChild(details);
        }
        details.style.visibility = 'visible';
        details.classList.add('visible');
    }

    hideDetails(details) {
        details.classList.remove('visible');
        details.style.display = 'none';
        details.style.visibility = 'hidden';
        details.style.left = '';
        details.style.top = '';
        details.style.maxHeight = '';
        details.style.maxWidth = '';
        if (details.bigwestHomeParent && details.parentElement != details.bigwestHomeParent) {
            details.bigwestHomeParent.appendChild(details);
        }
        if (this.activeDetails == details) {
            this.activeDetails = null;
            this.activeDetailsEntry = null;
        }
    }

    hideVisibleDetails() {
        this.Root.querySelectorAll('.wonder-hover-details').forEach(details => this.hideDetails(details));
    }

    getWonderContainer(completed, filterExpression = null, bindArray = 'g_BigWestWondersScreenModel.wonderData') {
        const wonderOuterContainer = document.createElement('fxs-hslot');
        wonderOuterContainer.classList.add('wonder-outer', 'relative', 'flex', 'pointer-events-auto');
        Databind.for(wonderOuterContainer, bindArray, 'entry');
        {
            if (filterExpression) {
                Databind.if(wonderOuterContainer, filterExpression);
            }
            else {
                Databind.if(wonderOuterContainer, `{{entry.completed}} == ${completed}`);
            }
            if (!completed) {
                Databind.classToggle(wonderOuterContainer, 'locked', "!{{entry.isUnlocked}}");
            }

            Databind.classToggle(wonderOuterContainer, 'completed', "entry.completed");
            Databind.classToggle(wonderOuterContainer, 'player-constructing', "entry.isPlayerConstructing");
            Databind.classToggle(wonderOuterContainer, 'other-constructing', "entry.isNonPlayerConstructing");
            Databind.classToggle(wonderOuterContainer, 'competing-constructing', "entry.isCompeting");
            Databind.classToggle(wonderOuterContainer, 'player-owned', "entry.playerOwned");
            Databind.classToggle(wonderOuterContainer, 'opponent-owned', "entry.opponentOwned");
            Databind.classToggle(wonderOuterContainer, 'ready', "entry.isBuildable");
            Databind.classToggle(wonderOuterContainer, 'blocked', "entry.isBlocked");
            Databind.classToggle(wonderOuterContainer, 'unlocked-context', "entry.isUnlockedNotSelectedCityBuildable");
            Databind.classToggle(wonderOuterContainer, 'not-player-available', "!{{entry.isAvailableToLocalPlayer}}");
            Databind.classToggle(wonderOuterContainer, 'not-current-player-available', "!{{entry.isCurrentAgeAvailableToLocalPlayer}}");
            Databind.classToggle(wonderOuterContainer, 'attribute-cultural', 'entry.hasCulturalAttribute');
            Databind.classToggle(wonderOuterContainer, 'attribute-economic', 'entry.hasEconomicAttribute');
            Databind.classToggle(wonderOuterContainer, 'attribute-militaristic', 'entry.hasMilitaristicAttribute');
            Databind.classToggle(wonderOuterContainer, 'attribute-scientific', 'entry.hasScientificAttribute');

            const wonderEntry = document.createElement('div');
            wonderEntry.classList.add('wonder-entry', 'group', 'relative', 'flex', 'flex-col');

            wonderEntry.setAttribute("data-audio-press-ref", "data-audio-select-press");
            Databind.attribute(wonderEntry, 'wonder-name', "entry.name");
            Databind.attribute(wonderEntry, 'wonder-description', "entry.description");
            Databind.attribute(wonderEntry, 'wonder-completed', "entry.completed");
            const wonderInnerContainer = document.createElement('div');
            wonderInnerContainer.classList.add('wonder-entry-internal', 'flex', 'flex-col', 'relative', 'grow');

            const wonderTopContainer = document.createElement('div');
            wonderTopContainer.classList.add('wonder-top-container', 'flex');

            const entryIcon = document.createElement("div");
            entryIcon.classList.value = "wonder-entry-icon bg-contain bg-no-repeat relative";
            Databind.attribute(entryIcon, 'wonder-icon', "entry.icon");
            entryIcon.setAttribute('data-bind-style-background-image-url', `{{entry.icon}}`);
            wonderTopContainer.appendChild(entryIcon);

            const compactBonuses = this.getCompactBonusesElement();
            wonderTopContainer.appendChild(compactBonuses);

            const badgeStack = document.createElement('div');
            badgeStack.classList.add('wonder-badge-stack');
            wonderTopContainer.appendChild(badgeStack);

            const statusBadge = document.createElement('div');
            statusBadge.classList.add('wonder-status-badge');
            Databind.locText(statusBadge, 'entry.statusBadgeText');
            badgeStack.appendChild(statusBadge);

            const completedTurnBadge = document.createElement('div');
            completedTurnBadge.classList.add('wonder-status-badge', 'wonder-turn-badge');
            Databind.if(completedTurnBadge, '{{entry.hasCompletedTurn}}');
            Databind.locText(completedTurnBadge, 'entry.completedTurnText');
            badgeStack.appendChild(completedTurnBadge);

            const enemyBadge = document.createElement('div');
            enemyBadge.classList.add('wonder-status-badge', 'wonder-enemy-badge');
            Databind.if(enemyBadge, '{{entry.hasEnemyBadge}}');
            Databind.locText(enemyBadge, 'entry.enemyBadgeText');
            badgeStack.appendChild(enemyBadge);

            const costBadge = document.createElement('div');
            costBadge.classList.add('wonder-card-cost');
            Databind.if(costBadge, '!{{entry.completed}}');
            Databind.locText(costBadge, 'entry.costString');
            badgeStack.appendChild(costBadge);

            const completedLeaderPortrait = document.createElement('leader-icon');
            completedLeaderPortrait.classList.add('wonder-completed-leader-portrait', 'bg-contain', 'bg-no-repeat');
            completedLeaderPortrait.style.setProperty('position', 'absolute', 'important');
            completedLeaderPortrait.style.setProperty('right', '-0.24rem', 'important');
            completedLeaderPortrait.style.setProperty('bottom', '0.1rem', 'important');
            completedLeaderPortrait.style.setProperty('width', '1.22rem', 'important');
            completedLeaderPortrait.style.setProperty('height', '1.22rem', 'important');
            completedLeaderPortrait.style.setProperty('transform', 'translate(0.42rem, 0.68rem)', 'important');
            completedLeaderPortrait.style.setProperty('z-index', '3');
            completedLeaderPortrait.style.setProperty('pointer-events', 'none');
            Databind.if(completedLeaderPortrait, '{{entry.hasCompletedLeaderPortrait}}');
            Databind.attribute(completedLeaderPortrait, 'leader', 'entry.completedLeaderType');
            Databind.attribute(completedLeaderPortrait, 'bg-color', 'entry.completedLeaderBackgroundColor');
            Databind.attribute(completedLeaderPortrait, 'fg-color', 'entry.completedLeaderForegroundColor');
            wonderTopContainer.appendChild(completedLeaderPortrait);

            wonderInnerContainer.appendChild(wonderTopContainer);

            const unlockRequirement = document.createElement('p');
            unlockRequirement.classList.add('wonder-unlock-requirement');
            Databind.if(unlockRequirement, '!{{entry.completed}} && !{{entry.isUnlocked}}');
            Databind.locText(unlockRequirement, 'entry.lockedRequirementSummary');
            wonderInnerContainer.appendChild(unlockRequirement);

            const footer = document.createElement('div');
            footer.classList.add('wonder-name-footer');
            const entryName = document.createElement('p');
            entryName.classList.add('wonder-name-text');
            Databind.locText(entryName, 'entry.name');
            footer.appendChild(entryName);
            wonderInnerContainer.appendChild(footer);

            const details = this.getDetailsElement(completed);
            wonderInnerContainer.appendChild(details);

            wonderEntry.appendChild(wonderInnerContainer);
            wonderOuterContainer.appendChild(wonderEntry);
        }
        return wonderOuterContainer;
    }

    buildDefaultWonderLists() {
        if (this.defaultWonderListsBuilt) {
            return false;
        }

        this.wonderList.appendChild(this.getWonderContainer(false, '{{entry.completed}} == false && {{entry.matchesAttributeFilter}}'));
        this.completedWonderList.appendChild(this.getWonderContainer(true, '{{entry.completed}} == true && {{entry.matchesAttributeFilter}}'));
        this.defaultWonderListsBuilt = true;
        return true;
    }

    buildKanbanWonderLists() {
        if (this.kanbanWonderListsBuilt) {
            return false;
        }

        this.kanbanEnemyList.appendChild(this.getWonderContainer(false, null, 'g_BigWestWondersScreenModel.kanbanEnemyData'));
        this.kanbanBuildingList.appendChild(this.getWonderContainer(false, null, 'g_BigWestWondersScreenModel.kanbanBuildingData'));
        this.kanbanReadyList.appendChild(this.getWonderContainer(false, null, 'g_BigWestWondersScreenModel.kanbanReadyData'));
        this.kanbanNoSiteList.appendChild(this.getWonderContainer(false, null, 'g_BigWestWondersScreenModel.kanbanNoSiteData'));
        this.kanbanLockedList.appendChild(this.getWonderContainer(false, null, 'g_BigWestWondersScreenModel.kanbanLockedData'));
        this.kanbanBuiltList.appendChild(this.getWonderContainer(true, null, 'g_BigWestWondersScreenModel.kanbanBuiltData'));
        this.kanbanWonderListsBuilt = true;
        return true;
    }

    onAttach() {
        const attachStart = getPerfNow();
        super.onAttach();
        this.Root.addEventListener(InputEngineEventName, this.engineInputListener);
        window.addEventListener(InputEngineEventName, this.engineInputListener, true);
        document.addEventListener(InputEngineEventName, this.engineInputListener, true);
        window.addEventListener('keydown', this.escapeKeyListener, true);
        window.addEventListener('keyup', this.escapeKeyListener, true);
        document.addEventListener('keydown', this.escapeKeyListener, true);
        document.addEventListener('keyup', this.escapeKeyListener, true);
        window.addEventListener('mousemove', this.showDetailsListener);
        this.Root.addEventListener('mouseleave', this.hideDetailsListener);
        this.Root.addEventListener('focusin', this.focusDetailsListener);
        this.Root.addEventListener('focusout', this.blurDetailsListener);
        this.dismissEventNames.forEach(eventName => engine.on(eventName, this.closeForInterruptionListener, this));
        engine.on('OnContextManagerOpen', this.contextOpenListener, this);
        this.kanbanRefreshEventNames.forEach(eventName => engine.on(eventName, this.refreshKanbanColumnsListener, this));
        this.Root.querySelector('.wonders-screen-scrollable')?.addEventListener('scroll', this.hideVisibleDetailsListener);

        this.closeButton = this.Root.querySelector("fxs-close-button");
        if (this.closeButton) {
            this.closeButton.addEventListener('action-activate', this.closeListener);
        }
        else {
            console.warn('bigwests-wonder-screen: close button not found during attach');
        }

        const model = this.getModel();
        model.setScreenOpen(true);

        const modelStart = getPerfNow();
        const modelRefreshed = model.updateForOpen();
        logPerfDuration('open updateForOpen call', modelStart, modelRefreshed ? '(refreshed)' : '(cached)');

        const defaultListStart = getPerfNow();
        const defaultListsWereBuilt = this.defaultWonderListsBuilt;
        this.buildDefaultWonderLists();
        logPerfDuration('open build default lists', defaultListStart, defaultListsWereBuilt ? '(cached)' : '(created)');
        if (this.Root.classList.contains('kanban-view')) {
            const kanbanListStart = getPerfNow();
            const kanbanListsWereBuilt = this.kanbanWonderListsBuilt;
            this.buildKanbanWonderLists();
            logPerfDuration('open build kanban lists', kanbanListStart, kanbanListsWereBuilt ? '(cached)' : '(created)');
        }
        const synchronizeStart = getPerfNow();
        engine.synchronizeModels();
        logPerfDuration('open synchronizeModels', synchronizeStart);
        this.queueKanbanColumnRefresh(100);
        logPerfDuration('screen onAttach total', attachStart, `(kanban=${this.Root.classList.contains('kanban-view')})`);
    }

    onDetach() {
        this.getModel().setScreenOpen(false);
        if (this.closeButton) {
            this.closeButton.removeEventListener('action-activate', this.closeListener);
            this.closeButton = null;
        }
        this.Root.removeEventListener(InputEngineEventName, this.engineInputListener);
        window.removeEventListener(InputEngineEventName, this.engineInputListener, true);
        document.removeEventListener(InputEngineEventName, this.engineInputListener, true);
        window.removeEventListener('keydown', this.escapeKeyListener, true);
        window.removeEventListener('keyup', this.escapeKeyListener, true);
        document.removeEventListener('keydown', this.escapeKeyListener, true);
        document.removeEventListener('keyup', this.escapeKeyListener, true);
        window.removeEventListener('mousemove', this.showDetailsListener);
        this.Root.removeEventListener('mouseleave', this.hideDetailsListener);
        this.Root.removeEventListener('focusin', this.focusDetailsListener);
        this.Root.removeEventListener('focusout', this.blurDetailsListener);
        this.dismissEventNames.forEach(eventName => engine.off(eventName, this.closeForInterruptionListener, this));
        engine.off('OnContextManagerOpen', this.contextOpenListener, this);
        this.kanbanRefreshEventNames.forEach(eventName => engine.off(eventName, this.refreshKanbanColumnsListener, this));
        this.Root.querySelector('.wonders-screen-scrollable')?.removeEventListener('scroll', this.hideVisibleDetailsListener);
        if (this.kanbanColumnRefreshHandle) {
            window.clearTimeout(this.kanbanColumnRefreshHandle);
            this.kanbanColumnRefreshHandle = 0;
        }
        this.clearPendingEscapeClose();
        this.hideVisibleDetails();
        super.onDetach();
    }

    close() {
        super.close();
    }

}

Controls.define('screen-bigwest-wonders', {
    createInstance: ScreenWonders,
    description: 'Wonder Screen.',
    styles: ['fs://game/bigwests-wonder-screen/data/screen-wonders.css'],
    content: ['fs://game/bigwests-wonder-screen/data/screen-wonders.html'],
    attributes: [],
    classNames: ["trigger-nav-help", "w-full", "h-full"]
});
