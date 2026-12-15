# ConfirmDialog

The confirmation before a destructive action, as Figma's `ConfirmDialog`: an `AlertDialog` (no ×; it closes through its buttons or Esc), 384px, drawn as `Dialog` (opaque `dialog`, 16px corners, `shadow-dialog`, over the backdrop). Only what can't be undone is confirmed ("Delete 3 tasks forever?" from Trash); a reversible action, as moving to Trash, happens at once and offers Undo in a toast.

- Body (20px padding): the title, a question naming the thing (15px semibold `foreground-strong`: "Delete task permanently?"), then the consequence in 13px `muted-foreground`, saying what happens to what links to it ("Its task note is kept."), and "This can’t be undone." when it can’t (`irreversible`). Header lines are 4px apart.
- Optional extras 16px below: `ConfirmDialogChoices` (a 13px medium label over radio cards: rectangles with the field's fill and edge, 12px padding, 8px corners, each a `Radio`, a 13px medium name and a 12px consequence; the chosen card's edge turns to the accent), `ConfirmDialogItems`, what else the action reaches (moving a task to the trash takes its subtasks and notes): a 13px medium label naming them counted ("Also moves 3 subtasks and 1 note") over a list in the same field-filled box, 4px vertical padding, each row 28px with 12px sides: a 16px `muted-foreground` icon, 8px, then a one-line 13px `foreground` title cut with an ellipsis; past `max` (6) rows a 12px `muted-foreground` "and 4 more"; or `confirmText`, a "Type “SurveyMonkey” to confirm" field that keeps the action disabled until the name matches.
- The last row (Dialog's, no band): a `default` Cancel, then the action named verb + noun ("Delete task", "Disconnect"): the `destructive` button tinted at rest (`danger-tint` and the red edge at 30%), never solid red. Enter doesn't confirm, and the action shows no ↵: a destructive confirmation never fires from a key pressed by habit; Tab to it, or click.
- A dialog laid out as this one but holding its own choices (the calendar's `ScopeDialog`, which also asks for non-destructive changes with a `primary` action) takes its body layout and the tinted action from `confirmDialogStyles`.

Controlled like `Dialog` (`open`, `onOpenChange`, `onOpenChangeComplete` once its animation ends, and `finalFocus`, where focus goes when it closes), so the app shows it with `useModals().open((props) => <ConfirmDialog {...props} …/>)`; the app's `useConfirm()` does that.

Variants in Figma: delete-task, delete-project, delete-note (irreversible), disconnect (choices: keep as local copies / remove them), delete-workspace (type the name). In code only, not yet in Figma: move-to-trash (the items it takes along).

**Base UI:** `AlertDialog` parts via `Dialog`'s `AlertDialog*` exports; `RadioGroup` + `Radio` for the choices (`data-checked`). `ConfirmDialogItems` is plain markup.

**Motion:** `Dialog`'s: it rises 8px from 97% as the backdrop fades, in 200ms, and leaves in 150ms; under reduced motion it only appears and goes (story `ReducedMotion`).
