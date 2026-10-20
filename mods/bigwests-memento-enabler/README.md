# BigWest's Memento Enabler

Civilization VII UI mod that unlocks every memento and every memento slot, and strips the UI-level blocking that hides or locks mementos in the Create Game and in-game memento screens.

## What it does

- Wraps `Online.Metaprogression.getMementosData()` so every memento reports `DisplayType.DISPLAY_UNLOCKED`.
- Wraps `Online.Metaprogression.getMementoSlotData()` so every memento slot reports `DisplayType.DISPLAY_UNLOCKED`.
- Clears each memento's and slot's `unlockTitle` / `unlockReason` text.
- Forces `Online.UserProfile.isRewardUnlocked()` to return `true`, removing the reward-based reset that swaps an equipped memento back to `NONE`.
- Forces `Online.Metaprogression.supportsMemento()` to return `true` so the memento UI is enabled even without SSO/online metaprogression.
- Leaves names, descriptions, icons, tags, favorites, and new/unseen state alone.

## Install

```
scripts/install-mod.sh bigwests-memento-enabler
```

Restart Civilization VII fully after copying, and especially after any `.modinfo` change. Then enable `BigWest's Memento Enabler` in Add-Ons.

## Test

1. Start or load a game, open Create Game (or an age transition) and go to the memento selection screen.
2. Confirm every memento appears, none show lock icons, and any memento can be equipped into any slot.
3. Open the in-game memento editor and confirm every memento is available and selectable, with no unlock-reason tooltips.
4. Check the UI console for `[BigWest's Memento Enabler] patched`.

If the patch does not run, call `BigWestsMementoEnabler.install()` in the UI console.
