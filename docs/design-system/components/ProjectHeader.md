# ProjectHeader

The top of a project's overview, laid out as a document's top (the task and note pages'): an optional tile, then the name, 12px above a wrapping row of property pills 6px apart, then 24px below, the description. The description takes the rest of a header stretched taller than its content: the project page's Overview stretches it to the foot of the page in a wide window, and the editor in it (`fill`) reaches there too, so a click below a short description starts typing.

- **Name**: an `EditorTitle` at `size="lg"` (30px semibold `foreground-strong`, tightened 1%): larger than a task's or note's 24px title, as a project heads the work under it. The page passes its own editable `EditorTitle` through `title`, saving the name as the task and note pages save theirs; without one the header draws the plain title.
- **Pills**: for a project synced from Linear (`external`), first a `SourcePill` naming the provider ("Linear"), opening the source's `EntityHoverCard` as in its row in the Projects list; then status (`EntityPill` with `ProjectStatusIcon`, or the page's `statusPill`), dates (`DateRange`, start → due), then `links`, pills to other items (the page's `MentionsPill`, "Mentioned in 3"), then `meta`, quiet 12px `muted-foreground` text 6px further on: how long is left ("6 days left", "Done Nov 12"; the page colours an overdue one `date-overdue`).
- **Description**: 13px `foreground` paragraphs 12px apart, or the page's `RichTextEditor`.
- **Tile** (`icon`): 16px above the name. The project page draws a 40px tile with the folder in the project's colour on a 14% tint of it, which opens Change colour.
- Props: `project`, core's `Project` as it is (`ProjectHeaderData`: `title`, `status`, `startDate`, `dueDate`, `external`); `icon`; `title`; `statusPill`; `duePicker` and `startPicker` (each a `DatePicker`, with its Clear, passed to the `DateRange` so each pill opens its picker); `links`; `meta`; `description`.
- Dates are formatted with `useFormat()`'s `formatDate` ("Jun 1 → Jul 1"); with no start, the due date and "+ Start date"; no dates pill without a due date, unless there is a `duePicker`, when it reads "Due date". While the project is open the due glyph is coloured `date-today` when it is due today and `date-overdue` once the date has passed.
- Progress is not in the header: the overview's Progress section shows it.

- **Loading** (`ProjectHeaderSkeleton`): the header's own layout with `Skeleton`s where its parts go, so nothing moves when the project arrives: the 40px tile, a 26px bar on the name's 36px line, two 24px pills and a bar for how long is left, then two paragraphs of 12px bars on the description's 20px lines. The project page's pending page draws it beside skeletons of the rail's cards.

- Stories: `Default`, `Loading`, `NewProject`, `Overdue`, `Editable`, `Synced`, `Mentioned`.

**Base UI:** No Base UI part: plain markup (the pickers' `Popover` comes from `DateRange`).
