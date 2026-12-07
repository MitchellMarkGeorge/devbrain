# CreateDialog

The parts of the create dialogs: New task (and subtask), New project, New event. A `Dialog` without the × or a header, 600px wide (`size="task"`) or 480px (`size="event"`), hanging 140px from the top of the window so it doesn't jump as it grows.

New project is written as a page, as its Overview is: `size="document"`, 800px wide and as tall as the window allows (720px at most), hanging 64px from the top. It starts with a `CreateDialogHeader`, its body fills the rest and scrolls, and its title is 30px, as the project page's. It is centred without a transform, so the description's editor menus inside it are placed on the window and not clipped by it.

- **Header** (`CreateDialogHeader`, `document` only): a quiet × on the right, which closes it; the footer has no Cancel. It can take quiet 14px text on the left, lined up with the body's 32px side; New project has none, as its name field says what it is.

- **Body** (`CreateDialogBody`): 20px from the top, 16px from the sides, its blocks 16px apart.
- **Title and description** (`CreateDialogFields`): the title is a borderless 24px semibold field ("Task title" in `subtle-foreground` while empty), the description a borderless 14px field under it ("Add description…", at least 40px, growing with its text), 6px apart.
- **Properties** (`CreateDialogProperties`): every property as a pill, 8px apart and wrapping: status, priority, due date (optional, filled in from the default due date setting), project, link ("Link to event or note"), then a quiet "…" on the right for the start date, "Schedule time" and "Add subtasks". A subtask's dialog leads with a "Subtask of" parent pill and drops project and link, which it takes from the parent.
- **Drafted tasks**: a `DraftTaskList` of subtasks (or a project's tasks).
- **New project's body** (the projects feature's `CreateProjectDialog.module.css`): the project's tile (its colour, opening the swatches), the 30px name, the pills (status, start date, due date) 12px under it, a `border` line 24px under them, then the description in the app's rich text editor ("Write a description, a project brief, or collect ideas…"), filling the room left and at least 160px, then the tasks in a `border` box with `radius-lg`, 24px under it.
- **Event fields** (`CreateDialogFieldList`, `CreateDialogField`): rows of a 16px `muted-foreground` icon and the value, 10px apart and at least 32px tall, 8px between rows: when (date, start → end, "All day" switch on the right), repeat, calendar (its colour bar), location and meeting link (inputs), description (a textarea, the icon on its first line).
- **Scheduled time** (New task): a `CreateDialogFieldList` under the properties with one row, a clock, then the day, the start → the end as pills, and a quiet × on the right that takes the time off. It is there when the calendar opened the dialog (New, Scheduled task), or once "…", Schedule time adds it. The due date stays a property pill, apart from it.
- **Footer** (`CreateDialogFooter`): a `muted` band over a `border-strong` line, 16px padding: "Create more" (a switch that keeps the dialog open after ⌘↵) on the left for tasks, then a `ghost` Cancel and the `default` Create button.

**Base UI:** `Dialog` through DevBrain's `DialogContent`; `Switch` for Create more.
