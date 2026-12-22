# ProjectProgress

How far along a project is, in the rail beside its Overview (`ProjectRail`, under the "Progress" heading): a ring with the percent in it, then a row per status, 20px apart.

- **The ring:** `ProgressRing` at 64px with a 5px stroke, filled in `status-completed`: completed tasks are what fills it, and in the yellow of a small ring it would read as the In progress row beside it. The percent is in its middle, 13px medium tabular `foreground`: completed of total, rounded, cancelled tasks left out, as the project's row and card count it. A task in progress adds nothing to it; its row says that work has started.
- **The rows:** the rail's plain values (`PropertyList values="plain" names="hidden"`), a 28px line each: the 16px `StatusIcon`, then "3 completed", "2 in progress", "7 not started". No outline until pointed at. Each is a button (`onOpenStatus`) that opens the Tasks tab's list on that status.
- **At zero** a status has no row, except Completed, which says why the ring is empty. The block keeps the height of three rows, so nothing under it moves.
- **Overdue** is the column's last row, only when there are some: the flag in `date-overdue`, "2 overdue", opening them (`onOpenOverdue`). They are among the counts above, so its glyph is a flag, not a status's circle. The ring stays level with the three statuses it is made of.
- Props: `stats`, core's `ProjectStats` (`numOfCompleted`, `numOfInProgress`, `numOfNotStarted`, `numOfOverdue`, `totalTasks`), of a project with tasks: with none the rail says "No tasks" instead.
- In a narrow window there is no rail, and progress is the pill "3 of 12 · 25%" (`PropertyRow`).
- **Motion:** the ring sweeps up from empty as the page draws it, in 500ms (twice `duration-slow`) on `ease-surface`; the percent and the rows are there at once. As tasks are completed it moves to its new value in `duration-medium` on `ease-move`. Under reduced motion neither moves. Stories **Motion** and **Reduced motion**.
