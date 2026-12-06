# EmptyState

Figma's `EmptyState`: an empty page or section. The page's entity icon (20px, `muted-foreground`) in a 40px `secondary` tile with 10px corners, the title (14px medium `foreground-strong`), a one-line description (14px `muted-foreground`), and an optional `sm` default button ("New Task", "Clear Filters"), centred, 16px apart, 24px padding, at most 440px wide. `placement="page"` (the default) centres it 160px under the toolbar.

Copy follows Figma's examples: "No tasks yet", "No notes yet", "No projects yet", "Trash is empty", "No tasks match these filters" (Clear Filters), "Nothing scheduled" (New Event).

## Illustration

`illustration` takes an `EmptyIllustration` in place of the icon's tile: one object in outline, 80 x 64, `muted-foreground` (at 65% in the dark theme, where it reads brighter) at 1.5px, drawn on a slanted plane with fainter sheets stacked under it. No colour, no people, no scenes.

A state where there is nothing to show (nothing yet, nothing matching, nothing at this URL) takes the illustration. A read that failed ("Tasks couldn't be loaded", with Retry) keeps the icon tile, with `CircleX`. Figma's frames still show the icon tile for both.

| `name`        | Drawn                                 | For                                     |
| ------------- | ------------------------------------- | --------------------------------------- |
| `checklist`   | a stack of sheets, the top one a list | no tasks                                |
| `pages`       | stacked pages, a folded corner        | no notes                                |
| `box`         | an open box, a card over it           | no projects                             |
| `calendar`    | a calendar sheet with empty days      | nothing scheduled (no page uses it yet) |
| `bin`         | an empty bin                          | the trash is empty                      |
| `search`      | a magnifier over a dashed tile        | a search with no results                |
| `filter`      | a funnel over a sheet of dashed rows  | filters hide everything                 |
| `broken-page` | a page torn in two                    | nothing at this URL                     |

A sheet is filled with `background` to hide what is under it; on another ground (a popover) set `--empty-illustration-surface` to that ground's colour. It is decoration, hidden from assistive technology.

**Base UI:** No Base UI part: plain markup.
