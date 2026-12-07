# Dialog

shadcn's Dialog and AlertDialog, drawn as Figma's "Delete Task?": Nova's shape: `popover` fill, the `edge` outline, 14px corners, `shadow-2xl`, 16px padding and gap, 384px wide (480px for forms), over a black/50 backdrop. It sits 160px from the window's top, centred on the whole window, ignoring the sidebar.

- Title 16px medium `foreground-strong`; description 14px `muted-foreground`, 6px below; actions bottom right, 8px apart, in Nova's footer band (`muted` at 50% with a `border-strong` line above): a `ghost` "Cancel" (or "Close"), then the `default` or `destructive` action. Never `primary`.
- `alert` makes it an AlertDialog (no ×). Destructive confirmations use `ConfirmDialog`, which says what happens to linked items and whether it can be undone.

- **Motion.** Opening fades the dialog in as it rises 8px and grows from 96% (from its top edge), while the backdrop fades in, in `duration-slow` on `ease-surface`; closing plays it back. The ⌘K search, create dialogs and confirmations move the same way. Nothing moves under `prefers-reduced-motion`.

- **Focus on close.** Closing (Esc, ×, Cancel, the backdrop) returns focus to the trigger. A dialog with no trigger takes `finalFocus` on `Dialog` or `AlertDialog` (its content's own `finalFocus` wins): the element to return to, or `false` to leave focus where it is. Without it Base UI returns focus to what had focus when the dialog opened, or, when that is gone, to an element focused before some earlier popup opened, which can be anywhere on the page. `useModals` passes it: what opened the dialog (the button; the menu's or popover's button for an item in one; for a dialog opened from another that has since closed, where that one's focus went), or `false` when nothing had focus.

**Base UI:** `Dialog` (create task, create event) or `AlertDialog` (confirmations): `Root`, `Trigger`, `Portal`, `Backdrop`, `Popup`, `Title`, `Description`, `Close`. Styles key off `data-open`, `data-starting-style` / `data-ending-style` on `Backdrop` and `Popup`. A dialog drawn already open (the app's `useModals` mounts them open) gets no `data-starting-style` from Base UI, so the same opening is also given as CSS `@starting-style`: every dialog fades in, rising 8px and growing from 96%, however it was opened.
