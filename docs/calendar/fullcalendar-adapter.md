# FullCalendar adapter

How the calendar view turns the events `EventService.listForCalendar` returns into FullCalendar event input. The event model (feature 16b, see [the tech design](../integrations/tech-design.md)) stores events in the shape this needs. The adapter is `src/renderer/shared/lib/calendar`: `toEventInput(event, calendar)` in `event-input.ts`, and the rule string in `recurrence.ts`, tested in `src/renderer/tests/shared/calendar`. Reading a rule and expanding it (`seriesRule`, `occurrenceStarts`, `occurrencesBetween`) is `src/common/recurrence.ts`, which core's occurrence edits use too, so core accepts exactly the occurrences the calendar draws. `CalendarView` ([its guide](../design-system/components/CalendarView.md)) draws the result.

FullCalendar is 7.1.3, pinned: `@fullcalendar/react` (which has the `timegrid`, `daygrid` and `interaction` plugins under subpaths, and is built on `@full-ui/headless-calendar` and `temporal-polyfill` 1.0.6) and `@fullcalendar/rrule`. 7.1.3 rather than the newest 7.1.4, which, with the polyfill version it requires, was two days old when this was written; move up once they have settled. The v6 packages (`@fullcalendar/core` as a calendar, `timegrid`, `daygrid`, `interaction`, `luxon3`) are not used: v7 has no separate view or Luxon plugins, and `@fullcalendar/core` is now types only.

## What it receives

`listForCalendar(start, end)` returns every event of the visible calendars that may occur in the range, removed ones left out. Three kinds of item come back:

- **One-off events**: `recurrenceRule` is null. Timed ones have `startAt`/`endAt`; all-day ones also have `startDate`/`endDate` (`YYYY-MM-DD`, end exclusive).
- **Series**: `recurrenceRule` holds the provider's RFC 5545 lines (`RRULE`, and possibly `EXDATE`, `RDATE`, `EXRULE`), never `DTSTART`. `startAt`/`endAt` are the series' start, its first occurrence unless the rule skips that day (rrule.js then starts at the first day the rule makes, though RFC 5545 counts the start as an occurrence), `timeZone` is the zone the series expands in, and `exdates` lists the slots it skips.
- **Overrides**: a moved or edited occurrence of a series, as an event of its own. `seriesId` names the series and `originalStartAt` the slot it replaces.

An original start (an override's `originalStartAt`, an `exdates` or `overrideStarts` entry) is an `OriginalStart`: an instant for a timed series, and for an all-day series its day, `YYYY-MM-DD`, not the time it is shown at (docs/calendar/occurrence-links.md, "All-day occurrences").

`exdates` merges two sources: the series' cancelled occurrences (`event_exceptions`) and the `originalStartAt` of its overrides. So a moved occurrence appears twice, on purpose: as its own item where it is now, and in the series' `exdates` for the slot it left. The two are fetched independently, so an occurrence moved outside the range, or removed but kept for a linked note, still keeps the series off its original slot.

## Mapping

### One-off timed event (including overrides)

```ts
{
  id: e.id,
  groupId: e.seriesId ?? undefined, // an override joins its series' group
  title: e.title,
  start: e.startAt,
  end: e.endAt,
  allDay: false,
}
```

### One-off all-day event

```ts
{
  id: e.id,
  groupId: e.seriesId ?? undefined, // an all-day override too
  title: e.title,
  start: e.startDate, // "2026-07-01"
  end: e.endDate, // "2026-07-02", exclusive as FullCalendar expects
  allDay: true,
}
```

The dates pass through unchanged, with no time zone conversion, which is why the model stores them as text.

### Series

```ts
{
  id: e.id,
  groupId: e.id, // the same group as its overrides
  title: e.title,
  rrule: [
    dtstartLine(e),
    ...ruleLines(e.recurrenceRule), // rewritten, see below
    ...e.exdates.map((at) => exdateLine(e, at)),
  ].join('\n'),
  duration: e.allDay
    ? { days: daysBetween(e.startDate, e.endDate) }
    : { milliseconds: e.endAt.getTime() - e.startAt.getTime() },
  allDay: e.allDay,
}
```

**`rrule` is a string, and the exclusions are `EXDATE` lines inside it.** FullCalendar's `exdate` and `exrule` properties only work when `rrule` is an object; with a string, the exclusions go in the string ([RRule plugin](https://fullcalendar.io/docs/rrule-plugin), "Exclusion Properties"). The object form takes the options of a single `new RRule`, so it cannot carry the several lines a provider may send. The string takes the lines of `recurrenceRule`, rewritten as below, and `exdates` are appended to it. A slot excluded twice, by the provider's `EXDATE` and by `exdates`, is harmless.

**`DTSTART` and every `RDATE` and `EXDATE` are local times in one form**, since rrule.js matches dates against the occurrences it generates:

| Series  | `DTSTART`                                      | `RDATE` / `EXDATE`                            |
| ------- | ---------------------------------------------- | --------------------------------------------- |
| Timed   | `DTSTART;TZID=America/Toronto:20261005T090000` | `EXDATE;TZID=America/Toronto:20261009T090000` |
| All-day | `DTSTART:20261005`                             | `EXDATE:20261009`                             |

A timed line is the instant's local time in the series' zone (`timeZone`, or the system zone when it is null, as core does), so the series stays at 9:00 local across a DST change. An all-day line is the date: `startDate` for `DTSTART`, the day an `exdates` entry is. The all-day `DTSTART` has no `VALUE=DATE`, because rrule.js drops a `DTSTART;VALUE=DATE:…` line without an error and the series then starts now (see the findings below).

**The provider's lines are rewritten, not passed through.** rrule.js reads every `RDATE` and `EXDATE` value in `DTSTART`'s `TZID` whatever its own, and compares `UNTIL` with the local times it generates; and FullCalendar takes any `…Z` value after `EXDATE:` or `UNTIL=` as a sign that the rule is in UTC, which draws a `TZID` series hours off. The first two are rrule's, and core expands with rrule too, so the reading is shared: `seriesRule` (`src/common/recurrence.ts`) reads the stored rule, and the adapter's `rruleString` writes that reading for FullCalendar. Together they:

- keeps `RRULE`, `EXRULE`, `RDATE` and `EXDATE` lines and drops anything else (a provider's own `DTSTART`);
- writes each `RDATE` and `EXDATE` value as the local time it names in the series' zone (a `…Z` value is that instant, a `TZID` or floating one that local time in its zone or the series'), one line per value, in the form above; a value that is not a date is dropped;
- rewrites a UTC `UNTIL` (which RFC 5545 requires with a `TZID` start, and Google sends) as the local time it is in the series' zone, `UNTIL=20261102T085959`; for an all-day series it only drops the `Z`.

**A rule rrule.js cannot read** (a provider's rule is stored as sent) would make FullCalendar throw for the whole source, so such a series is drawn as a one-off at its first occurrence.

### On every event

- **No `undefined` values.** FullCalendar refines every key the input has, so `groupId: undefined` becomes the group `"undefined"`, shared by every one-off event, and `color: undefined` the colour `"undefined"`. A property without a value is left out.
- **Colour**: `color` is `e.color` when that is a valid colour, else `calendar.color` when that is; with neither it is left out and the theme's colour shows. Every event carries its own, since they all reach FullCalendar as one array.
- **`editable: false` on every event** for now: a synced one is its provider's, and moving a local one on the grid (with the "This event / This and following / All events" question for a series) is not built yet; it is changed in its sheet.
- **Display hints in `extendedProps`**, which `CalendarView` reads and turns into its own classes: `kind` (`'focus'`, `'out-of-office'` or `'event'`), `tentative` (`status` tentative or `response` tentative), `declined` (`response` declined: dimmed) and `meeting` (a `meetingUrl`). Out of office is drawn as a neutral chip all-day and as focus time when timed, not as a background event.
- **`extendedProps`** also carry what a click needs: `calendarId`, `external` (provider and URL), `seriesId`, `originalStartAt`, `response` and `recurring` (a series, whose clicked start is the occurrence's).

### Time zone and untrusted values

- **`timeZone: 'local'`**, FullCalendar's default. Core has no time zone setting: dates and day ranges are days in the system zone, which is the renderer's local zone too (see `core/shared/dates.ts`). All-day dates pass through as text; timed events are instants. Only `DTSTART`/`EXDATE` lines name a zone, the series' own `timeZone`.
- **Colours** are parsed with `hexColorSchema`, and **`external.url` and `meetingUrl`** are opened through `Workspace.openUrl`, never set as an `href` FullCalendar follows (`url` on event input would navigate the window). Titles are text; descriptions are Markdown under the rules in [untrusted content](../security/untrusted-content.md).

## Fetching

The page loads what it draws, and FullCalendar fetches nothing: `useCalendarItems` (`src/renderer/features/calendar/hooks`) reads `listForCalendar(start, end, { calendarIds: [calendar.id] })` for each visible calendar in one `useQueries`, maps the rows with `toEventInput`, and `CalendarView` hands FullCalendar the lot as its `events` array. Series are fetched loosely (any that started before the range ends); rrule.js decides which occurrences fall in view, and a series that has ended yields none.

- **The range** is `visibleRange(view, date, options)` (`features/calendar/lib/range.ts`): the days FullCalendar shows for the URL's view and date, to the instant. A test compares the two, also in zones where a day has no midnight (the clocks go forward at 00:00, so the day starts at 01:00).
- **Freshness** is the query invalidator's, as on any page: the grid's queries have an observer, so a change core reports to a route they read refetches them. (FullCalendar's event source functions were used before: nothing observed their reads, which React Query then dropped after five minutes, and a change after that reached nothing.)
- **A change is drawn as each calendar answers.** Every query refetches and each answers on its own, so the grid may change once per calendar. That is cheap, as FullCalendar keeps an event's element by its `id` (see below), and it keeps the hook plain derived data, with no state of its own to hold an array back.
- **A range not read before** is stood in for by the one shown before it (`placeholderData`), whose series FullCalendar repeats into the new range, until its own rows arrive. The ranges either side are read as well (`usePrefetchRanges`: observed queries nothing is drawn from, so a change refetches them too and they are never dropped while the page is open), and the loader starts the first.
- **The same objects for the same rows.** FullCalendar compares `events` item by item, so the inputs are made again only when a query's rows or the calendars change (`useMemo`, over the rows `useQueries`' `combine` keeps the same array for while they are equal). Given a changed array it resets its one source in place (`RESET_RAW_EVENTS`), keeping an event's element by its `id`; a series' occurrences are expanded, and drawn, again. This holds only while `events` is the one source: never pass `eventSources` beside it.
- **Loading**: a strip of skeleton once any of the reads has lasted 150ms.

## Tasks

A task with a due date is drawn on that day, beside the events, when the workspace's `calendar.showTasks` is on (the Filter menu's **Tasks**). It is one of the workspace's own settings, in its manifest (`workspace.setSetting`), not the settings file: each workspace has its own, and it is on until unticked. Tasks are not events: nothing is stored for them, and they have no calendar.

- **One more query**, beside the calendars' (`tasksDueBetweenQuery`): `tasks.list` with `dueAfter`/`dueBefore` around the range, by due date, every page in the one query (as the tasks page's `groupTasksQuery` pages). Its inputs follow the events' in the array. Completed and cancelled tasks are included; archived ones never are.
- **`toTaskInput`**: `id` the task's (`tsk_…`, which is how a click tells a task from an event and opens the task sheet), `allDay: true`, `start` the due date as it is stored (a day, YYYY-MM-DD, which FullCalendar reads as that local day), `durationEditable: false` (a day, never resized), and `extendedProps` `{ kind: 'task', status, dropOn }`: `dropOn` is `'both'`, or `'times'` for a synced task, whose due date is its provider's (see "Moved on the grid" below). No colour: `CalendarView` draws the status icon in place of the bar.
- **Freshness**: the query's key starts with `tasks.list`'s, so the query invalidator refetches it on any change the task list shows.
- **Start date** is not drawn: a task is on its due day only.

## Scheduled time

Time scheduled for a task (a time block: `time_blocks`, `TimeBlockService`, the `timeBlocks` routes) is drawn on the week's and day's time grid. A block knows nothing of the task's due date, and scheduling never changes it. But a task is drawn once where its time is: one with a block in the range shown is left off its due day there (`useCalendarItems`), so the all-day row holds the tasks with no time yet. A range with none of its blocks (another week, or the month, which draws no blocks) shows it on its due day as before. Like due tasks, blocks are not events: they have no calendar, colour or recurrence, and the same `calendar.showTasks` shows or hides them.

- **One more query** (`timeBlocksBetweenQuery`): `timeBlocks.listBetween` over the range, every block overlapping it, each with its task's title and status. The month view does not read it (`showsScheduledTime`): it has no time grid, and a cell's lines are for events and what is due.
- **`toTimeBlockInput`**: `id` the block's own (`tbk_…`; a task may have several), `title` the task's, `start`/`end` instants, and `extendedProps` `{ kind: 'task', status, taskId, selectionId }`. A click opens the task's sheet by `taskId`; `selectionId` is the task's id too, so every block of the task in the sheet is drawn selected. No colour: `CalendarView` draws the status icon in place of the bar, and strikes through a completed or cancelled task's.
- **Freshness**: the `timeBlocks` routes read `timeBlock` and `task` (`ENTITIES_READ_BY_ROUTE`), so a block write, a rename, a status change, or a task trashed, restored or deleted refetches them. A task in the trash has no blocks in a read.
- **Opened in the sheet, like an event** (`?sheet=tbk_…`, `ScheduledTimeSheet` in `sheets/TaskSheet.tsx`): a click on a block opens the task's sheet at that time, `timeBlock` being one of the calendar's sheet kinds. Its day and time are rows over the task's own, Scheduled and Time, with a divider under them (the event sheet's `DayPill` and `TimePill`; `timeBlocks.update` on each change), and Unschedule is the sheet's footer (`SheetFooter`), where the event sheet has Delete event. The block clicked is ringed (`selectedEventId` is its id). A task row's scheduled pill and a task's Scheduled pill open the same sheet through `entityLink` (a `tbk_…` id with its `startAt`: the calendar's week of it).
- **Added from the task, in a dialog** (`ScheduleTimeDialog`, opened with `useScheduleTime`): a task's Scheduled pill while it has no time, and its "…" menu's Schedule time…, open the week's grid in a dialog over the page they are on; nothing navigates. It draws the events and every task's scheduled time (`useCalendarItems`, without the tasks due), with ‹ Today › to move by a week. `selectedEventId` is the task's id, so its blocks are ringed, and `onEventRemove` gives each of them a × that deletes it (`timeBlocks.delete`). `onSelect` creates a block for the task (a click an hour, a drag its range; an all-day selection nothing). Every change is made as it happens; Done, × and Esc only close it.
- **A new task with time scheduled** (`CreateTaskDialog`, `defaults.scheduled`): the toolbar's New is a menu, Event and Scheduled task. Scheduled task opens New task's own dialog with an hour scheduled on the day shown (`draftForDay`, `SCHEDULED_MINUTES`), as a row under the properties; the same row is added anywhere the dialog opens by "…", Schedule time. Create Task calls `tasks.create`, then `timeBlocks.create`; with Create more on, the next task's time follows the last. A slot selected on the grid opens New event, as it always has. A task that exists is scheduled by dragging it from the panel, or from the task (`ScheduleTimeDialog`).
- **The tasks waiting for time** (`dueToScheduleQuery`, `inProgressToScheduleQuery`, `lib/planning.ts`): two `tasks.list` reads with the `notScheduledFrom` filter (no block ending after the start of today): the open tasks due before a week from today (or the end of the range shown, when later), overdue ones among them, then the tasks in progress not already listed. `tasks` routes read `timeBlock` for it.
- **The panel plans** (`CalendarSidePanel`'s `planning`): while the grid draws blocks, the panel lists To schedule (five, then "N more") and Scheduled (the tasks with blocks in the range shown, from the grid's own `timeBlocksBetweenQuery`, each with its next block) in place of the agenda, whose events the grid shows. The month, and a workspace with tasks hidden, keep the agenda.
- **Dragged from the panel** (`useCalendarDragSource`, `CalendarView`'s `onDrop`): a To schedule row carries `data-calendar-drag` (the task's id), and FullCalendar's `Draggable` over the list makes it draggable (`create: false`: the preview is not kept; an hour, `CALENDAR_DRAG_MINUTES`). Over the grid FullCalendar draws the preview as a task's block through the same `eventContent`. `drop` gives the date; the page creates the block, ignoring an all-day drop. FullCalendar ends the drag from a timer with an event that may not name the row, so `CalendarView` remembers the row the drag started on.
- **Moved on the grid** (`CalendarView`'s `onEventChange`, `gridWriteOf` in `features/calendar/lib/grid-change.ts`): on the calendar page a block moves and resizes on the hours (`timeBlocks.update`). A task due on a day is dragged to another day (`tasks.update` with `dueDate`, that day's local midnight), or onto the hours, which schedules an hour there (`timeBlocks.create`) and leaves its due date as it was, as scheduling always does: the chip goes back to its day and is hidden once the new block is drawn. A synced task only goes onto the hours. A failed write puts the item back and shows the error toast. Events don't move yet (`editable: false`), and `ScheduleTimeDialog` passes no `onEventChange`, so nothing moves there. Each saved move goes on the undo stack (⌘Z; `undoOf`): the time's old start and end, the old due day, or the scheduled time removed. An undo that fails shows the error toast, since ⌘Z only logs one.

## Example

A weekday standup at 9:00 Toronto time, with Wednesday's moved to 10:00 and Friday's cancelled. `listForCalendar` for Mon Oct 5 to Sun Oct 11 returns the series (with `exdates` Wed 9:00 and Fri 9:00) and Wednesday's override, which map to:

```js
[
  {
    id: 'evt_standup',
    groupId: 'evt_standup',
    title: 'Standup',
    rrule:
      'DTSTART;TZID=America/Toronto:20261005T090000\n' +
      'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR\n' +
      'EXDATE;TZID=America/Toronto:20261007T090000\n' +
      'EXDATE;TZID=America/Toronto:20261009T090000',
    duration: { milliseconds: 900000 },
    allDay: false,
  },
  {
    id: 'evt_standup_oct7',
    groupId: 'evt_standup',
    title: 'Standup',
    start: new Date('2026-10-07T14:00:00Z'),
    end: new Date('2026-10-07T14:15:00Z'),
    allDay: false,
  },
];
```

FullCalendar draws Monday, Tuesday and Thursday at 9:00 from the series, Wednesday at 10:00 from the override, and nothing on Friday.

## Editing and deleting a recurring event

An edit or delete of a series' occurrence asks which occurrences it applies to. Each choice is one route:

| Choice             | Edit                                                | Delete                                              |
| ------------------ | --------------------------------------------------- | --------------------------------------------------- |
| This event         | `events.updateOccurrence` with `scope: 'this'`      | `events.deleteOccurrence` with `scope: 'this'`      |
| This and following | `events.updateOccurrence` with `scope: 'following'` | `events.deleteOccurrence` with `scope: 'following'` |
| All events         | `events.update` with `id: seriesId`                 | `events.delete` with `id: seriesId`                 |

The occurrence routes take the series and the occurrence's start in it, `{ seriesId, originalStartAt, scope }`, plus the fields to change for an edit:

- **`originalStartAt`** is the original start the occurrence has in the series, matched exactly. For an occurrence FullCalendar expanded from the series, that is its start as expanded (`oldEvent.start` after a drag, `event.start` after a click), with `seriesId` the series' `id`; for an all-day series, the day FullCalendar shows it on (`originalStartFromDate`: it shows one from that day's local midnight), and core refuses an instant for one. For an override, it is the row's own `seriesId` and `originalStartAt` (from `extendedProps`), never its `startAt`, which is where it was moved to.
- **"This event" edit** returns the occurrence's own row, made from the series if it had none. It stays on the series' calendar and has no rule of its own, so a `calendarId` or `recurrenceRule` is refused (`invalid_input`).
- **"This event" delete** cancels the occurrence, and deletes its row if it has one.
- **"This and following" edit** ends the series just before the occurrence and returns a new series starting there, with the changes; later overrides and cancellations move to it, shifted as the occurrence was. From the series' first occurrence (the first the rule makes, which is not `startAt` when the rule skips that day), it updates the series itself, moving its start there, and returns it. A null `recurrenceRule` makes the occurrence a one-off.
- **"This and following" delete** ends the series just before the occurrence and removes the later occurrences. From the first occurrence, it deletes the series.
- **Only occurrences the series has** are accepted: ones its rule makes (not removed by an `EXDATE` or `EXRULE` line), or that have an override or were cancelled. Any other `originalStartAt`, such as one after the series ends, is refused with `invalid_input` and nothing is written.
- **Splitting a rule** ("This and following") is refused for a series with `RDATE`, `EXRULE` or more than one `RRULE`. Offer "All events" instead.
- **Deleting takes links with it.** Deleting an occurrence, a series' later part or the whole series deletes their overrides and clears the note and task links to those occurrences, as deleting a one-off does; an edit keeps each link on its occurrence (see `docs/calendar/occurrence-links.md`, "Keeping refs on their occurrence").

**Rules are checked on create and update.** `events.create`, `events.update` and a "This and following" edit take `RRULE`, `EXRULE`, `RDATE` and `EXDATE` lines only, with at least one `RRULE` that rrule.js can expand and no `DTSTART` (the adapter writes it from `startAt`). Anything else is refused with `invalid_input`.

**"All events" from a later occurrence: translate the time change to the first occurrence.** `events.update` on a series takes `startAt`/`endAt` (or `startDate`/`endDate`) as the series' first occurrence; core does not translate a change made on another one. When the user drags the Thursday standup from 9:00 to 10:00 and picks "All events", send the series' `startAt` and `endAt` each moved by the drag's delta, not Thursday's new times. Fields other than timing (title, location) pass through as they are.

The routes' writes reach the other windows as `events` changes, like any other event write: the series' `exdates` or rule changed, and overrides were created, moved or deleted. Refetching the visible range is enough.

## Occurrences outside FullCalendar

`occurrencesBetween(event, start, end)` lists one event's occurrences overlapping a range, for Home, the agenda and the link pickers: a one-off (or override) is its own occurrence when it overlaps (an all-day one on its dates); a series is expanded from the same reading (`seriesRule`), its `RRULE`s and `RDATE`s less its `EXRULE`s, `EXDATE`s and `exdates`. Each has its `start` and `end`, the times it is shown at, and its `originalStart`, which identifies it (an all-day occurrence's day): the agenda opens it, and a picker links it, by that. It is in `src/common/recurrence.ts`, with the expansion core's occurrence checks (`isOccurrence`, `hasOccurrenceBefore`) use: in local time with no zone, each occurrence turned back into an instant with Luxon. Pass the series' overrides too, as `listForCalendar` returns them.

A test expands the same events with FullCalendar and with `occurrencesBetween` under four system zones (Toronto, London, Tokyo, UTC) and checks they agree on every start, and on every end of an all-day series. A timed end can differ only for an occurrence that spans a DST change of the system zone: FullCalendar adds the duration in local time, `occurrencesBetween` as elapsed time.

## Findings

Found with FullCalendar 6.1.22 and rrule 2.8.1, and checked again with FullCalendar 7.1.3, whose RRule plugin is the same code (the same `analyzeRRuleString` and expansion), by rendering FullCalendar under happy-dom in each system zone (`src/renderer/tests/shared/calendar/recurrence.test.ts`).

- **`DTSTART;TZID=…` needs no time zone plugin.** rrule.js expands a `TZID` series itself (through `Intl`), and FullCalendar draws it at the right instants in every system zone: a daily 9:00 Toronto series is at 13:00Z before 1 November 2026 and 14:00Z after. (In v6 a named `timeZone` option needed `@fullcalendar/luxon3`; v7 has Temporal for that, and the calendar uses `timeZone: 'local'` anyway.) FullCalendar's analysis of the string only looks for `DTSTART:`, `EXDATE:` and `UNTIL=`, so a `TZID` line is left to rrule.js, which is what makes this work.
- **`EXDATE;TZID=…` lines match** the generated occurrences when they are in the series' zone. rrule.js ignores an `EXDATE`'s or `RDATE`'s own `TZID` and reads the value in `DTSTART`'s, so a value in another zone, or in UTC, must be rewritten first.
- **A `…Z` anywhere breaks a `TZID` series.** A `UNTIL=…Z` or an `EXDATE:…Z` makes FullCalendar treat rrule's results as UTC, and the whole series moves by the zone's offset (a 9:00 Toronto standup drawn at 5:00 or 4:00). Hence the rewriting above. rrule.js also compares `UNTIL` with local times, so a UTC `UNTIL` west of UTC would keep one occurrence too many even if FullCalendar read it right, and east of UTC drop one. Core had that bug (a "following" split west of UTC left the split occurrence in the old part) until it moved to the shared reading.
- **DST edges agree with core.** A 2:30 occurrence on the night clocks go from 2:00 to 3:00 is drawn at 3:30 (core: moved forward by the change), and a 1:30 occurrence on the night 1:00 to 2:00 repeats is drawn at the first 1:30 (core: the first), in every system zone. So an occurrence's drawn start is the `originalStartAt` core expects. The drawn end of such an occurrence can be off when the repeat is in the system's own zone, since FullCalendar adds the duration in local time.
- **All-day series:** `DTSTART;VALUE=DATE:20261005` is silently dropped by rrule.js (the series starts now); `DTSTART:20261005` works, and so do `EXDATE`/`RDATE` with or without `VALUE=DATE`, and comma-separated lists. Occurrences start at local midnight of their dates in every system zone, and `duration: { days }` gives their length.
- **Provider lines in the string form:** `RDATE` adds occurrences, `EXRULE` removes them, and two `RRULE` lines both make occurrences, in the string FullCalendar passes to `rrulestr`.
- **CSP:** FullCalendar 7 ships plain CSS (`skeleton.css`, bundled with the app's) and injects no `<style>` element and no font; checked in Chromium with the renderer's policy on a production Storybook build. (v6 injected a `<style>` element, which needed `'unsafe-inline'`, and an icon font as a `data:` URL, which the CSP blocked with a console warning.)
- **In tests:** `@fullcalendar/rrule` does `import * as rruleLib from 'rrule'`, which in Node gets rrule's CommonJS build without named exports; `vitest.config.ts` inlines the plugin so Vite resolves rrule's ES build, as the app's bundle does. The tests render `@fullcalendar/react`'s component with React and read `getApi().getEvents()`.
