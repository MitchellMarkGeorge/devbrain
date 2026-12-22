# GroupLoadError

A group of a grouped list whose read failed: one line under the group's heading, where its rows would start.

- **What it says:** "These tasks couldn't be loaded." (`noun`: tasks, notes, projects) in 13px `muted-foreground`, then a ghost `sm` **Retry** button, 8px apart, in a row `row-height` tall. The text starts 36px in, under the rows' status icons (past the checkbox strip), so it reads as the group's content.
- **Retry reads that group again,** and only it (`onRetry`). While it reads, the button says "Retrying…" and waits (`retrying`).
- **The group stays in the list.** Left out, a failure would read as a shorter list. The list gives it as the group's `footer`, with no rows; the heading shows no count, as none is known.
- It is an alert (`role="alert"`), so it is read out when it appears.
- When every group of a list fails, the page's own `LoadError` replaces the list instead (docs/renderer/routing.md, "Errors").

Used by the tasks', notes' and projects' group views. Stories: **Default**, **Retrying**, **In a grouped list**.
