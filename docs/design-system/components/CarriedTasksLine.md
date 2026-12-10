# CarriedTasksLine

Under an occurrence's Linked tasks in the event sheet, the tasks the occurrence before left open, in one line: "→ 2 still open from Jun 16", with **Move here** on the right and no separator (`docs/calendar/occurrence-links.md`, decision 3; terms as in `docs/calendar/glossary.md`). The day opens that occurrence; Move here (a small ghost `Button`) moves its open tasks to this one, and waits (`moving`) while they move.

A row 4px under the list, with 6px 8px padding, 6px corners and a `muted` fill. A 12px arrow and the text in 12px `muted-foreground`; the day is `foreground`, underlined in `border-strong` (in `currentColor` on hover), formatted as `useFormat().formatDate` ("Jun 16"). The app shows it only on an occurrence of a series still to come, not cancelled, whose occurrence before (the latest earlier one not cancelled) has at least one task not started or in progress (`EventCarriedTasks` in `src/renderer/sheets`).
