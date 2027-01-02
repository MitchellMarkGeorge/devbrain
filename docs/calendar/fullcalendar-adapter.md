# FullCalendar adapter

How the calendar view turns the events `events.listForCalendar` returns into FullCalendar event input. The event model (feature 16b, see [the tech design](../integrations/tech-design.md)) stores events in the shape this needs. The adapter is `src/renderer/shared/lib/calendar`: `toEventInputs(event, calendar, range)` in `event-input.ts`, tested in `src/renderer/tests/shared/calendar`. Reading a rule and expanding it (`seriesRule`, `occurrenceStarts`, `occurrencesBetween`) is `src/common/recurrence.ts`, which core's occurrence edits use too, so core accepts exactly the occurrences the calendar draws. `CalendarView` ([its guide](../design-system/components/CalendarView.md)) draws the result.

FullCalendar is 7.1.3, pinned: `@fullcalendar/react` (which has the `timegrid`, `daygrid` and `interaction` plugins under subpaths, and is built on `@full-ui/headless-calendar` and `temporal-polyfill` 1.0.6). `@fullcalendar/rrule` is not used: series are expanded before FullCalendar sees them (see Series). 7.1.3 rather than the newest 7.1.4, which, with the polyfill version it requires, was two days old when this was written; move up once they have settled. The v6 packages (`@fullcalendar/core` as a calendar, `timegrid`, `daygrid`, `interaction`, `luxon3`) are not used: v7 has no separate view or Luxon plugins, and `@fullcalendar/core` is now types only.

## What it receives

`listForCalendar(start, end)` returns every event of the visible calendars that may occur in the range, removed ones left out. Three kinds of item come back:

- **One-off events**: `recurrenceRule` is null. Timed ones have `startAt`/`endAt`; all-day ones have `startDate`/`endDate` (`YYYY-MM-DD`, end exclusive), and `startAt`/`endAt` worked out from them when core reads the event (the starts of those days in the zone the app runs in; the database stores the dates alone).
- **Series**: `recurrenceRule` holds the provider's RFC 5545 lines (`RRULE`, and possibly `EXDATE`, `RDATE`, `EXRULE`), never `DTSTART`. `startAt`/`endAt` are the series' start, its first occurrence unless the rule skips that day (rrule.js then starts at the first day the rule makes, though RFC 5545 counts the start as an occurrence), `timeZone` is the zone the series expands in, and `exdates` lists the slots it skips.
- **Overrides**: a moved or edited occurrence of a series, as an event of its own. `seriesId` names the series and `originalStartAt` the slot it replaces.

An original start (an override's `originalStartAt`, an `exdates` or `overrideStarts` entry) is an `OriginalStart`: an instant for a timed series, and for an all-day series its day, `YYYY-MM-DD`, not the time it is shown at (docs/calendar/occurrence-links.md, "All-day occurrences").

`exdates` merges two sources: the series' cancelled occurrences (`event_exceptions`) and the `originalStartAt` of its overrides. So a moved occurrence appears twice, on purpose: as its own item where it is now, and in the series' `exdates` for the slot it left. The two are fetched independently, so an occurrence moved outside the range, or removed but kept for a linked note, still keeps the series off its original slot.

## Mapping

### One-off timed event (including overrides)

```ts
{
  id: e.id, // an override's own id: it moves on its own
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
  title: e.title,
  start: e.startDate, // "2026-07-01"
  end: e.endDate, // "2026-07-02", exclusive as FullCalendar expects
  allDay: true,
}
```

The dates pass through unchanged, with no time zone conversion, which is why the model stores them as text.

### Series

A series is one input per occurrence in the days shown, expanded by `occurrencesBetween` (`src/common/recurrence.ts`; see "Occurrences outside FullCalendar"), the same expansion core checks an occurrence edit against and Home and the agenda draw:

```ts
occurrencesBetween(e, range.start, range.end).map((o) => ({
  id: `${e.id}@${o.start.toISOString()}`, // its own
  title: e.title,
  start: e.allDay ? toDateString(o.start) : o.start,
  end: e.allDay ? toDateString(o.end) : o.end,
  allDay: e.allDay,
  extendedProps: { ...props, occurrenceOf: e.id }, // the series, which a click or a drag names
}));
```

**No `groupId`, and an `id` of its own.** FullCalendar drags every item that shares a `groupId` as one (`getRelevantEvents`). The adapter once gave a series and its overrides the series' id as their `groupId`, so dragging Thursday's standup moved the whole week, and its overrides with it (the `Recurring series sharing a groupId` story shows it). And it keys what it draws by `id`: when `events` changes it gives inputs with the same `id` the same instance, so occurrences sharing the series' id were drawn as one after the first refetch (a daily standup on one day of the month). With neither shared, a drag moves only the occurrence let go; whether the series follows is the "This event / All events" question (see "Moved on the grid").

**No `rrule` input.** That is a choice, not something dragging needs: FullCalendar's RRule plugin also drags one occurrence alone when its input has no `groupId` (checked with 7.1.3). Expanding here means one expansion for the grid, Home, the agenda and core's occurrence checks, and no rule for FullCalendar to read, so the rewriting its plugin needed (`TZID`, `UNTIL`, `EXDATE` forms) is gone: `seriesRule` reads the stored rule once, for everything.

- **`occurrenceOf`** marks an input made from the rule, with the series' id, which `CalendarView` hands on as the item's `id` (a click, a drag, `selectedEventId`). Its `start` is the occurrence's start in the series, the `originalStartAt` an occurrence edit names. An override is a one-off with `seriesId` and `originalStartAt` in its `extendedProps`.
- **The range** is the days shown (`DayRange`, `visibleRange`'s), so the inputs are made again when it changes.
- **A rule rrule.js cannot read** (a provider's rule is stored as sent) is drawn as a one-off at its first occurrence, as `occurrencesBetween` returns it.
- **Selected**: the series' occurrences all match its id, so `CalendarView` rings only the one whose start is the sheet's (`selectedStart`).

### On every event

- **No `undefined` values.** FullCalendar refines every key the input has, so `color: undefined` becomes the colour `"undefined"` (and a `groupId: undefined` would be the group `"undefined"`, dragging every one-off together). A property without a value is left out.
- **Colour**: `color` is `e.color` when that is a valid colour, else `calendar.color` when that is; with neither it is left out and the theme's colour shows. Every event carries its own, since they all reach FullCalendar as one array.
- **A timed event a day or longer is drawn across its days** (`timedInput`, `spanDays`): `allDay: true` from its first day to the day after its last (one that ends at a midnight ends with the day before), on the all-day row and as a chip in the month, as Google Calendar draws one. On the hours it is a full-height column on each of its days, and a shared calendar of them (a company's holidays, each kept as a day in its own country's zone) hid the week behind stripes. Its instants go in `extendedProps.timed`: `CalendarView` hands the item on with them and `allDay: false`, so a click's card, the occurrence's original start and the ring are the timed event's. Its chip names its start after the title where its first day is drawn ("DE - Boxing Day, 6 PM"). A series' occurrences are drawn so too. Shorter than 24 hours, an event stays on the hours, overnight or not. The sheet's unsaved timing is drawn by the same rule (`withEventDraft`).
- **`editable: false` on a synced event**, which is its provider's (moved in the provider, or not at all). A local one is left to the grid: it moves and resizes where `CalendarView` allows, timed on the hours and all-day on days (see "Moved on the grid").
- **Display hints in `extendedProps`**, which `CalendarView` reads and turns into its own classes: `kind` (`'focus'`, `'out-of-office'` or `'event'`), `tentative` (`status` tentative or `response` tentative), `declined` (`response` declined: dimmed) and `meeting` (a `meetingUrl`). Out of office is drawn as a neutral chip all-day and as focus time when timed, not as a background event.
- **`extendedProps`** also carry what a click needs: `calendarId`, `external` (provider and URL), `seriesId`, `originalStartAt`, `response` and `recurring` (a series, whose clicked start is the occurrence's).

### Time zone and untrusted values

- **`timeZone: 'local'`**, FullCalendar's default. Core has no time zone setting: dates and day ranges are days in the system zone, which is the renderer's local zone too (see `core/shared/dates.ts`). All-day dates pass through as text; timed events are instants. A series is expanded in its own `timeZone`, so its occurrences stay at 9:00 local across a DST change.
- **Colours** are parsed with `hexColorSchema`, and **`external.url` and `meetingUrl`** are opened through `Desktop.openUrl`, never set as an `href` FullCalendar follows (`url` on event input would navigate the window). Titles are text; descriptions are Markdown under the rules in [untrusted content](../security/untrusted-content.md).

## Fetching

The page loads what it draws, and FullCalendar fetches nothing: `useCalendarItems` (`src/renderer/features/calendar/hooks`) reads `listForCalendar(start, end, { calendarIds: [calendar.id] })` for each visible calendar in one `useQueries`, maps the rows with `toEventInputs` over the days shown, and `CalendarView` hands FullCalendar the lot as its `events` array. Series are fetched loosely (any that started before the range ends); the expansion decides which occurrences fall in view, and a series that has ended yields none.

- **The range** is `visibleRange(view, date, options)` (`features/calendar/lib/range.ts`): the days FullCalendar shows for the URL's view and date, to the instant. A test compares the two, also in zones where a day has no midnight (the clocks go forward at 00:00, so the day starts at 01:00).
- **Freshness** is the query invalidator's, as on any page: the grid's queries have an observer, so a change core reports to a route they read refetches them. (FullCalendar's event source functions were used before: nothing observed their reads, which React Query then dropped after five minutes, and a change after that reached nothing.)
- **A change is drawn as each calendar answers.** Every query refetches and each answers on its own, so the grid may change once per calendar. That is cheap, as FullCalendar keeps an event's element by its `id` (see below), and it keeps the hook plain derived data, with no state of its own to hold an array back.
- **A range not read before** is stood in for by the one shown before it (`placeholderData`), its series expanded over the new range, until its own rows arrive. The ranges either side are read as well (`usePrefetchRanges`: observed queries nothing is drawn from, so a change refetches them too and they are never dropped while the page is open), and the loader starts the first.
- **The same objects for the same rows.** FullCalendar compares `events` item by item, so the inputs are made again only when a query's rows or the calendars change (`useMemo`, over the rows `useQueries`' `combine` keeps the same array for while they are equal). Given a changed array it resets its one source in place (`RESET_RAW_EVENTS`), keeping an event's element by its `id`; a series' occurrences are expanded, and drawn, again. This holds only while `events` is the one source: never pass `eventSources` beside it.
- **Loading**: a strip of skeleton once any of the reads has lasted 150ms.

## Tasks

A task with a due date is drawn on that day, beside the events, when the workspace's `calendar.showTasks` is on (the Filter menu's **Tasks**). It is one of the workspace's own settings, in its manifest (`workspace.setSetting`), not the settings file: each workspace has its own, and it is on until unticked. Tasks are not events: nothing is stored for them, and they have no calendar.

- **One more query**, beside the calendars' (`tasksDueBetweenQuery`): `tasks.listDueBetween` over the range's days, by due date, unpaged: the range bounds it as it does the events and time blocks. Its inputs follow the events' in the array. Completed and cancelled tasks are included; archived ones never are.
- **`toTaskInput`**: `id` the task's (`tsk_…`, which is how a click tells a task from an event and opens the task sheet), `allDay: true`, `start` the due date as it is stored (a day, YYYY-MM-DD, which FullCalendar reads as that local day), `durationEditable: false` (a day, never resized), and `extendedProps` `{ kind: 'task', status, dropOn }`: `dropOn` is `'both'`, or `'times'` for a synced task, whose due date is its provider's (see "Moved on the grid" below). No colour: `CalendarView` draws the status icon in place of the bar.
- **Freshness**: the query's key starts with `tasks.list`'s, so the query invalidator refetches it on any change the task list shows.
- **Start date** is not drawn: a task is on its due day only.

## Scheduled time

Time scheduled for a task (a time block: `time_blocks`, `core/time-blocks`, the `timeBlocks` routes) is drawn on the week's and day's time grid. A block knows nothing of the task's due date, and scheduling never changes it. But a task is drawn once where its time is: one with a block in the range shown is left off its due day there (`useCalendarItems`), so the all-day row holds the tasks with no time yet. A range with none of its blocks (another week, or the month, which draws no blocks) shows it on its due day as before. Like due tasks, blocks are not events: they have no calendar, colour or recurrence, and the same `calendar.showTasks` (the workspace's) shows or hides them. With the settings file's `calendar.onlyScheduledTasks` too (**Only scheduled tasks** in Settings › Calendar, for every workspace), no task is drawn on its due day, only its blocks, and the month draws the blocks as lines on their days (`tasksShown` in `api/search.ts` says which a view reads).

- **One more query** (`timeBlocksBetweenQuery`): `timeBlocks.listBetween` over the range, every block overlapping it, each with its task's title and status. The month view does not read it (`showsScheduledTime`): it has no time grid, and a cell's lines are for events and what is due.
- **`toTimeBlockInput`**: `id` the block's own (`tbk_…`; a task may have several), `title` the task's, `start`/`end` instants, and `extendedProps` `{ kind: 'task', status, taskId, selectionId }`. A click opens the task's sheet by `taskId`; `selectionId` is the task's id too, so every block of the task in the sheet is drawn selected. No colour: `CalendarView` draws the status icon in place of the bar, and strikes through a completed or cancelled task's.
- **Freshness**: the `timeBlocks` routes read `timeBlock` and `task` (`ENTITIES_READ_BY_ROUTE`), so a block write, a rename, a status change, or a task trashed, restored or deleted refetches them. A task in the trash has no blocks in a read.
- **Opened in the sheet, like an event** (`?sheet=tbk_…`, `ScheduledTimeSheet` in `sheets/TaskSheet.tsx`): a click on a block opens the task's sheet at that time, `timeBlock` being one of the calendar's sheet kinds. It is the task's sheet as anywhere, its Scheduled pill naming that time (`ScheduledPill`, `selected`) and that time's row marked in its list; Unschedule, on that row, removes the time and closes the sheet, the task untouched; the event sheet has Delete event in its footer. The block clicked is ringed (`selectedEventId` is its id). A task row's scheduled pill, and Show on calendar in a task's list of scheduled times, open the same sheet through `entityLink` (a `tbk_…` id with its `startAt`: the calendar's week of it).
- **Changed from the task, in a list** (`ScheduledPill`, in the task sheet's Scheduled row and the task page's properties): one pill naming the next time coming and how many others there are. It opens a popover listing every time: its day, the event sheet's `TimePill`s for its start and end (`timeBlocks.update` on each change) and an × that unschedules it (`timeBlocks.delete`). A time's day is not changed there: it is dragged on the grid. Schedule time… opens the dialog below on the named time's week, and Show on calendar opens that time. With no time the pill says "Schedule time" and opens the same dialog.
- **Added from the task, in a dialog** (`ScheduleTimeDialog`, opened with `useScheduleTime`): a task's Scheduled pill while it has no time, its "…" menu's Schedule time…, the pill's list's Schedule time… and the calendar card's Schedule open it over the page they are on; nothing navigates. It is one surface in two parts: the task's column on the canvas, drawn as the app's sidebar is (the dialog's title, the task, every time scheduled for it in any week as a one-line row, `timeBlocks.listForTask`, each with an × and showing its week when chosen; how to add time on the week, and Done, at its foot) and the week on the panel, flush to the dialog's edge with a hairline between, under the calendar's own header (`CalendarHeaderStart`). The week draws the events and every task's scheduled time (`useCalendarItems`, without the tasks due), through `scheduleItems` (`features/calendar/lib/schedule-time.ts`): everything but the task's own times is `editable: false`, other tasks' time is drawn as the calendar draws it (not lifted), and the task's due day is its chip in the all-day row (`toTaskInput`, fixed too). `selectedEventId` is the task's id, so its blocks are lifted, and `onEventRemove` gives each of them a × that deletes it (`timeBlocks.delete`). `onSelect` creates a block for the task (a click an hour, a drag its range; an all-day selection nothing), and `onEventChange` saves a move or resize of one of its blocks as the calendar page does (`useMoveTask`, `usePendingMoves`), putting back anything else. Under a 1,032px window it shows Monday to Friday. Under the times, **Free time** offers the next free hour today and the first tomorrow (`useFreeTime`: `freeHour` over `busyStretches` of the calendar's items for the two days, 9 AM to 6 PM, an hour long), each a quiet row ending in + and one click (`timeBlocks.create`), and Pick a time… (the event's `DayPill` and `TimePill`s, then Add); the pill's list offers the same hours. They are drawn on the week too, as `suggested` items (`suggestedInputs`: a dashed outline with a "+", `interactive`, not `editable`), and `onSuggestionTake` schedules one. In the dialog the calendar's keys run (`calendarCommands`: T, ← →), ⌫ on a time's row unschedules it, and opened from the keyboard focus starts on the next free hour. Every change is made as it happens; Done, × and Esc only close it.
- **A new task with time scheduled** (`CreateTaskDialog`, `defaults.scheduled`): the toolbar's New is a menu, Event and Scheduled task. Scheduled task opens New task's own dialog with an hour scheduled on the day shown (`draftForDay`, `SCHEDULED_MINUTES`), as a row under the properties; the same row is added anywhere the dialog opens by "…", Schedule time. Create Task calls `tasks.create`, then `timeBlocks.create`; with Create more on, the next task's time follows the last. A slot selected on the grid opens New event, as it always has. A task that exists is scheduled by dragging it from the panel, or from the task (`ScheduleTimeDialog`).
- **The tasks waiting for time** (`dueToScheduleQuery`, `inProgressToScheduleQuery`, `lib/planning.ts`): two `tasks.list` reads with the `notScheduledFrom` filter (no block ending after the start of today): the open tasks due before a week from today (or the end of the range shown, when later), overdue ones among them, then the tasks in progress not already listed. `tasks` routes read `timeBlock` for it.
- **The panel plans** (`CalendarSidePanel`'s `planning`): while the grid draws blocks, the panel lists To schedule (five, then "N more") and Scheduled (the tasks with blocks in the range shown, from the grid's own `timeBlocksBetweenQuery`, each with its next block) in place of the agenda, whose events the grid shows. The month, and a workspace with tasks hidden, keep the agenda.
- **Dragged from the panel** (`useCalendarDragSource`, `CalendarView`'s `onDrop`): a To schedule row carries `data-calendar-drag` (the task's id), and FullCalendar's `Draggable` over the list makes it draggable (`create: false`: the preview is not kept; an hour, `CALENDAR_DRAG_MINUTES`). Over the grid FullCalendar draws the preview as a task's block through the same `eventContent`. `drop` gives the date; the page creates the block, ignoring an all-day drop. FullCalendar ends the drag from a timer with an event that may not name the row, so `CalendarView` remembers the row the drag started on.
- **Moved on the grid** (`CalendarView`'s `onEventChange`, `useMoveTask` and `taskMoveOf` in `features/calendar/hooks/use-move-task.ts`): on the calendar page a block moves and resizes on the hours (`timeBlocks.update`). A task due on a day is dragged to another day (`tasks.update` with `dueDate`, that day), or onto the hours, which schedules an hour there (`timeBlocks.create`) and leaves its due date as it was, as scheduling always does. A synced task only goes onto the hours. A failed write puts the item back and shows the error toast. In `ScheduleTimeDialog` only the task's own blocks move (the rest are `editable: false`), saved the same way. Each saved move goes on the undo stack (⌘Z; `undoTaskMove`): the time's old start and end, the old due day, or the scheduled time removed. An undo that fails shows the error toast, since ⌘Z only logs one.
- **Pending moves** (`usePendingMoves` and `withPendingMoves`, `features/calendar/hooks/use-pending-moves.ts`): FullCalendar draws a dragged item where it was let go, but resets to its `events` whenever they change, so rows read again before the save is in them (a sync, another change, a series' question left open) would put the item back. The page keeps each move as pending, from the drop until the reads its save changed have been read again and drawn: `withPendingMoves` gives that one input the dropped start and end (a series' occurrence is found by the series' id and the start it was drawn at). A chip let go on the hours is drawn there as the hour it becomes, until the block is read and takes the chip off its day. A change cancelled or failed is put back (`revert`) and settled at once. Nothing is written to the cached rows, so the panel and an open sheet show the change when its rows are read again, as after any edit; the one exception is a due date, which `patchTaskInCaches` writes as the tasks pages do.
- **An event moved on the grid** (`useMoveEvent`, `features/calendar/hooks/use-move-event.ts`): a local event moves and resizes as its sheet changes its time, through the same edit (`useEventActions().edit`, `planEdit`), with the timing it is drawn with (`eventTiming`: a timed one's `startAt`/`endAt`, an all-day one's `startDate`/`endDate`).
  - **A one-off** is saved at once.
  - **An occurrence of a series** (`occurrenceOf`, or an override) asks "This event" or "All events" first, pending (and so drawn where it was let go) meanwhile; cancelling the question puts it back. "This and following" is the sheet's alone: a split series can't be taken back by ⌘Z, and Google's own calendar offers only the two on a drag. "All events" moves the series by the drag's delta from its first occurrence (`onSeries`), and a move to another day moves its weekdays with it (`shiftWeekdays`: `BYDAY=MO` dragged a day later is `BYDAY=TU`).
  - **A timed event a day or longer** isn't moved on the grid (`editable: false`): it is drawn across its days (below), where a drag would say nothing of its hours. Its sheet changes its time.
  - **Timed stays timed**: an event can't go between the hours and the all-day row (`dropAllowed`), as that would change what it is, which the sheet does.
  - **A synced event** doesn't move (`editable: false`).
  - **Undo**: each saved move goes on the undo stack, "Moved “Standup”", with the same scope (`undoEventMove`): a one-off or an occurrence's row back to its old timing, a series back by as much, and its weekdays with it.
  - **An event being edited in the sheet** (one with unsaved changes, drawn on the grid as they have it, `withEventDraft`): a drag changes its draft's timing and saves nothing; Save in the sheet does, with the rest.
  - **The sheet follows**: an event shown in the sheet when it is dragged stays shown at its new place (its occurrence row, or the series' occurrence at its new start).

## Example

A weekday standup at 9:00 Toronto time, with Wednesday's moved to 10:00 and Friday's cancelled. `listForCalendar` for Mon Oct 5 to Sun Oct 11 returns the series (with `exdates` Wed 9:00 and Fri 9:00) and Wednesday's override, which map to:

```js
[
  // the series, one input per occurrence its rule makes in the week
  {
    id: 'evt_standup@2026-10-05T13:00:00.000Z',
    title: 'Standup',
    start: new Date('2026-10-05T13:00:00Z'),
    end: new Date('2026-10-05T13:15:00Z'),
    allDay: false,
    extendedProps: { occurrenceOf: 'evt_standup' /* … */ },
  },
  {
    id: 'evt_standup@2026-10-06T13:00:00.000Z',
    title: 'Standup',
    start: new Date('2026-10-06T13:00:00Z'),
    end: new Date('2026-10-06T13:15:00Z'),
    allDay: false,
    extendedProps: { occurrenceOf: 'evt_standup' /* … */ },
  },
  {
    id: 'evt_standup@2026-10-08T13:00:00.000Z',
    title: 'Standup',
    start: new Date('2026-10-08T13:00:00Z'),
    end: new Date('2026-10-08T13:15:00Z'),
    allDay: false,
    extendedProps: { occurrenceOf: 'evt_standup' /* … */ },
  },
  // Wednesday's override
  {
    id: 'evt_standup_oct7',
    title: 'Standup',
    start: new Date('2026-10-07T14:00:00Z'),
    end: new Date('2026-10-07T14:15:00Z'),
    allDay: false,
    extendedProps: {
      seriesId: 'evt_standup',
      originalStartAt: new Date('2026-10-07T13:00:00Z') /* … */,
    },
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

- **`originalStartAt`** is the original start the occurrence has in the series, matched exactly. For an occurrence expanded from the series (`occurrenceOf`), that is its start as drawn (`oldEvent.start` after a drag, `event.start` after a click), with `seriesId` the series' `id`; for an all-day series, the day it is drawn on (`originalStartFromDate`: it is drawn from that day's local midnight), and core refuses an instant for one. For an override, it is the row's own `seriesId` and `originalStartAt` (from `extendedProps`), never its `startAt`, which is where it was moved to.
- **"This event" edit** returns the occurrence's own row, made from the series if it had none. It stays on the series' calendar and has no rule of its own, so a `calendarId` or `recurrenceRule` is refused (`invalid_input`).
- **"This event" delete** cancels the occurrence, and deletes its row if it has one.
- **"This and following" edit** ends the series just before the occurrence and returns a new series starting there, with the changes; later overrides and cancellations move to it when the edit leaves the meetings at their times (a rename) and are dropped when it moves them, by a whole repeat included ([occurrence-links.md](occurrence-links.md), "Overrides follow their series"); the note and task links move with their meetings. From the series' first occurrence (the first the rule makes, which is not `startAt` when the rule skips that day), it updates the series itself, moving its start there, and returns it. A null `recurrenceRule` makes the occurrence a one-off.
- **"This and following" delete** ends the series just before the occurrence and removes the later occurrences. From the first occurrence, it deletes the series.
- **Only occurrences the series has** are accepted: ones its rule makes (not removed by an `EXDATE` or `EXRULE` line), or that have an override or were cancelled. Any other `originalStartAt`, such as one after the series ends, is refused with `invalid_input` and nothing is written.
- **Splitting a rule** ("This and following") is refused for a series with `RDATE`, `EXRULE` or more than one `RRULE`. Offer "All events" instead.
- **Deleting takes links with it.** Deleting an occurrence, a series' later part or the whole series deletes their overrides and clears the note and task links to those occurrences, as deleting a one-off does; an edit keeps each link on its occurrence (see `docs/calendar/occurrence-links.md`, "Keeping refs on their occurrence").

**Rules are checked on create and update.** `events.create`, `events.update` and a "This and following" edit take `RRULE`, `EXRULE`, `RDATE` and `EXDATE` lines only, with at least one `RRULE` that rrule.js can expand and no `DTSTART` (the series starts at `startAt`). Anything else is refused with `invalid_input`.

**"All events" from a later occurrence: translate the time change to the first occurrence.** `events.update` on a series takes `startAt`/`endAt` (or `startDate`/`endDate`) as the series' first occurrence; core does not translate a change made on another one. When the user drags the Thursday standup from 9:00 to 10:00 and picks "All events", send the series' `startAt` and `endAt` each moved by the drag's delta, not Thursday's new times. Fields other than timing (title, location) pass through as they are.

The routes' writes reach the other windows as `events` changes, like any other event write: the series' `exdates` or rule changed, and overrides were created, moved or deleted. Refetching the visible range is enough.

## Occurrences outside FullCalendar

`occurrencesBetween(event, start, end)` lists one event's occurrences overlapping a range, for Home, the agenda, and core's lists of meetings (search's and the link pickers'): a one-off (or override) is its own occurrence when it overlaps (an all-day one on its dates); a series is expanded from the same reading (`seriesRule`), its `RRULE`s and `RDATE`s less its `EXRULE`s, `EXDATE`s and `exdates`. Each has its `start` and `end`, the times it is shown at, and its `originalStart`, which identifies it (an all-day occurrence's day): the agenda opens it, and a picker links it, by that. It is in `src/common/recurrence.ts`, with the expansion core's occurrence checks (`isOccurrence`, `hasOccurrenceBefore`) use: in local time with no zone, each occurrence turned back into an instant with Luxon. Pass the series' overrides too, as `listForCalendar` returns them.

The calendar's grid draws the same occurrences (`toEventInputs`). A test expands series under four system zones (Toronto, London, Tokyo, UTC) and checks every start against the instant core expects (`recurrence.test.ts`); the expected starts were checked against FullCalendar's RRule plugin while it still drew series. A timed occurrence's end is its start plus the series' length as elapsed time, so one spanning a DST change of the system zone keeps its length.

## Findings

Found with FullCalendar 6.1.22 and rrule 2.8.1, and checked again with FullCalendar 7.1.3, while FullCalendar's RRule plugin drew series (until event moves; see Series). What concerns rrule.js still holds for `seriesRule`, which expands with it.

- **rrule.js ignores an `EXDATE`'s or `RDATE`'s own `TZID`** and reads the value in `DTSTART`'s, so `seriesRule` reads each value as the instant it names before matching it.
- **rrule.js compares `UNTIL` with local times**, so a UTC `UNTIL` west of UTC kept one occurrence too many, and east of UTC dropped one. Core had that bug (a "following" split west of UTC left the split occurrence in the old part) until it moved to the shared reading, which turns `UNTIL` into the series' local time.
- **DST edges agree with core.** A 2:30 occurrence on the night clocks go from 2:00 to 3:00 is at 3:30 (moved forward by the change), and a 1:30 occurrence on the night 1:00 to 2:00 repeats is at the first 1:30, in every system zone, as FullCalendar drew them too.
- **All-day series:** `DTSTART;VALUE=DATE:20261005` is silently dropped by rrule.js (the series starts now); `DTSTART:20261005` works, and so do `EXDATE`/`RDATE` with or without `VALUE=DATE`, and comma-separated lists.
- **A shared `groupId` drags a series as one.** Every item sharing one moves with the one dragged, an `rrule` input's occurrences and plain inputs alike. Without one, an occurrence of an `rrule` input moves alone: the drag takes the dragged instance and its definition only (`getRelevantEvents`).
- **CSP:** FullCalendar 7 ships plain CSS (`skeleton.css`, bundled with the app's) and injects no `<style>` element and no font; checked in Chromium with the renderer's policy on a production Storybook build. (v6 injected a `<style>` element, which needed `'unsafe-inline'`, and an icon font as a `data:` URL, which the CSP blocked with a console warning.)
