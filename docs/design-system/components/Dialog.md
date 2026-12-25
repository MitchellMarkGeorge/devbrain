# Dialog

shadcn's Dialog and AlertDialog. Too large for glass to stay calm, a dialog is opaque: `dialog` fill, 16px corners (`radius-2xl`), 20px padding (`space-5`) and 16px between its parts, `shadow-dialog`'s ring and deep shadow, 384px wide (480px for forms), over the `backdrop` (black 55% / 25%). It hangs 160px from the window's top (`--dialog-top`; create dialogs 140px), centred on the whole window, ignoring the sidebar.

- Title 15px semibold `foreground-strong` (`text-md`); what it means 13px `muted-foreground`, 4px below; the body; then the actions at the end of the last row, 8px apart: a `default` "Cancel" (or "Close"), then the action: the `primary` one per view ("Create task", on ⌘↵), or for something that can't be undone the destructive button, tinted at rest (see `ConfirmDialog`). No footer band: space separates them.
- The × (`showClose`) sits 12px in from the top right corner: a ghost icon button at the default size (28px, 14px icon), as a sheet's close.
- `alert` makes it an AlertDialog (no ×). Destructive confirmations use `ConfirmDialog`, which says what happens to linked items and whether it can be undone.

- **Focus on close.** Closing (Esc, ×, Cancel, the backdrop) returns focus to the trigger. A dialog with no trigger takes `finalFocus` on `Dialog` or `AlertDialog` (its content's own `finalFocus` wins): the element to return to, or `false` to leave focus where it is. Without it Base UI returns focus to what had focus when the dialog opened, or, when that is gone, to an element focused before some earlier popup opened, which can be anywhere on the page. `useModals` passes it: what had focus when the dialog opened, while it is still on the page, or else `false` (opened from a menu item, from a dialog that has since closed, or with nothing focused).

**Checklist** for a new dialog (the review's R3):

1. Is it needed? Confirm what can't be undone, or a choice that changes what happens (which events, keep or remove). What the user is already doing (opening a workspace that is already added) just happens.
2. The title is a question naming the thing, its name in double quotes: Delete "Standup"?
3. The body says what happens to it and to what links to it, only as it applies (`ConfirmDialog`).
4. "This can't be undone." through `irreversible`, only when it's true.
5. A `default` Cancel, then one action: `primary` when nothing is lost (↵ presses it), the tinted `destructive` when something is (↵ doesn't), named in the words of what opened it.
6. Sentence case, in the app's voice.
7. A confirmation is a `ConfirmDialog` (choices and items as its children), opened with `useModals().open`; no hand-made footers.
8. A setting that silences a confirmation says exactly which ones it covers.

**Base UI:** `Dialog` (create task, create event) or `AlertDialog` (confirmations): `Root`, `Trigger`, `Portal`, `Backdrop`, `Popup`, `Title`, `Description`, `Close`. Styles key off `data-open`, `data-starting-style` / `data-ending-style` on `Backdrop` and `Popup`. A dialog drawn already open (the app's `useModals` mounts them open) gets no `data-starting-style` from Base UI, so the same opening is also given as CSS `@starting-style`: every dialog fades in, rising 8px and growing from 97%, however it was opened.

**Motion:** the backdrop fades as the dialog rises 8px (`dialog-shift`) from 97% (`dialog-scale`, from its top edge) and fades in, in `duration-medium` (200ms) on `ease-surface`; closing plays it back in `duration-normal` (150ms). A dialog mounted open (`useModals`) opens the same way through `@starting-style`. The ⌘K search, create dialogs and confirmations move the same way. Under reduced motion it only appears and goes (story `ReducedMotion`).
