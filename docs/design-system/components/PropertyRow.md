# PropertyRow

The pill rows under a task or project title, and (`PropertyList`, below) the same properties as rows, for a sheet or a page's rail. They replace the side Properties card, so the page is one column and the header's star and "…" menu never open over a card.

- **First line: what the task is.** Its status, then only the properties that are set, each an `EntityPill` that opens its picker (status menu, date picker, project picker). Tasks: status, then priority, `DateRange` (with `startPrompt={false}`: the start date is offered by "+ Add"), project and the time scheduled (none while nothing is: "+ Add" offers Schedule time). Projects: status, `DateRange`, a progress pill (`ProgressRing` glyph, "25%, 3 of 12 done", left out while the project has no tasks). The line ends in a muted "+ Add" pill that opens a menu of only the properties still unset (`TASK_ADD_ITEMS`: Priority, Due date, Start date, Project, Schedule time, Parent task, Event, Pull request); picking one opens its picker in place, and once set the property is a pill. An unset property is never drawn as an empty pill.
- **Second line: what it connects to:** the `SyncedBadge` first ("Linear" and its key "ENG-124" a step quieter, 16px mark), then the event or note it links to, prefixed "Linked to", the parent task, prefixed "Subtask of" (`EntityPill entity={{ type: 'parent', … }}`: a corner arrow, then its status icon), and the pull request, which its glyph and "repo#123" name. Each pill says what it is where its icon doesn't; the line needs no label. (`linksLabel` can lead the line with a quiet word, for a page whose pills don't say it.) A task with no links has no second line. A synced task ends the line with a quiet note ("Synced 3 min ago", or "Edits stay in DevBrain" once detached). What mentions a task is not a pill: its page lists it in a "Mentioned in" section at the foot, as its sheet does.
- **A click opens.** What the task connects to (the project, the link, the parent, the pull request) opens on a click: the project's page, the note, the event on its day, the parent task, the pull request in the browser. On a task's page, its "…" menu changes or removes them (Change project…, Change linked event or note…, Remove link, Change parent task…, Make top-level task, Edit pull request…, Remove pull request), putting the picker on the pill. A sheet, which has no "…" menu, opens a menu from the pill instead (Open, Change…, Remove).
- **Synced tasks:** what Linear supplies and DevBrain can't change (status, priority, due date) is a `PropertyValue`, its glyph and words with no capsule, so only what can be clicked is a pill. Its status and priority icons keep their colours, as they say the state; a date's calendar is in `muted-foreground`, and a due date keeps its tone. What opens (its project, its parent, its pull request) is a pill that opens it, with no chevron. The time scheduled and the link are DevBrain's, editable as a local task's. Its "+ Add" offers only what is DevBrain's: Schedule time and Event or note. A detached task gets the whole "+ Add" back.
- Both lines wrap; pills keep the 24px `control-sm` height and size to their label.

The dates pill is `DateRange`; a task's note, under its subtasks, is `TaskNoteCard`. Each has its own guide.

## PropertyList and PropertyItem

The properties as rows, for a sheet and a page's rail (3.2 turns the rail into these pill rows under about 1,000px). A `dl` grid: each `PropertyItem` is an 88px name (`property-label-width`) in the secondary grey, then its value: a button 28px tall, set 10px out so its text lines up, whose hover (`hover`) is a pill's capsule, so a value reads as the pill it is in the pill rows and its glyph or colour inside. A chevron at its end says it opens something, shown on hover, on focus (with `shadow-focus`) and while its picker is open (`data-popup-open`). An unset value (`empty`) invites, in the secondary grey and with no chevron: "Add start date". Rows sit 2px apart. Make a value a picker's trigger through the trigger's `render` (`<PopoverTrigger render={<PropertyItem label="Due date" />}>`).

`PropertyField` is a row whose value is not a picker's button: a read-only value (a synced task's status and priority, its provider's), its glyph and text set where an item's text sits, with no hover or chevron; or a control of its own, such as a pill that opens a menu (the linked event, the time scheduled). Same name column, and at least the value's 28px (story `ListReadOnly`).

A due date's row takes its tone, as every due date does (README, "Due dates take their tone wherever they show"): `tone` on a `PropertyItem` or `PropertyField` (`dueTone`) draws the value and its glyph in `date-overdue` or `date-today`, pointed at or not (story `ListDueTones`).

**Motion:** the hover fill and the chevron fade in `duration-fast` (100ms); at once under reduced motion (story `ReducedMotion`).

## PropertyGroup and PropertyAddMenu (a page's rail)

A task's page wide enough for a rail (`detail-wide-min-width`, 1,000px) puts its properties beside the content instead of in pill rows: a plain column (`detail-rail-width`, 272px, 48px from the content, keeping to the top as the page scrolls), with no card around it, as its values are pills and need no frame.

- **`PropertyGroup`**: a named group, its label ("Properties", "Linked", "Linear") in 12px medium `muted-foreground`, 6px over its `PropertyList`. Groups are 24px apart.
- **Linked** names each row by what it holds: "Event" or "Note" for the link, "Pull request".
- **Linear** (a synced or detached task) is rows too, so more can join them: "Issue", its key as a `SourcePill` that opens it in Linear, and "Synced" with when ("3 min ago"), or "Detached" with "Edits stay in DevBrain".
- **Rows are `PropertyField`s holding the same pills as the pill rows**: the status, priority and date pills, the project, the link and the pull request, each opening on a click; a synced task's own values as `PropertyValue`s. Each property is either a row with a value or absent: the rail draws no "Add start date" rows. A row names its value, so its pill needs no prefix ("Linked to").
- **`PropertyAddMenu`** ("+ Add") ends the rail, offering what is unset, as it ends the pill rows' first line; `PropertyRow` draws the same component.
- A subtask's parent isn't in the rail: it is under the title ("Subtask of" its parent), and nothing is above the title.
- Narrower than the rail needs (a small window, or a sheet docked beside the page), the page draws the pill rows instead. Story `Screens/TaskDetail › Task detail – rail`.
