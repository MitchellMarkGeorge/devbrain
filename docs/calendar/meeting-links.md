# Meetings of a repeating event

**Status: step 1 of "Order" is built** (`EventRef`, `core/events/refs.ts`, the schema, note and
task links, `assignSeriesLinks` in `core/events/series-links.ts`); the rest is proposed. The UI is
mocked in Storybook (`Screens/Meeting series`). Until step 3, the renderer still links an unedited
meeting by its series' id, which core now refuses.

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
  `occurrence`), so one shared note looks like each meeting's own.
- **Mentions** (`devbrain://event/evt_…`): a note can name the series, never one meeting of it.
- **Search** indexes rows: a series is found once, an unedited meeting not at all, and each edited
  meeting as a result of its own under the same title. A series' result opens the calendar on its
  first meeting, which may be months ago (`entityLink` in `shared/lib/entities.ts`).
- **Link pickers** (`TaskLinkPicker`) list the events around now, one per row: a weekly 1:1 shows
  once, dated by its first meeting.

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

## Naming a meeting: EventRef

```ts
// src/common/types/events.ts
type EventRef =
  | { eventId: EventId } // a one-off, a meeting's own row, or a whole series
  | { eventId: EventId; start: Date }; // the meeting of series `eventId` at its original start `start`
```

**Normal form.** A meeting that has a row is always `{ eventId: rowId }`, never its series and
start, so each meeting has one ref and two refs are compared by equality. Stored refs are written
in normal form.

Three functions in `core/events/refs.ts`:

- **`normalize(ref)`** before a ref is stored: a series and start must be one of its meetings
  (`isOccurrence`) and not cancelled; a meeting with a row becomes the row's id.
- **`resolve(ref)`** before one is shown: a row is that event; a series and start is the series'
  fields at that start, as the calendar expands it. It accepts a ref not in normal form, looking up
  the row by `(seriesId, originalStartAt)`, as refs in note files can't be rewritten in a
  transaction (see Mentions).
- **`moveRefs(tx, from, to)`**, called by every write that makes, moves or removes a meeting (see
  "Keeping refs on their meeting"), rewrites the stored refs that point at `from`.

What points at a meeting, and what at the series:

| What                  | Points at         | Stored as                                                           |
| --------------------- | ----------------- | ------------------------------------------------------------------- |
| Note and task links   | a meeting         | `linkedEventId` (keeps its foreign key) and `linkedEventStart`      |
| Mentions              | either, as picked | `targetId` and `targetStart`, and in the note's file (see Mentions) |
| The event sheet's URL | a meeting         | `sheet` and `occurrence`, as today                                  |
| Favorites, Recents    | the series        | the row, as today                                                   |
| Search                | the series        | the row, as today; see Search                                       |

## Schema

`notes` and `tasks` get `linkedEventStart`, and `mentions` gets `targetStart` (nullable dates). Set,
the id is a series and the ref is its meeting at that start.

- CHECK: `linkedEventStart` is null or `linkedEventId` is not.
- Notes: `unique(linkedEventId)` becomes two partial unique indexes, `(linkedEventId)` where
  `linkedEventStart` is null and `(linkedEventId, linkedEventStart)` where it is not: one note per
  one-off or row, and one per meeting.
- Tasks: an index on `(linkedEventId, linkedEventStart)` for a meeting's tasks.
- Mentions: the primary key becomes `(sourceId, targetId, targetStart)`, so a note can mention the
  series and one of its meetings.
- "A link to a series names a meeting" can't be a CHECK (it depends on the event's
  `recurrenceRule`): core enforces it.

Migrations, as CLAUDE.md sets out: **Add** (generated) adds the columns; no data step, as every
existing ref has a null start; **Constrain** (generated) rebuilds the tables for the CHECK, the
indexes and the mentions key.

For notes and tasks these are 0030–0032. drizzle-kit writes the expression of
`idx_tasks_due_date_nulls_last_id` as a quoted column name when a rebuild recreates it, so 0030
also drops it, 0031 rebuilds `tasks` without it, and 0032 adds it back with a plain CREATE INDEX,
which drizzle-kit writes correctly: each generated from its own schema, none edited. The mentions
key is step 7's.

## Links made before this

Links already on a series were made from some meeting, but which wasn't recorded. They go to the
meeting nearest their `createdAt`: a note started during a meeting lands on it; one written days
later may land on the wrong week.

That needs the rule expanded, which SQL can't do, so it is not a migration but a repair core runs,
`assignSeriesLinks`: it finds note and task links to a series with no start and gives each its
nearest meeting (`occurrenceStarts`, `src/common/recurrence.ts`), normalized. It touches only links
decision 2 rules out, so it is idempotent, and runs:

- when a workspace opens, after the migrations, for links made before this;
- in the transaction where an event gains a rule: `updateEvent` with a `recurrenceRule`, and the
  sync writer's upsert of a synced event that became a series. A one-off's links then go to the
  meeting nearest when they were made: the series' first, when it starts where the one-off was.

This is code in place of a data migration, which CLAUDE.md asks to be SQL; the reason is above.
Mentions of a series need no repair: a mention of the whole series is allowed.

## Note and task links

- `NoteService` and `TaskService` create and update take a ref (`linkedEventId`,
  `linkedEventStart`) and store it normalized; a series without a start is refused. The shared
  types (`Note`, `Task`, `Mention`'s note source) gain `linkedEventStart`, and `notes.list` and
  `tasks.list` filter on it.
- A Google series is linked like a local one: a link doesn't edit the event.

## Mentions

- A link in a note names a meeting by a third path segment, its original start in basic ISO form
  (letters and digits, as the link's id already allows), as Google names an instance:
  `[Mitchell / Jesse 1:1](devbrain://event/evt_1on1/20260616T143000Z)`. With no third segment it
  names the event, or the whole series.
- `entityLinkTokenizer` (`src/common/entity-links.ts`) and the editor's markdown layer read and
  write it. Before changing them, read `docs/editor/markdown-layer-maintenance.md`; the new form
  needs a round trip case in `src/renderer/tests/editor/markdown.test.ts`. An older DevBrain shows
  such a link as an ordinary link.
- The mention menu offers a series and its meetings around now: "Mitchell / Jesse 1:1", then
  "· Tue, Jun 23", "· Tue, Jun 16".
- The text in a file isn't rewritten when its meeting gets a row: `resolve` finds the row. Its
  `mentions` row is moved with `moveRefs` like any stored ref, and is rebuilt from the file when
  the note is saved.
- Mentioned in, on a meeting, lists what mentions it and what mentions its series.

## Keeping refs on their meeting

Every write that makes, moves or removes a meeting moves the refs pointing at it in the same
transaction, with `moveRefs`, from `EventService` and `SyncWriter`.

| What happens                                                     | Refs to the meeting                                                                                                                                                                                                           |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "This event" edit makes its row (`updateThisOccurrence`)         | Move to the row.                                                                                                                                                                                                              |
| Google sends an exception for it (`upsertEvents`, `adoptSeries`) | Move to the row. The writer's comment says it never touches `linkedEventId`; it moves a ref and never drops one, and the comment and `docs/integrations/tech-design.md` say so.                                               |
| "This event" delete                                              | Cleared, as deleting a one-off clears what points at it.                                                                                                                                                                      |
| Google cancels it                                                | Kept: the user didn't. The meeting isn't drawn; its note still names it.                                                                                                                                                      |
| "This and following" split                                       | Move to the new series, their starts shifted as its rows and cancellations are (`shiftOf`).                                                                                                                                   |
| "This and following" delete, or the whole series deleted         | Each meeting something points at gets a one-off row made from the series, and its refs move to it, as linked rows are kept as one-offs today (`removeOccurrenceRows`). Freezing is right here: the series no longer makes it. |
| Sync removes the master, or the account is disconnected          | Nothing new: an event a note or task links to is kept, and these refs name the master.                                                                                                                                        |
| The series' time changes ("All events", or in Google)            | Starts no longer match the rule, as rows and cancellations already don't (`updateEvent` doesn't shift them). Such a ref still opens its series at its date. Fixed with the follow-up below.                                   |

Each service announces what it changed through `onChange`: `EventService` sends the move, and
`NoteService`, `TaskService` and `MentionService`, subscribed in `Workspace`, send their own changes
as the transaction's last step. `SyncEntityType` has no note entry, so a move the writer makes
needs one, or another way for the renderer to hear that notes changed.

## Search

Search finds things by what is in them; the calendar finds things by date.

- **A series is one result.** It opens on its next meeting (decision 5). Core puts that meeting's
  start on the event it returns, so search, Recents and Favorites agree on where a series opens.
- **An edited meeting is a result of its own only when its title or description differs from its
  series'** ("1:1 – performance review"); otherwise it is left out of the index, and the series'
  result stands for it. This ends today's repeated results.
- **A meeting's note and tasks are found by what is in them**, and name their meeting: "1:1 ·
  Jun 16" in the note's pill. Searching "sync retry" finds Jun 16's note, which opens that meeting.
- Unedited meetings are not indexed: each would be the same text as its series, and a weekly series
  would fill the results.

## Link pickers

Choosing what a task or note is for is choosing a meeting, by when it is.

- With nothing typed, the picker lists **meetings** of the last week and the next four, expanded,
  each with its day: "Mitchell / Jesse 1:1 · Tue, Jun 23".
- Typing searches as today. Picking a series links its meeting today, or else the latest one before
  today, or else the next.
- The note sheet's Link and Add a note, and the task sheet's Link to ›, all link a ref.

## Renderer

- From the sheet's target, one ref: `{ eventId }` for a one-off or a meeting's row,
  `{ eventId: seriesId, start }` for an expanded meeting. `EventNoteSection`, `EventLinkedTasks`,
  Add a note, Link and the task defaults use it.
- `NoteSheet` names its meeting from the note's own `linkedEventStart`, not the URL's `occurrence`,
  so its strip is right however the note was opened.
- `EntityRef` (`shared/lib/entities.ts`, `{ id, startAt }`, there to open the calendar on the right
  day) takes the meeting's `start`; `entityLink` then sets `date` and `occurrence`. Pills and rows
  that show a note's or task's event name its meeting ("Mitchell / Jesse 1:1 · Jun 16") and open it
  (`TaskProperties`, `NotePills`, mention rows).
- The carried line works out the meeting before with `src/common/recurrence.ts`, reads its open
  tasks with `tasks.list` by `(eventId, eventStart)`, and Move here is a link change.
- A series opened without a meeting picks its next one (`seriesOccurrenceOf`, from the start core
  returns).

## Tests

- Core: `tests/events/occurrences.test.ts` for each row of "Keeping refs on their meeting"; the sync
  writer's tests for the exception and the event that became a series; `normalize`, `resolve` and
  `assignSeriesLinks` on their own; search's index of edited meetings.
- `tests/db/migrations.test.ts`: a database at the migration before, with a note on a series,
  migrated and repaired.
- Renderer: the sheet's ref for each kind of target, the carried line, the picker's meetings, and
  the markdown round trip of a meeting's link.

## Website

`website/src/content/docs/docs/calendar.mdx` says what Add a note does; it gains that each meeting
of a repeating event has its own note and tasks, and Move here. The search docs say a repeating
event is one result and opens on its next meeting.

## Order

1. `EventRef`, `normalize` and `resolve`; the schema and migrations; note and task links with their
   checks, filters and types; `assignSeriesLinks`.
2. `moveRefs` and every row of its table, each with its test. 1 doesn't ship without 2: until refs
   move with their meeting, editing a linked meeting would leave its note on the series.
3. The sheets, pills and `entityLink` use the meeting's ref; a series opens on its next meeting.
4. The link pickers list meetings.
5. Search: one result per series, edited meetings only when their text differs.
6. The carried line and Move here, and the website docs.
7. Mentions of a meeting: the link's third segment, the markdown layer, `targetStart`.

## Follow-up: an occurrence row stores a copy, not what changed

An occurrence row copies all its series' fields (`copiedFields`) and keeps them: "All events"
edits of a local series skip every meeting with a row, and a change to the series' time leaves its
rows, cancellations and refs at starts the rule no longer makes. Storing only what a meeting
changed, and shifting starts when the series' time changes, fixes both; a synced series is
unaffected, as Google sends its exceptions already resolved. Separate from this work.
