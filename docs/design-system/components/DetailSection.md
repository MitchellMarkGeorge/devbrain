# DetailSection

A titled block of a sheet or a detail page: Subtasks, Task note, Linked tasks, Event note, Mentioned in.

- **Heading**: 24px, the title in 13px medium `foreground`, then an optional 12px glyph (the subtasks' `ProgressRing`) and count in 12px `muted-foreground` ("3/4", "2"), 6px apart, and actions on the right (an xs "Add" button; "Link Task" and "New task").
- **Content** sits 4px under the heading in a sheet and 8px on a page (`spacing="page"`).
- **`tone="quiet"`**: the title in 12px `muted-foreground`, as the task page's rail names its groups (Properties, Linked). The task page's sections use it: they add from their own foot (Subtasks' `AddRow`), so their headings carry no button.
- **`collapsible`**: a chevron before the title folds the content away (a sheet's Mentioned in, folded until opened); the chevron turns to point right while closed.

**Base UI:** `Collapsible` (`Root`, `Trigger`, `Panel`) when collapsible; otherwise a `section` named by its heading.

**Heading level.** The title is an `h3`, under a sheet's item title (an `h2`). `headingLevel={2}` makes it an `h2`, for a section directly under a page's title (a project's Overview; the task page's Subtasks, Task note and Mentioned in, through their sections' `headingLevel`), so the outline never jumps a level.
