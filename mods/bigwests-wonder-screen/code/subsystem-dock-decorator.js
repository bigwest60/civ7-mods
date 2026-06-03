import ContextManager from '/core/ui/context-manager/context-manager.js';

class WondersScreen_PanelSubsystemDockDecorator
{
    constructor(val) {
        this._panel = val;
    }

    beforeAttach() {
    }

    afterAttach() {
        this._panel.addButton({ tooltip: "LOC_UI_VIEW_BIGWEST_WONDERS", modifierClass: 'wonders', callback: this.onOpenWonders.bind(this), class: "tut-wonders bigwest-wonders", audio: "wonders", focusedAudio: "data-audio-focus-small" });
    }

    beforeDetach() { }

    afterDetach() { }

    onOpenWonders() {
        if (typeof ContextManager?.push != 'function') {
            console.warn('bigwests-wonder-screen: ContextManager.push unavailable');
            return;
        }

        const screenName = 'screen-bigwest-wonders';
        const options = { singleton: true, createMouseGuard: true };
        const attempts = [
            () => ContextManager.push(screenName, options),
            () => ContextManager.push(screenName),
            () => ContextManager.push({ screen: screenName, options }),
            () => ContextManager.push({ screenName, ...options }),
        ];

        let lastError;
        for (const attempt of attempts) {
            try {
                attempt();
                return;
            }
            catch (error) {
                lastError = error;
            }
        }

        console.warn(`bigwests-wonder-screen: failed to open ${screenName}`, lastError);
    }
}

if (typeof Controls !== 'undefined' && typeof Controls.decorate == 'function') {
    Controls.decorate('panel-sub-system-dock', (val) => new WondersScreen_PanelSubsystemDockDecorator(val));
}
else {
    console.warn('bigwests-wonder-screen: Controls.decorate unavailable');
}
