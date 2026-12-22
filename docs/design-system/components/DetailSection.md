# DetailSection

A titled block of a sheet or a detail page: Subtasks, Task note, Linked tasks, Event note, Mentioned in.

- **Heading**: 24px, the title in 13px medium `foreground`, then an optional 12px glyph (the subtasks' `ProgressRing`) and count in 12px `muted-foreground` ("3/4", "2"), 6px apart, and actions on the right (an xs "Add" button; "Link Task" and "New task").
- **Content** sits 4px under the heading in a sheet and 8px on a page (`spacing="page"`).
- **`tone="quiet"`**: the title in 12px `muted-foreground`, as a rail names its groups (Properties). A project's Overview uses it. The task page's sections keep the default tone (13px medium `foreground`): its rail is a card of its own, so the headings in the content needn't step back. Subtasks' heading carries its order button (a ghost `sm` icon button, the list's `Sort` glyph, named "Order subtasks: Created"), shown while there is more than one row to order; adding stays at the list's foot (`AddRow`).
- **`collapsible`**: a chevron before the title folds the content away (a sheet's Mentioned in, folded until opened); the chevron turns to point right while closed, in `duration-medium` on `ease-move`, as a group heading's does.

**Motion.** A collapsible section folds: the panel's height closes up as its content fades, and what's below follows, in `duration-medium` on `ease-move`, both ways (the chevron turns in the same time). It is a CSS transition on Base UI's `--collapsible-panel-height` and its starting and ending styles, so a section toggled again while it moves turns back from where it is. The panel clips only while it moves (`overflow-y` steps back to `visible` as the opening ends), so an open section never cuts off its rows' focus rings. Under reduced motion it opens and closes at once. The `Folded` story starts closed.

**Base UI:** `Collapsible` (`Root`, `Trigger`, `Panel`) when collapsible; otherwise a `section` named by its heading.

**Heading level.** The title is an `h3`, under a sheet's item title (an `h2`). `headingLevel={2}` makes it an `h2`, for a section directly under a page's title (a project's Overview; the task page's Subtasks, through its section's `headingLevel`), so the outline never jumps a level.
