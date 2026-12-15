# EmptyState

An empty page or section, centred where the content would be: the drawing for nothing to show (an `EmptyIllustration`) or, for a read that failed, its icon (20px, `muted-foreground`) in a 40px tile on the control surface (`control-fill`, `control-edge`, `shadow-control`) with 12px corners, so a failure never looks like an empty list; then 16px below it the title (14px medium `foreground-strong`, `text-body`), one line in `muted-foreground` (13px) 4px under it, and 16px below that one action, a default button with its keys ("New task", "Clear filters", "Retry"). At most 340px wide, 48px by 16px padding. `placement="page"` (the default) puts it a little above the middle of where the rows would be (64px under the toolbar, plus its padding).

- **The title** says what isn't here ("No open tasks", "No tasks match these filters"); **the line** says how it gets here or what to try ("Tasks you create, and those synced from Linear, show up here."); **one action**.
- **Filters that match nothing** keep their chips in the header, so the reason is in view.
- **An empty group** of a grouped list is not drawn: a grouped `TaskList` leaves out a group with no rows (a board's empty column says so in one quiet line, `BoardColumn`).
- **Motion.** None: an empty state is there at once, as a page is.

Copy follows Figma's examples: "No tasks yet", "No notes yet", "No projects yet", "Trash is empty", "No tasks match these filters" (Clear Filters), "Nothing scheduled" (New Event).

## Illustration

`illustration` takes an `EmptyIllustration` in place of the icon's tile: one object in outline, 80 x 64, `muted-foreground` at 1.5px, drawn on a slanted plane with fainter sheets stacked under it. No colour, no people, no scenes. `size="sm"` draws it at 64 x 52 for a dialog (⌘K with nothing found), its lines still 1.5px.

A state where there is nothing to show (nothing yet, nothing matching, nothing at this URL) takes the illustration, and so does a read that failed ("Tasks couldn't be loaded", with Retry): `warning`, which the app's `LoadError` draws wherever a read fails.

| `name`        | Drawn                                     | For                                     |
| ------------- | ----------------------------------------- | --------------------------------------- |
| `checklist`   | a stack of sheets, the top one a list     | no tasks                                |
| `focus`       | a target on the sheets, its centre dashed | nothing in focus (Focus)                |
| `pages`       | stacked pages, a folded corner            | no notes                                |
| `box`         | an open box, a card over it               | no projects                             |
| `calendar`    | a calendar sheet with empty days          | nothing scheduled (no page uses it yet) |
| `bin`         | an empty bin                              | the trash is empty                      |
| `search`      | a magnifier over a dashed tile            | a search with no results                |
| `filter`      | a funnel over a sheet of dashed rows      | filters hide everything                 |
| `broken-page` | a page torn in two                        | nothing at this URL                     |
| `warning`     | a warning sign over sheets of dashed rows | a read that failed (`LoadError`)        |

A sheet is filled with `panel` to hide what is under it; on another ground (the dialog's surface in ⌘K, a popover) set `--empty-illustration-surface` to that ground's colour. It is decoration, hidden from assistive technology.

**Base UI:** No Base UI part: plain markup.
