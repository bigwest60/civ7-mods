/*
 * Victory Watch extends Civ VII's navy/gold panel language, rather than
 * introducing a separate dashboard identity. Read urgency first, evidence
 * second, then locate a scouted target. Native controls preserve navigation.
 */
import Panel from "/core/ui/panel-support.js";
import ContextManager from "/core/ui/context-manager/context-manager.js";
import { InputEngineEventName } from "/core/ui/input/input-support.js";
import { RaiseDiplomacyEvent } from "/base-standard/ui/diplomacy/diplomacy-events.js";
import { PATHS, collectSnapshot, raceAdvice, buildActionPlan, unitFor } from "/bigwests-victory-watch/ui/victory-watch-model.js";

const REFRESH_EVENTS = [
    "LocalPlayerTurnBegin", "VictoryCountdownChanged", "VictoryDominanceChanged", "VictoryPointsChanged", "VPChanged",
    "CityAddedToMap", "CityRemovedFromMap", "CityTileOwnershipChanged",
    "ConstructibleAddedToMap", "ConstructibleChanged", "ConstructibleRemovedFromMap",
    "ConstructibleVisibilityChanged", "PlotVisibilityChanged", "DiplomacyMeet",
    "DiplomacyDeclareWar", "DiplomacyMakePeace", "DiplomacyRelationshipChanged",
    "DiplomacyEventEnded", "DiplomacyEventSupportChanged", "DiplomacyEventCanceled", "DiplomacyQueueChanged",
    "GreatWorkCreated", "GreatWorkMoved", "GreatWorkArchived", "GreatWorkSlotCreated",
    "TradeRouteAddedToMap", "TradeRouteRemovedFromMap", "TradeRouteChanged",
    "CityReligionChanged", "UrbanReligionChanged", "RuralReligionChanged",
    "AgeProgressionChanged", "PlayerAgeTransitionComplete",
];

function text(parent, className, value) {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = value;
    parent.appendChild(element);
    return element;
}

function button(parent, caption, callback, key) {
    const element = document.createElement("fxs-button");
    element.setAttribute("caption", caption);
    element.setAttribute("data-vw-key", key);
    element.addEventListener("action-activate", callback);
    parent.appendChild(element);
    return element;
}

function countdownText(row) {
    if (row.mode === "exploration") {
        return row.completed ? "Legacy Path completed; earned rewards remain"
            : row.nextMilestone === null ? "At final score threshold; confirm reward state"
                : `Next score threshold: ${row.nextMilestone} (${row.nextMilestone - row.points} more); earned rewards may persist if scores fall`;
    }
    return row.won ? "Victory already awarded"
        : row.active ? `${row.remaining} turn(s) remaining`
        : row.dominant ? `Countdown blocked (${row.turns}/${row.duration} turns recorded)`
        : `No active countdown (${row.turns}/${row.duration} turns recorded)`;
}

class VictoryWatch extends Panel {
    goal = "science";
    mode = "modern";
    refreshHandle = 0;
    expandedRows = new Set();
    closeListener = () => this.close();
    refreshListener = () => this.refresh();
    scheduleRefresh = () => {
        if (!this.refreshHandle) this.refreshHandle = window.setTimeout(() => {
            this.refreshHandle = 0;
            this.refresh();
        }, 150);
    };
    inputListener = event => {
        if (event.isCancelInput() || event.detail.name === "sys-menu") {
            event.stopPropagation();
            event.preventDefault();
            if (event.detail.status === InputActionStatuses.FINISH) this.close();
        }
    };

    onInitialize() {
        super.onInitialize();
        const goals = this.Root.querySelector(".vw-goals");
        text(goals, "vw-goal-label", "My goal: ");
        for (const path of PATHS) {
            const control = button(goals, path.label, () => {
                this.goal = path.id;
                this.refresh();
            }, `goal-${path.id}`);
            control.setAttribute("data-goal", path.id);
        }
    }

    onAttach() {
        super.onAttach();
        this.Root.querySelector(".vw-close").addEventListener("action-activate", this.closeListener);
        this.Root.querySelector(".vw-refresh").addEventListener("action-activate", this.refreshListener);
        this.Root.addEventListener(InputEngineEventName, this.inputListener);
        REFRESH_EVENTS.forEach(event => engine.on(event, this.scheduleRefresh, this));
        this.refresh();
    }

    onDetach() {
        REFRESH_EVENTS.forEach(event => engine.off(event, this.scheduleRefresh, this));
        window.clearTimeout(this.refreshHandle);
        this.refreshHandle = 0;
        this.Root.querySelector(".vw-close").removeEventListener("action-activate", this.closeListener);
        this.Root.querySelector(".vw-refresh").removeEventListener("action-activate", this.refreshListener);
        this.Root.removeEventListener(InputEngineEventName, this.inputListener);
        super.onDetach();
    }

    refresh() {
        const list = this.Root.querySelector(".vw-list");
        const own = this.Root.querySelector(".vw-own");
        const status = this.Root.querySelector(".vw-status");
        const planContainer = this.Root.querySelector(".vw-plan");
        const focusedKey = document.activeElement?.getAttribute("data-vw-key");
        const scrollable = this.Root.querySelector(".fxs-scrollable-content-container") ?? this.Root.querySelector(".vw-scroll");
        const scrollTop = scrollable.scrollTop;
        own.textContent = "";
        status.textContent = "";
        try {
            while (list.firstChild) list.removeChild(list.firstChild);
            while (planContainer.firstChild) planContainer.removeChild(planContainer.firstChild);
            this.Root.querySelectorAll("[data-goal]").forEach(control => {
                const selected = control.getAttribute("data-goal") === this.goal;
                control.classList.toggle("vw-selected", selected);
                control.setAttribute("aria-pressed", String(selected));
            });
            const snapshot = collectSnapshot({
                Game, GameContext, GameInfo, Players, GameplayMap, RevealedStates, VictoryTrackerTypes, Locale,
                DiplomacyProjectStatus: typeof DiplomacyProjectStatus === "undefined" ? undefined : DiplomacyProjectStatus,
                DiplomacyActionTargetTypes: typeof DiplomacyActionTargetTypes === "undefined" ? undefined : DiplomacyActionTargetTypes,
                DiplomacyActionGroups: typeof DiplomacyActionGroups === "undefined" ? undefined : DiplomacyActionGroups,
                Database: typeof Database === "undefined" ? undefined : Database,
            });
            this.mode = snapshot.mode;
            this.Root.querySelector(".vw-subtitle").textContent = snapshot.mode === "exploration"
                ? "Exploration Age / Legacy Path progress and future-scoring disruption"
                : snapshot.mode === "modern" ? "Modern Age / a primary counter, parallel pressure, and a verified stop"
                    : "Exploration Legacy Paths / Modern victory deterrence";
            this.Root.querySelector(".vw-goals").firstChild.textContent = snapshot.mode === "exploration" ? "My Legacy Path: " : "My goal: ";
            if (snapshot.message) {
                text(list, "vw-empty", snapshot.message);
                return;
            }
            const ownGoal = snapshot.own.find(row => row.path === this.goal);
            own.textContent = ownGoal?.mode === "exploration"
                ? `Your ${ownGoal.pathName}: ${ownGoal.points} / ${ownGoal.target} ${ownGoal.unit}. ${countdownText(ownGoal)}.`
                : ownGoal
                ? `Your ${ownGoal.label.toLowerCase()} goal: ${ownGoal.points} / ${ownGoal.target > 0 ? ownGoal.target : "unknown"} ${unitFor(ownGoal.path)} needed. ${countdownText(ownGoal)}.`
                : "Your selected path is disabled or its data is unavailable.";
            status.textContent = snapshot.warnings.length
                ? `Incomplete intelligence: ${snapshot.warnings.join(" ")}`
                : snapshot.mode === "exploration"
                    ? `Turn ${snapshot.turn} | ${snapshot.pathCount} enabled Legacy Path(s) | ${snapshot.rivals.filter(row => !row.completed).length} unfinished rival path(s) | No victory countdowns`
                    : `Turn ${snapshot.turn} | ${snapshot.pathCount} enabled path(s) | ${snapshot.rivals.filter(row => row.active && !row.won).length} active rival countdown(s)`;
            this.renderPlan(planContainer, buildActionPlan(snapshot.rivals, ownGoal, snapshot.own));
            if (!snapshot.rivals.length) text(list, "vw-empty", "No assessable met rivals. Unmet rivals and teammates are excluded; unavailable data is not evidence of safety.");
            for (const row of snapshot.rivals) this.renderRival(list, row, ownGoal, snapshot.own);
        } catch (error) {
            console.error("bigwests-victory-watch: refresh failed", error);
            status.textContent = "Victory intelligence unavailable.";
            text(list, "vw-error", `${error.message}. Use the native victory screen; try Refresh after loading an active game.`);
        }
        scrollable.scrollTop = scrollTop;
        if (focusedKey) {
            const replacement = [...this.Root.querySelectorAll("[data-vw-key]")]
                .find(control => control.getAttribute("data-vw-key") === focusedKey);
            replacement?.focus();
        }
    }

    renderPlan(container, plan) {
        if (!plan) {
            text(container, "vw-evidence", this.mode === "exploration"
                ? "No unfinished rival Legacy Path can be ranked from the available data. Earned rewards cannot be revoked; check warnings and your own development."
                : "No preventable rival path can be ranked from the available data. Check warnings and the native victory screen.");
            return;
        }
        const heading = text(container, "vw-target-heading", "");
        text(heading, "vw-plan-title", plan.posture);
        const controls = text(heading, "vw-plan-actions", "");
        if (plan.mode !== "exploration") button(controls, "Open Victories", () => this.openVictories(), "plan-victories");
        if (plan.target) button(controls, "Locate target", () => this.locate(plan.target.location), "plan-locate");
        button(controls, "Open diplomacy", () => this.openDiplomacy(plan.rival.playerID), "plan-diplomacy");
        const key = `priority-${plan.rival.playerID}-${plan.rival.path}`;
        const toggle = button(controls, "Full action plan", () => {
            if (this.expandedRows.has(key)) this.expandedRows.delete(key);
            else this.expandedRows.add(key);
            updateDisclosure();
        }, "priority-details");
        text(container, "vw-plan-objective", plan.objective);
        text(container, "vw-evidence", plan.reason);
        if (!plan.rival.active) text(container, "vw-evidence", plan.mode === "exploration"
            ? "Prevent future milestones; already-earned rewards cannot be revoked. Rank is a progress heuristic, not an estimate of turns remaining."
            : "Preparation priority, not an immediate victory deadline.");
        plan.summary.forEach((step, index) => {
            const item = text(container, "vw-step", "");
            text(item, "vw-step-number", String(index + 1));
            const content = text(item, "vw-step-content", "");
            text(content, "vw-step-title", step.title);
            text(content, "vw-evidence", step.body);
        });
        const details = text(container, "vw-operation", "");
        const updateDisclosure = () => {
            const expanded = this.expandedRows.has(key);
            details.style.display = expanded ? "flex" : "none";
            toggle.setAttribute("caption", expanded ? "Hide full plan" : "Full action plan");
            toggle.setAttribute("aria-expanded", String(expanded));
            if (expanded && !details.firstChild) this.renderOperation(details, plan);
        };
        updateDisclosure();
    }

    renderOperation(container, plan) {
        text(container, "vw-section-title", "Step-by-step deterrence plan");
        text(container, "vw-evidence", plan.mode === "exploration"
            ? "Read the milestone, verify the asset, then act. Support steps run in parallel; do not sacrifice your own Legacy Path for an unverified target."
            : "Do steps 1-3 this turn. Steps 4-6 run alongside step 3; never wait on them.");
        for (const [index, step] of plan.steps.entries()) {
            const item = text(container, "vw-operation-step", "");
            text(item, "vw-step-number", String(index + 1));
            const copy = text(item, "vw-operation-copy", "");
            text(copy, "vw-step-title", step.title);
            const how = text(copy, "vw-how", "");
            text(how, "vw-how-label", "Do this:");
            step.how.forEach((line, letter) => {
                const row = text(how, "vw-how-item", "");
                text(row, "vw-how-letter", `${String.fromCharCode(97 + letter)}.`);
                text(row, "vw-how-text", line);
            });
            text(copy, "vw-why", `Why: ${step.body}`);
            const check = text(item, "vw-step-check", "");
            text(check, "vw-check-label", "Check for success");
            text(check, "vw-evidence", step.check);
        }
        text(container, "vw-section-title", "Espionage, sanctions & defense");
        text(container, "vw-evidence", "Availability is a live initiation check, not a promise of success. Listed Influence is not lifetime cost: verify upkeep, discovery penalties, and cancellation terms in Diplomacy. "
            + (plan.mode === "exploration" ? "No mission completion estimate is a prediction of when the age will end." : "A mission finishing on the deadline is unsafe."));
        for (const option of plan.options) {
            const item = text(container, "vw-option", "");
            const heading = text(item, "vw-target-heading", "");
            text(heading, "vw-option-name", option.label);
            text(heading, `vw-option-state${option.usable ? " vw-usable" : ""}`, option.statusLabel);
            text(item, "vw-option-facts", `${option.channel} / ${option.costText}${option.city ? ` / ${option.city.city}` : ""}`);
            text(item, "vw-evidence", option.reason);
            if (option.cityTarget && !option.city && !option.effectActive) {
                text(item, "vw-caution", "No matching currently visible city target is verified. Scout first; select an eligible city in Diplomacy. Hidden target names are not read.");
            }
            text(item, `vw-option-timing${["too-late", "uncertain"].includes(option.deadline) ? " vw-error" : ""}`, option.timing);
            text(item, "vw-evidence", option.effect);
        }
    }

    renderRival(list, row, ownGoal, ownPaths) {
        const section = text(list, `vw-rival${row.active ? " vw-active" : ""}`, "");
        const heading = text(section, "vw-row-heading", "");
        const identity = text(heading, "vw-identity", "");
        const icon = text(identity, "vw-path-icon", "");
        icon.setAttribute("aria-hidden", "true");
        icon.style.backgroundImage = UI.getIconCSS(PATHS.find(path => path.id === row.path).classType);
        const name = text(identity, "vw-name-group", "");
        text(name, "vw-name", row.displayName ?? row.playerName);
        text(name, "vw-identity-meta", `${row.civilization ? `${row.civilization} / ` : ""}${row.mode === "exploration" ? `${row.pathName} / ${row.label} Legacy Path` : `${row.label} victory`}`);
        text(heading, "vw-urgency", row.active && !row.won ? `${row.remaining} turns left` : row.urgency);
        text(section, "vw-progress", row.mode === "exploration"
            ? `${row.points} / ${row.target} ${row.unit} | ${countdownText(row)} | ${row.atWar ? "At war" : "At peace"} | ${row.targets.length} inspection candidate(s)`
            : `${row.points} / ${row.target > 0 ? row.target : "?"} ${unitFor(row.path)} needed | ${row.atWar ? "At war" : "At peace"} | ${row.targets.length} verified target(s)`);
        if (row.won || row.completed) {
            text(section, "vw-evidence", raceAdvice(ownGoal, row));
            return;
        }
        const next = row.targets[0];
        text(section, "vw-next", next
            ? `${row.mode === "exploration" ? "Inspect first" : "First target"}: ${next.city} - ${next.kind}`
            : "Next: scout this rival's cities and relevant tiles, then Refresh to identify a target.");
        const key = `${row.playerID}-${row.path}`;
        const controls = text(section, "vw-row-controls", "");
        const details = text(section, "vw-details", "");
        if (row.mode !== "exploration") button(controls, "Open Victories", () => this.openVictories(), `victories-${key}`);
        if (next) button(controls, "Locate target", () => this.locate(next.location), `first-${key}`);
        button(controls, "Open diplomacy", () => this.openDiplomacy(row.playerID), `diplomacy-${key}`);
        const toggle = button(controls, this.expandedRows.has(key) ? "Hide evidence" : "Plan & evidence", () => {
            if (this.expandedRows.has(key)) this.expandedRows.delete(key);
            else this.expandedRows.add(key);
            updateDisclosure();
        }, `details-${key}`);
        const updateDisclosure = () => {
            const expanded = this.expandedRows.has(key);
            details.style.display = expanded ? "flex" : "none";
            toggle.setAttribute("caption", expanded ? "Hide evidence" : "Plan & evidence");
            toggle.setAttribute("aria-expanded", String(expanded));
            if (!expanded || details.firstChild) return;
            this.renderOperation(details, buildActionPlan([row], ownGoal, ownPaths));
            for (const prereq of row.prereqs.filter(item => item.current < item.total)) {
                text(details, "vw-evidence", `Unmet prerequisite: ${prereq.description} (${prereq.current}/${prereq.total})`);
            }
            text(details, "vw-caution", row.guidance.caution);
            if (!row.targets.length) {
                text(details, "vw-evidence", "Missing targets are not evidence that infrastructure is absent.");
            }
            for (const target of row.targets) {
                const item = text(details, "vw-target", "");
                const title = text(item, "vw-target-heading", "");
                text(title, "vw-target-name", `${target.city} - ${target.kind}`);
                button(title, "Locate on map", () => this.locate(target.location), `${row.playerID}-${row.path}-${target.location.x}-${target.location.y}`);
                text(item, "vw-evidence", target.evidence);
                text(item, "vw-action", target.action);
            }
        };
        updateDisclosure();
    }

    openDiplomacy(playerID) {
        try {
            const local = Players.get(GameContext.localPlayerID);
            const rival = Players.get(playerID);
            if (!local?.Diplomacy || !rival?.isMajor || !local.Diplomacy.hasMet(playerID)) {
                this.Root.querySelector(".vw-status").textContent = "That met rival is no longer available. Refresh before opening Diplomacy.";
                return;
            }
            this.close();
            window.dispatchEvent(new RaiseDiplomacyEvent(playerID));
        } catch (error) {
            console.error("bigwests-victory-watch: diplomacy navigation failed", error);
            this.Root.querySelector(".vw-status").textContent = "Could not open Diplomacy. Use the native leader ribbon.";
        }
    }

    openVictories() {
        try {
            this.close();
            ContextManager.push("screen-victory-progress", { singleton: true, createMouseGuard: true });
        } catch (error) {
            console.error("bigwests-victory-watch: victories navigation failed", error);
        }
    }

    locate(location) {
        try {
            if (GameplayMap.getRevealedState(GameContext.localPlayerID, location.x, location.y) !== RevealedStates.VISIBLE) {
                this.Root.querySelector(".vw-status").textContent = "That target is no longer in sight. Scout again; refresh to update the list.";
                return;
            }
            Camera.lookAtPlot(GameplayMap.getIndexFromLocation(location));
            this.close();
        } catch (error) {
            console.error("bigwests-victory-watch: camera failed", error);
            this.Root.querySelector(".vw-status").textContent = "Could not locate that target. Refresh and try again.";
        }
    }
}

Controls.define("screen-bigwest-victory-watch", {
    createInstance: VictoryWatch,
    description: "Rival victory disruption advisor",
    styles: ["fs://game/bigwests-victory-watch/ui/victory-watch.css"],
    content: ["fs://game/bigwests-victory-watch/ui/victory-watch.html"],
    classNames: ["vw-screen", "trigger-nav-help"],
});

class VictoryWatchDock {
    constructor(panel) { this.panel = panel; }
    beforeAttach() {}
    afterAttach() {
        const control = this.panel.addButton({
            tooltip: "LOC_BIGWEST_VICTORY_WATCH_OPEN",
            modifierClass: "victory-watch",
            class: "bigwest-victory-watch",
            callback: () => ContextManager.push("screen-bigwest-victory-watch", { singleton: true, createMouseGuard: true }),
            audio: "resources",
            focusedAudio: "data-audio-focus-small",
        });
        const icon = control.querySelector(".ssb__button-icon");
        if (icon) icon.style.backgroundImage = UI.getIconCSS("VICTORY_CLASS_MILITARY");
    }
    beforeDetach() {}
    afterDetach() {}
}

Controls.decorate("panel-sub-system-dock", panel => new VictoryWatchDock(panel));
