# StatusIcon

A task's status (core's `TaskStatus`) as a 16px icon (12px inside badges): `NOT_STARTED` circle, `IN_PROGRESS` circle with a solid core (`CoreCircle`), `COMPLETED` filled check, `CANCELLED` slashed circle. The circles take the icon set's 1.5 stroke and the filled check its rounded tick, drawn in-house since the set has no filled style.

- Props: `status: TaskStatus`, `size`. Overdue is not a status and the icon does not show it: an overdue task keeps its status icon, and its date shows it, in `date-overdue` (`dueTone` in `types.ts`).
- Colours: `status-*` tokens. Each state has its own shape, so colour is never the only signal.
- It carries the status's name for screen readers.
- In a row, clicking it opens the status menu.

- `decorative` hides it from screen readers, where it sits beside its own name (a status pill, a menu item, a group's heading): there the name would be read twice ("In progress In progress").
