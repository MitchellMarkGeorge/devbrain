# PropertyRow

The pill rows under a task or project title, and (`PropertyList`, below) the same properties as rows, for a sheet or a page's rail. They replace the side Properties card, so the page is one column and the header's star and "…" menu never open over a card.

- **First line: properties.** Each property is an `EntityPill` that opens its picker (status menu, date picker, project `Command`). Tasks: status, priority, `DateRange`, project. Projects: status, `DateRange`, a progress pill (`ProgressRing` glyph, "25%, 3 of 12 done", left out while the project has no tasks). The line ends in a muted "+ Add" pill that opens a menu of only the properties still unset (Priority, Project, Parent task, Event, Pull request); once set, a property moves into the rows.
- **Second line: links.** Links to other items, with no prefix: the `SyncedBadge` first ("Linear" and its key "ENG-124" a step quieter, 16px mark), then the event (its calendar's bar), the parent task (`EntityPill entity={{ type: 'parent', … }}`: a corner arrow, then its status icon), the pull request, and last what mentions the task (`MentionsPill`, "@ 7 mentions", opening the list in a popover; left out while nothing does). A task with no links has no second line. A synced task ends the line with a quiet note ("Synced 3 min ago", or "Edits stay in DevBrain" once detached).
- **Synced tasks** (`addable={false}`) show the provider's values as the same pills, with no "+ Add": Linear supplies those fields. A detached task gets "+ Add" back.
- Both lines wrap; pills keep the 24px `control-sm` height and size to their label.

The dates pill is `DateRange`; a task's note, under its subtasks, is `TaskNoteCard`. Each has its own guide.

## PropertyList and PropertyItem

The properties as rows, for a sheet and a page's rail (3.2 turns the rail into these pill rows under about 1,000px). A `dl` grid: each `PropertyItem` is an 88px name (`property-label-width`) in the secondary grey, then its value: a button 28px tall, set 10px out so its text lines up, whose hover (`hover`) is a pill's capsule, so a value reads as the pill it is in the pill rows and its glyph or colour inside. A chevron at its end says it opens something, shown on hover, on focus (with `shadow-focus`) and while its picker is open (`data-popup-open`). An unset value (`empty`) invites, in the secondary grey and with no chevron: "Add start date". Rows sit 2px apart. Make a value a picker's trigger through the trigger's `render` (`<PopoverTrigger render={<PropertyItem label="Due date" />}>`).

`PropertyField` is a row whose value is not a picker's button: a read-only value (a synced task's status and priority, its provider's), its glyph and text set where an item's text sits, with no hover or chevron; or a control of its own, such as a pill that opens a menu (the linked event, the time scheduled). Same name column, and at least the value's 28px (story `ListReadOnly`).

A due date's row takes its tone, as every due date does (README, "Due dates take their tone wherever they show"): `tone` on a `PropertyItem` or `PropertyField` (`dueTone`) draws the value and its glyph in `date-overdue` or `date-today`, pointed at or not (story `ListDueTones`).

**Motion:** the hover fill and the chevron fade in `duration-fast` (100ms); at once under reduced motion (story `ReducedMotion`).
