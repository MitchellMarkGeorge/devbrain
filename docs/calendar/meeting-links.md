# Meetings of a repeating event

**Status: steps 1–6 of "Order" are built.** Step 1 (PR #290): `EventRef`,
`core/events/refs.ts`, the schema, original starts, an event that gains or loses a rule, and note
and task links. Step 2 (PR #291): every row of "Keeping refs on their meeting" but the series' time
changing, and the change events for what they move. Step 3 (PR #292): the renderer links, reads and
shows notes and tasks by the meeting's ref; "Renderer" says what was built and where it differs
from the plan. Steps 4–6: the link pickers list meetings, search finds a series once, and a meeting
still to come offers the tasks open from the one before; "Link pickers", "Search" and "Renderer"
say what was built. Step 7 (mentions of one meeting) is proposed. `Screens/Meeting series` in
Storybook draws the sheet from the built components.

**Terms.** `docs/calendar/glossary.md` defines the words used for events. This note predates it: it
says "meeting" for an occurrence and "a meeting's row" or "occurrence row" for an override, and is
renamed in a follow-up (`docs/follow-ups.md`).

A note or a task linked to a repeating event belongs to one meeting of it: last Tuesday's 1:1, not
"the 1:1". The series itself has no note or tasks of its own. This note says how DevBrain names a
meeting, what points at one, and what each part of the app does with them.

## What happens today

Events are stored as calendars exchange them (RFC 5545, and what Google sends): a series is one
row with a rule, a meeting has a row only once something about it changes (`seriesId`,
`originalStartAt`), and cancelled meetings are starts in `event_exceptions`. A meeting nobody has
edited has no row: the calendar expands the rule, and opening one shows the series' master with
the start that was clicked (`seriesOccurrenceOf` in `features/calendar/lib/occurrence.ts`).

The rest of DevBrain refers to an event by its row, so a meeting can be referred to only once it
has been edited:

- **Note and task links** (`linkedEventId`): Add a note and Link in the event sheet use `event.id`
  (`sheets/EventNoteSection.tsx`, `sheets/EventLinkedTasks.tsx`), which for an unedited meeting is
  the master. Every unedited meeting shows the same note, and as `notes.linkedEventId` is unique,
  none can have one of its own. The note sheet names the meeting it was opened from (the URL's
  `occurrence`, since renamed `originalStart`), so one shared note looks like each meeting's own.
- **Mentions** (`devbrain://event/evt_…`): a note can name the series, never one meeting of it.
- **Search** indexes rows: a series is found once, an unedited meeting not at all, and each edited
  meeting as a result of its own under the same title. A series' result opens the calendar on its
  first meeting, which may be months ago (`entityLink` in `shared/lib/entities.ts`).
- **Link pickers** (`TaskLinkPicker`) list the events around now, one per row: a weekly 1:1 shows
  once, dated by its first meeting.

(This section describes DevBrain before this work; steps 3–5 changed each point.)

What is not wrong is how events are stored. Making a row for every meeting fails for a series with
no end and for rule changes, and an occurrence row copies its series' fields once (`copiedFields`
in `events/service.ts`), so a row made only to point at would stop following the series. Google's
API works the same way: a series and its exceptions, an instance named by its series and its
original start.

## Decisions

1. **Each meeting has its own note and linked tasks.** "Add a note" on Tuesday's 1:1 makes
   Tuesday's note.
2. **A series has no note or tasks of its own.** A standing agenda is a plain note that mentions
   the event: every meeting lists what mentions its series under Mentioned in. Two kinds of note on
   one event would make "Add a note" mean different things depending on how the sheet was opened,
   and a task comes out of one meeting.
3. **No list of a series' meetings.** The calendar is where they are. A meeting still to come
   offers the tasks still open from the meeting before it, in one line under its tasks: "2 still
   open from Jun 16 · Move here". Move here re-links them to this meeting; the day opens that
   meeting. The meeting before is the latest earlier one that was not cancelled.
4. **The event sheet is the one every event has** (Date, Time, Repeats, Meeting, Event note,
   Linked tasks, Mentioned in), for the meeting it shows.
5. **A series opened without a meeting** (a search result, a mention of the series, Recents) shows
   its next meeting, or its last once it has ended.
6. **Search finds things by what is in them.** An unedited meeting has nothing its siblings don't
   but its date, and the calendar finds things by date. See "Search".
7. **Pickers choose meetings.** See "Link pickers".
8. **A link names an instance by when it was scheduled, not when it is.** Every note and task link
   is an event and an original start, for a one-off as for a meeting, and moving the instance
   changes neither. See "Naming a meeting".

## Naming a meeting: EventRef

A note or a task links to one instance of an event: a one-off, or one meeting of a series. It knows
nothing of the series or its other meetings; the events code is the only part that does.

```ts
// src/common/types/events.ts
interface EventRef {
  eventId: EventId; // a one-off, or a series
  originalStart: Date; // the instance's original start
}
```

**The original start** is when the instance was scheduled, not when it is now. It is the name an
instance has without being stored, so it is the one that works for a meeting nobody has edited, and
it is how Google names an instance (its series and `originalStartTime`).

- A meeting of a series: the start the rule gives it. Moving or editing that meeting gives it a row
  (`seriesId`, `originalStartAt`) and leaves its original start as it was.
- A one-off: the start it was created with, stored in `events.originalStartAt` and never changed
  when the event moves.

A rule makes no start twice, so `(series, start)` names one meeting, and a one-off has one instance,
so `(event, start)` names it.

**Normal form.** A stored ref names a meeting by its series, never by its row, and always has a
start. Each instance then has one ref, two refs compare by equality, and a meeting's ref doesn't
change when it gets a row: `resolve` finds the row.

Core takes a ref in either of two forms and stores it in normal form:

- `{ eventId, originalStart }`: a series and the original start of one of its meetings, or a one-off and its
  own original start.
- `{ eventId }`, for an event that is an instance itself: a one-off (its original start is filled
  in), or a meeting's row (it becomes its series and the row's `originalStartAt`). A series without
  a start is refused.

Three functions in `core/events/refs.ts`:

- **`normalize(ref)`** before a ref is stored. A series and start must be one of its meetings
  (`isOccurrence`, or a row's `originalStartAt`) and not cancelled. A one-off's start, if given, must
  be its original start. A row becomes its series and original start.
- **`resolve(ref)`** before one is shown: for a series, the meeting's row if it has one, found by
  `(seriesId, originalStartAt)`, else the series' fields at that start, as the calendar expands it;
  for a one-off, the event as it is now. It accepts a ref naming a row, as a link in a note's file
  may (see Mentions).
- **`moveRefs(tx, from, to)`**, called by every write that changes which event an instance belongs
  to or where the rule puts it (see "Keeping refs on their meeting"), rewrites the stored refs that
  point at `from`.

What points at a meeting, and what at the series:

| What                  | Points at         | Stored as                                                                   |
| --------------------- | ----------------- | --------------------------------------------------------------------------- |
| Note and task links   | an instance       | `linkedEventId` (keeps its foreign key) and `linkedEventOriginalStart`      |
| Mentions              | either, as picked | `targetId` and `targetOriginalStart`, and in the note's file (see Mentions) |
| The event sheet's URL | a meeting         | `sheet` and `originalStart` (named `occurrence` before step 3)              |
| Favorites, Recents    | the series        | the row, as today                                                           |
| Search                | the series        | the row, as today; see Search                                               |

## Schema

- `notes` and `tasks` get `linkedEventOriginalStart`, set exactly when `linkedEventId` is: CHECK
  `(linked_event_id IS NULL) = (linked_event_original_start IS NULL)`. The foreign key's `ON DELETE SET
NULL` would null only the id and fail the check, so a delete clears the links to the event first
  (`clearRefs`); sync and disconnect keep an event something links to (`isLinked`, which counts a
  meeting's row as linked through its series and original start), and a calendar goes only once
  it is empty.
- Notes: `unique(linkedEventId)` becomes `unique(linkedEventId, linkedEventOriginalStart)`: one note per
  instance.
- Tasks: an index on `(linkedEventId, linkedEventOriginalStart)` for an instance's tasks.
- `events.originalStartAt` is set on every event but a series: a one-off's original start, or a
  meeting row's slot in its series. A CHECK says so, beside the existing `series_original_start`:
  an event has a `recurrence_rule` or an `original_start_at`. A meeting row that leaves its series
  keeps it, which then names the one-off.
- `mentions` gets `targetOriginalStart` (nullable: a mention may name a whole series or a one-off), and its
  primary key becomes `(sourceId, targetId, targetOriginalStart)`, so a note can mention a series and one
  of its meetings.
- "A series' start names one of its meetings" can't be a CHECK (it depends on the rule): core
  enforces it.

Migrations, as CLAUDE.md sets out (0030–0032): **Add** (generated) adds the `linkedEventOriginalStart`
columns, and **Constrain** (generated) rebuilds `events`, `notes` and `tasks` for the CHECKs and
indexes. There is no data step: DevBrain is unreleased, so a development workspace is seeded again
rather than migrated, and one with a linked note or task, or any one-off event, is refused by the
checks and left as it was.

A rebuild of `tasks` makes drizzle-kit write the expression of `idx_tasks_due_date_nulls_last_id`
as a quoted column name, so Add also drops that index and a last generated migration adds it back
with a plain CREATE INDEX, which it writes correctly: each generated from its own schema, none
edited. The mentions key is step 7's.

## Writes that set an original start

- `EventService.createEvent` sets a one-off's `originalStartAt` to its start; `updateEvent` never
  moves it.
- `SyncWriter` sets a synced one-off's on insert and leaves it alone on update: the provider's
  `originalStartAt` is null for a one-off and would otherwise clear it.
- **An event that gains a rule** (`updateEvent` with a `recurrenceRule`, or a synced event that
  became a series): its instance becomes the series' first meeting (`firstMeetingStart`: its start,
  or the first the rule makes after when it skips that day). If that isn't its original start (it
  moved since it was made), its refs move there (`moveRefs`), and the event's `originalStartAt` is
  cleared, as a series has none. In the same transaction. An occurrence row can't gain a rule.
- **An event that loses its rule** becomes a one-off named by its start (see "Keeping refs on
  their meeting" for its other meetings).
- **A "This and following" edit that ends the series' rule** makes the part from the occurrence a
  one-off named by that occurrence's original start, and its links move to it.

## Note and task links

- `NoteService` and `TaskService` create and update take a ref (`linkedEventId`, and
  `linkedEventOriginalStart` where the event is a series) and store it normalized; a series without a start
  is refused. The shared types (`Note`, `Task`, `Mention`'s note source) gain `linkedEventOriginalStart`,
  set on every linked note and task, and `notes.list` and `tasks.list` filter by a ref, normalized
  as it is stored.
- A Google series is linked like a local one: a link doesn't edit the event.

## Mentions

- A link in a note names a meeting by a third path segment, its original start in basic ISO form
  (letters and digits, as the link's id already allows), as Google names an instance:
  `[Mitchell / Jesse 1:1](devbrain://event/evt_1on1/20260616T143000Z)`. With no third segment it
  names the event, or the whole series: unlike a note or task link, a mention may name a series,
  and a one-off needs no start.
- `entityLinkTokenizer` (`src/common/entity-links.ts`) and the editor's markdown layer read and
  write it. Before changing them, read `docs/editor/markdown-layer-maintenance.md`; the new form
  needs a round trip case in `src/renderer/tests/editor/markdown.test.ts`. An older DevBrain shows
  such a link as an ordinary link.
- The mention menu offers a series and its meetings around now: "Mitchell / Jesse 1:1", then
  "· Tue, Jun 23", "· Tue, Jun 16".
- The text in a file isn't rewritten when its meeting gets a row, nor need it be: the ref names the
  series and start, and `resolve` finds the row. Where `moveRefs` moves a meeting, its `mentions`
  row is moved like any stored ref, and is rebuilt from the file when the note is saved.
- Mentioned in, on a meeting, lists what mentions it and what mentions its series.

## Keeping refs on their meeting

A ref names an instance by its event and original start, so most edits leave it alone: moving a
one-off, editing or moving one meeting ("This event", which makes or updates its row), and Google
sending an exception for a meeting all keep the event and the original start. What changes a ref is
a write that gives the instance to another event, or moves where the rule puts it. Each moves the
refs in the same transaction, with `moveRefs`, from `EventService` and `SyncWriter`.

**The rule:** an event or meeting deleted in DevBrain, in any way, takes its links with it, as a
deleted one-off always has. One sync removes (Google cancelled or deleted it, a full pass didn't
list it, its calendar was unticked) keeps them, hidden with a `removed` link: the user didn't delete
it, and it may come back. A write that moves a meeting moves its links.

Built in step 2 for every row but the last. Each is in `EventService` (`core/events/service.ts`)
or `SyncWriter`, and tested in `tests/events/occurrences.test.ts` and
`tests/sync/event-writer.test.ts`.

| What happens                                                     | Refs to the instance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A one-off moves; one meeting is edited or moved ("This event")   | Unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Google sends an exception for a meeting (`upsertEvents`)         | Unchanged: it names the series and the original start the ref already holds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sync adopts a row that arrived before its series (`adoptSeries`) | Move from the row and its original start to the series and the same start. **Built.** The writer's comment and `docs/integrations/tech-design.md` say sync moves a ref and never drops one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| An event gains a rule                                            | See "Writes that set an original start".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A series loses its rule ("All events", or in Google)             | It is its first meeting now: refs to that meeting stay, moved to its start, the event's `originalStartAt`, when the rule had skipped it. **Built.** Locally, that meeting's own row goes (the event is that meeting now), and its other meetings are removed as for a "This and following" delete from the second: their rows deleted and their refs cleared. In Google, the refs to its other meetings are kept: a meeting with a row keeps it, out of the series, with its refs moved onto it; refs to one with no row stay on the former series, naming its start, where `resolve` finds the event as it is now (Google never sent that meeting, so no row is made for it). Unlinked rows and cancellations are Google's to send. |
| "This event" delete                                              | Cleared, as deleting a one-off clears what points at it. **Built** (`clearRef`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Google cancels it, or sync removes the event                     | Kept: the user didn't delete it, and a removal can be undone (a calendar ticked again, a restored event), where an unlink can't. The event is hidden, and its note still names it. **Confirmed by a test**; nothing changed. Since step 3 the note's pill shows it as cancelled; see "Renderer".                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| "This and following" split                                       | Move to the new series, their starts shifted as its rows and cancellations are (`shiftOf`). **Built** (`shiftRefs`). At the first meeting the series itself is updated, and its refs shift in place, in the order that never lands one on a start another still holds. A split to a one-off (null rule) is the meeting at the split: its refs move to it, its row goes, and the later meetings are removed as for the delete below.                                                                                                                                                                                                                                                                                                  |
| "This and following" delete, or the whole series deleted         | Cleared, with or without a row, as for "This event": deleting a meeting in DevBrain, in any way, unlinks what points at it. **Built** (`removeMeetings`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Sync removes the master, or the account is disconnected          | Nothing new: an event a note or task links to is kept, and these refs name the master.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| The series' time changes ("All events", or in Google)            | Starts no longer match the rule, as rows and cancellations already don't (`updateEvent` doesn't shift them). Such a ref still opens its series at its date. Fixed with the follow-up below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

`moveRefs` moves a note only onto an instance that has none (an instance has one note): one that
would meet another stays where it was, where `resolve` still finds what it names, so no write
drops a ref. Only a restored series adopting a row whose meeting already has a note can meet this.

### Change events

A write that moves or clears links reports them itself, as a deleted task reports the notes it
unlinked (`unlinkedNoteIds`). The notes and tasks it changed are named by id, and the renderer
refetches notes and tasks for them.

- **Local writes:** `EventService` sends `{ type: 'links_changed', noteIds, taskIds }` once the
  write has committed, after its other changes (`deleted`, `updated`). The `ChangeTracker` maps it
  to `note` and `task` (`entitiesOfEventChange`), each only when it has ids.
- **Sync writes:** the page's summary lists what it changed. `SyncEntityType` has `NOTE`, and the
  writer adds it, and `TASK`, to `changed` when it moves a link; the tracker records that list as
  it does every sync entity.
- **A calendar read that fetches older history** announces only `events_fetched`, mapped to
  `event`. The note and task lists read `event` too, so they refetch with it.
- `NoteService` and `TaskService` send nothing for a moved link: they didn't write the rows, and
  nothing they keep in step (search, mentions) reads a link.
- `MentionService`'s rows move with step 7.

## Search

Search finds things by what is in them; the calendar finds things by date.

- **A series is one result.** It opens on its next meeting (decision 5), chosen by `meetingToOpen`
  where it is opened (step 3; see "Renderer"), as Recents and Favorites do, so they agree on where
  a series opens.
- **An edited meeting is a result of its own only when its title or description differs from its
  series'** ("1:1 – performance review"); otherwise it is left out of the index, and the series'
  result stands for it. This ends today's repeated results.
- **A meeting's note and tasks are found by what is in them**, and name their meeting: "1:1 ·
  Jun 16" in the note's pill. Searching "sync retry" finds Jun 16's note, which opens that meeting.
- Unedited meetings are not indexed: each would be the same text as its series, and a weekly series
  would fill the results.

**Built in step 5.** `SearchService` decides which events have an entry with one rule,
`searchableEvents` (`core/search/service.ts`): every event but a meeting's row whose title and
description (none counting as empty) are its series'. `indexEvents` looks again at the rows of
every series it is given, as stored, so renaming the series brings a row that kept the old title
into search, and drops one that now matches; a row is compared with its series as stored.
`EventService`'s changes (through `Workspace`), `SyncWriter`'s pages and `rebuild` all go through
it. A meeting's note or task found by search names its meeting on the right of its result, as
its pill does (`occurrenceOfResult`, `features/search/lib/results.ts`); one linked to a one-off names
nothing there, as before. Where a series opens is still `meetingToOpen`, in the renderer (step 3).

## Link pickers

Choosing what a task or note is for is choosing a meeting, by when it is.

- With nothing typed, the picker lists **meetings** of the last week and the next four, expanded,
  each with its day: "Mitchell / Jesse 1:1 · Tue, Jun 23".
- Typing searches as today. Picking a series links its meeting today, or else the latest one before
  today, or else the next.
- The note sheet's Link and Add a note, and the task sheet's Link to ›, all link a ref.

**Built in step 4.** A task's Link to › and a note's Link draw their Events group from the calendar
feature (`useEventLinkRows`, `EventLinkGroup`, `features/calendar/lib/link-occurrences.ts`): the events
`listForCalendar` reads for the range, expanded with `occurrencesBetween` as the calendar draws
them, so a meeting with a row is listed from that row at its own time and a cancelled one not at
all. Each row shows its day ("Tue, Jun 23") on the right, beside the title, rather than in the
title ("Mitchell / Jesse 1:1 · Tue, Jun 23"), as the menu item's `meta` (plain text, not a
shortcut's tracked keys), in the 320px `xl` picker width that leaves the title room. A series search
finds is one row, shown with the day of the meeting a pick links. Every pick sends the full ref
(`EventLink`: a meeting's row as its series and original start, a one-off with its own), where
before a one-off or a row left the start to core.

Both meeting rules (`meetingToLink`, `meetingToOpen`) now count a meeting that has a row of its own:
a series' read model carries `overrideStarts`, the original starts of its rows still on the
calendar, beside `exdates`, and the rules pass over only the starts in `exdates` that aren't among
them (`cancelledStarts`). So a series picked from search on the day one of its meetings was edited
links that meeting, and a series opens on its next meeting though that one has a row. A row sync
removed counts as cancelled.

## Renderer

Built in step 3, but for the carried line (step 6).

- **The sheet's ref** (`eventRefOf`, `features/calendar/lib/occurrence.ts`): `{ eventId }` for a
  one-off or a meeting's row (core fills in the start), `{ eventId: seriesId, originalStart }` for
  an expanded meeting. `EventNoteSection` (its query, Add a note, Link) and `EventLinkedTasks` (its
  query, Add, the new task's defaults) read and link by it, so a meeting shows only its own note
  and tasks.
- **`NoteSheet` and `EventStrip`** read the note's own ref with `events.getInstance` (one service
  call, `EventService.getInstance`: `resolve`, the calendar's colour, and whether it is
  cancelled). The strip names that meeting however the note was opened, and "‹ Event" opens it: a
  meeting's row by its id, an unedited meeting as its series and `originalStart`. The calendar's
  `occurrence` param is renamed `originalStart`, the name the ref gives the same value, and goes
  with an event only; a note takes none.
- **Pills and rows.** A note's or task's `link` (`EventSummary`) names the instance: core's
  `eventLinkSummaries` (`core/shared/summaries.ts`) gives a meeting its row's id, title and start
  when it has one, else the series at the meeting, with `originalStart` and `cancelled`. The task
  and note pages' pills read `events.getInstance` and summarise it the same way
  (`instanceSummary`), and a row's hover card reads the same instance. `EntityPill` draws a meeting
  as "Mitchell / Jesse 1:1 · Jun 16" and a cancelled one dimmed, with "· Cancelled".
- **Opening a meeting.** `EntityRef` (`shared/lib/entities.ts`) takes `originalStart` and
  `cancelled`, as a summary carries them, so a pill opens with `date`, `sheet` and `originalStart`.
  Mention rows open their source; a note source shows no event name, so there was nothing to
  rename there.
- **A series opened without a meeting** opens on its next one, or its last once it has ended
  (`meetingToOpen`, `src/common/meetings.ts`). This is computed in the renderer, not put on the
  event by core as planned: search, Recents, Favorites and an editor link all hold the full `Event`
  (rule, start, exdates), so `eventEntityRef` picks the meeting where the link is made, and
  `EventSheet` does the same for a series URL without `originalStart`. One function decides for every
  place, at the time of the click rather than of the read. The one source without a rule is
  "Mentioned in"'s event source (an event whose description mentions an item): its sheet opens on
  the next meeting, but the calendar's `date` is the series' first. Step 5 left this as it was:
  search returns the full `Event`, so it needed nothing in core, and fixing the mention source
  means giving it the rule or a start read in core, which is mentions' work (step 7).
- **A link to an event no longer on the calendar** (its link `removed`, or a meeting its series
  cancelled, which sync keeps links to) shows as cancelled: the pill dimmed with "· Cancelled", and
  opening it shows the event in the sheet with no `date`, read-only, with "This meeting was
  cancelled." in place of Add a note and Add a task. Unlike the mock, a note or tasks linked to it
  before are still listed under that line.
- **The grid marks only the meeting shown** (`CalendarView`'s `selectedStart`, from
  `useSelectedOccurrence`), never the whole series, as it used to. A series and the URL's
  `originalStart` are read with `events.getInstance`, as the sheet reads them: a meeting that was
  edited or moved is drawn from its own row at its new time, so that row is marked, and
  `selectedStart` only narrows occurrences drawn from the rule. A series named without a start
  marks the meeting its sheet opens on.
- **A meeting the series passes over** (its start in the series' `exdates`) opened by series and
  start is read with `events.getInstance`: its row when it has one, else it is cancelled.
- **Link pickers** (Link to › and the note's Link) listed each series once in step 3; step 4 lists
  meetings (see "Link pickers"). Picking a series links its meeting today, else the latest before
  today, else the next (`meetingToLink`), so nothing sends a series without a start. In step 3 both
  rules passed over every start in `exdates`, so a meeting edited today wasn't picked this way;
  step 4 counts those (`overrideStarts`).
- **The carried line** (step 6): `EventCarriedTasks` (`src/renderer/sheets`) under a meeting's
  Linked tasks, drawn by the `CarriedTasksLine` component (the mock's `CarriedLine`, with its
  stories and guide). Shown on a meeting of a series whose start is still to come and that isn't
  cancelled. The meeting before is `occurrenceBefore` (`src/common/meetings.ts`): the latest earlier
  original start of the series not cancelled, a meeting with a row counted. Its open tasks are read
  with `tasks.list` by `(eventId, eventOriginalStart)` and `excludeClosed` (not started or in
  progress; archived ones are never listed). The day is where that meeting is now (read with
  `events.getInstance`, so an override shows its own day), and opens it in the sheet by its series
  and original start. Move here links each
  of them to this meeting by its series and original start (`setEventLink` in the task actions,
  one `tasks.updateLinks` per task: the app has no undo for a link, so it has none; a task that
  fails shows the error toast and stays where it was). A local subtask takes its parent's link
  (core refuses `updateLinks` on one), so it is neither counted nor moved; it keeps the link it
  was created with, as when its parent is re-linked any other way.

## Tests

- Core: `tests/events/occurrences.test.ts` for each row of "Keeping refs on their meeting"; the sync
  writer's tests for the exception, the adopted row, a synced one-off's original start and the
  event that became a series; `normalize` and `resolve` on their own; search's index of edited
  meetings.
- `tests/db/migrations.test.ts`: a database at the migration before, with notes and tasks on a
  one-off, a meeting row and a series, migrated: every row kept and each link given its start.
- Renderer: the sheet's ref for each kind of target (`occurrence-scope.test.ts`); the sheet showing
  only its meeting's note and tasks, a series opening on its next meeting, a meeting with a row and
  a cancelled one (`tests/routing/calendar.test.ts`); `entityLink` and `eventEntityRef`
  (`tests/shared/helpers.test.ts`); the pill (`entity-pill-meeting.test.ts`); the pickers' meetings
  and the ref each pick links (`pickers.test.ts`); the carried line and Move here
  (`tests/routing/calendar.test.ts`). Still to come: the markdown round trip of a meeting's link.
- Step 5: `searchableEvents` through `Workspace` (an unedited series, a moved meeting, a renamed
  one, the series renamed, a rebuild), the sync writer's pages, and the meeting a result names
  (`results.test.ts`).

## Website

`website/src/content/docs/docs/calendar.mdx` says what Add a note does, that each meeting of a
repeating event has its own note and tasks (step 3), and Move here (step 6). The search docs say a
repeating event is one result and opens on its next meeting (step 5); the tasks and notes docs say
Link to lists meetings (step 4).

## Order

1. `EventRef`, `normalize` and `resolve`; the schema and migrations; one-offs' original starts and
   an event that gains a rule; note and task links with their checks, filters and types.
2. `moveRefs` and every row of its table, each with its test. 1 doesn't ship without 2: until refs
   move with their meeting, splitting or deleting a series would leave its notes on the old one.
3. The sheets, pills and `entityLink` use the meeting's ref; a series opens on its next meeting; a
   removed event's pill shows it as cancelled.
4. The link pickers list meetings.
5. Search: one result per series, edited meetings only when their text differs.
6. The carried line and Move here, and the website docs.
7. Mentions of a meeting: the link's third segment, the markdown layer, `targetOriginalStart`.

## Follow-up: an occurrence row stores a copy, not what changed

An occurrence row copies all its series' fields (`copiedFields`) and keeps them: "All events"
edits of a local series skip every meeting with a row, and a change to the series' time leaves its
rows, cancellations and refs at starts the rule no longer makes. Storing only what a meeting
changed, and shifting starts when the series' time changes, fixes both; a synced series is
unaffected, as Google sends its exceptions already resolved. Separate from this work. What it does
to links in the renderer (notes and tasks dropping off their meeting, stale pills, the grid marking
nothing) and the options are in `docs/follow-ups.md`, "A series' time changing leaves its meetings'
links behind".
