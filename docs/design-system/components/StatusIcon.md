# StatusIcon

A task's status (core's `TaskStatus`) as a 16px icon (12px inside badges): `NOT_STARTED` circle, `IN_PROGRESS` circle with a solid core (`CoreCircle`), `COMPLETED` filled check, `CANCELLED` slashed circle. The circles take the icon set's 1.5 stroke and the filled check its rounded tick, drawn in-house since the set has no filled style.

- Props: `status: TaskStatus`, `size`. Overdue is not a status and the icon does not show it: an overdue task keeps its status icon, and its date shows it, in `date-overdue` (`dueTone` in `types.ts`).
- Colours: `status-*` tokens. Each state has its own shape, so colour is never the only signal.
- It carries the status's name for screen readers.
- In a row, clicking it opens the status menu.

- `decorative` hides it from screen readers, where it sits beside its own name (a status pill, a menu item, a group's heading): there the name would be read twice ("In progress In progress").

**Motion: completing, in place.** An icon that is showing another status when its `status` turns to completed fills: the check grows from `complete-scale` (60%) to full in `duration-normal` on `ease-out`, with no overshoot. So every place that draws a task's status gets it: rows, cards, sheets, the calendar. The title beside it greys in `duration-medium` (the row's, card's or block's own rule). It is a transition from the check's starting style, on the check marked `data-completing`; a check drawn completed from the start (a done task's row scrolling into view) doesn't move, and reopening swaps the glyph back at once. Under reduced motion the scale is 1 and the check is simply there (story **Completing**).

An icon kept mounted to show a different task (a sheet showing another item) is given that task's id as its `key` (as `TaskProperties` is), or a done task shown after an open one would play it.
