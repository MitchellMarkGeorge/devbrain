# Notes and tasks for one meeting of a repeating event

**Status: proposed.** The UI is mocked in Storybook (`Screens/Meeting series`); nothing below is
built yet.

A note or a task linked to a repeating event belongs to one meeting of it: last Tuesday's 1:1, not
"the 1:1". The series itself has no note or tasks of its own.

## What happens today

An occurrence nobody has edited has no row: the calendar expands the series' rule, and opening one
shows the series' master with the start that was clicked (`seriesOccurrenceOf` in
`features/calendar/lib/occurrence.ts`). The event sheet's Event note and Linked tasks, Add a note
and Link all use `event.id` (`sheets/EventNoteSection.tsx`, `sheets/EventLinkedTasks.tsx`), so what
they make links to the master:

- Every unedited meeting of a series shows the same note, and as `notes.linkedEventId` is unique,
  none can have one of its own.
- A meeting that was moved or edited has a row (`seriesId`, `originalStartAt`), so it gets its own
  note. Whether a meeting has its own note depends on whether it was ever edited.
- The note sheet shows the meeting it was opened from in its strip (the `occurrence` URL param), so
  one shared note looks like each meeting's own.

## Decisions

- **Each meeting has its own note and linked tasks.** "Add a note" on Tuesday's 1:1 makes
  Tuesday's note.
- **A series has none.** A standing agenda is a plain note that mentions the event: the event
  sheet lists what mentions the series on every one of its meetings (Mentioned in). Two kinds of
  note on one event would make "Add a note" mean different things depending on how the sheet was
  opened, and a task comes out of one meeting.
- **No list of a series' meetings.** The calendar is where they are. A meeting still to come
  offers the tasks still open from the meeting before it, in one line under its tasks: "2 still
  open from Jun 16 · Move here". **Move here** re-links them to this meeting; the day opens that
  meeting. The meeting before is the latest earlier one that was not cancelled.
- **A series opened without a meeting** (from search, a mention or a link) shows its next meeting,
  or its last once it has ended, not its first as today.
- The event sheet is otherwise the one every event has: Date, Time, Repeats, Meeting, Event note,
  Linked tasks, Mentioned in.

## Why a link names the meeting, not a row made for it

An occurrence row copies the series' fields once (`copiedFields` in `events/service.ts`) and is
never updated from it again. Making a row only to hold a link would freeze that meeting: renaming
or moving the series, here or in Google, would skip it. For a Google series it would also put local
rows in a synced calendar, which would have to be kept read-only, hidden with their master, merged
with the exception Google later sends for the same start, and cleaned up when the master goes.

A meeting already has an identity without a row, the `OccurrenceRef` that exdates and
`updateOccurrence` use: its series and the start it has in the series. A link uses the same.

**The rule.** A link names the meeting's row when it has one, else its series and its original
start. A link to a series always names a meeting.

## Schema

`notes` and `tasks` get `linkedEventStart` (a nullable date). When it is set, `linkedEventId` is a
series and the link is to its meeting at that start.

- CHECK: `linkedEventStart` is null or `linkedEventId` is not.
- Notes: `unique(linkedEventId)` becomes two partial unique indexes, `(linkedEventId)` where
  `linkedEventStart` is null and `(linkedEventId, linkedEventStart)` where it is not: one note per
  one-off or row, and one per meeting.
- Tasks: an index on `(linkedEventId, linkedEventStart)` for a meeting's tasks.
- "A link to a series names a meeting" can't be a CHECK (it depends on the event's
  `recurrenceRule`); core enforces it.

Migrations, as CLAUDE.md sets out: **Add** (generated) adds the column; no data step, as every link
has a null start; **Constrain** (generated) rebuilds `notes` and `tasks` for the CHECK and the
indexes.

## Links made before this

Links already on a master were made from some meeting, but which was not recorded. They go to the
meeting nearest their `createdAt` (a note started during a meeting lands on it; one written days
later may land on the wrong week).

That needs the rule expanded, which SQL can't do, so it is not a migration: core runs it as a
repair, `assignSeriesLinks`, which finds links to a series with no start and gives each the
nearest meeting of the series (`occurrenceStarts`, `src/common/recurrence.ts`), or the meeting's
row when it has one. It touches only links the rule says can't exist, so it is idempotent and runs:

- when a workspace opens, after the migrations (for links made before this);
- in the transaction where an event gains a rule: `updateEvent` with a `recurrenceRule`, and the
  sync writer's upsert of a synced event that became a series. A one-off's links then go to the
  meeting nearest when they were made, which is the series' first when the series starts where
  the one-off was.

This is code in place of a data migration, which CLAUDE.md asks to be SQL; the reason is above.

## Making a link

- `NoteService` and `TaskService` create and update take `linkedEventStart` beside
  `linkedEventId`; the shared types (`Note`, `Task`, `Mention`'s note source) gain the field, and
  `notes.list` and `tasks.list` filter on it.
- One helper in `core/events` checks a link: a series needs a start; the start must be one of its
  meetings (`isOccurrence`), not cancelled; a start whose meeting has a row is stored as the row's
  id with no start, so each meeting is named one way.
- A Google series can be linked like a local one: a link doesn't edit the event.

## Keeping links on their meeting

Every write that makes, moves or removes a meeting moves its links in the same transaction, with
one function, `moveMeetingLinks(tx, from, to)`, used by `EventService` and `SyncWriter`.

| What happens                                                     | Links to the meeting                                                                                                                                                                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "This event" edit makes its row (`updateThisOccurrence`)         | Move to the row.                                                                                                                                                                                                           |
| Google sends an exception for it (`upsertEvents`, `adoptSeries`) | Move to the row. The writer's comment says it never touches `linkedEventId`; this moves a link and never drops one, and the comment and `docs/integrations/tech-design.md` say so.                                         |
| "This event" delete                                              | Cleared, as deleting a one-off clears its links.                                                                                                                                                                           |
| Google cancels it                                                | Kept: the user didn't. The meeting isn't drawn; its note still names it.                                                                                                                                                   |
| "This and following" split                                       | Move to the new series, their starts shifted as its rows and cancellations are (`shiftOf`).                                                                                                                                |
| "This and following" delete, or the whole series deleted         | Each linked meeting gets a one-off row made from the series, and its links move to it, as linked rows are kept as one-offs today (`removeOccurrenceRows`). Freezing is right here: the series no longer makes the meeting. |
| Sync removes the master, or the account is disconnected          | Nothing new: an event a note or task links to is kept, and these links name the master.                                                                                                                                    |
| The series' time changes ("All events", or in Google)            | Starts no longer match the rule, as rows and cancellations already don't (`updateEvent` doesn't shift them). Such a link still opens its series at its date. Fix the three together later (`docs/follow-ups.md`).          |

Each service announces what it changed through `onChange`: `EventService` sends the move, and
`NoteService` and `TaskService`, subscribed in `Workspace`, send their own `updated` changes as the
transaction's last step. `SyncEntityType` has no note entry, so a move the writer makes needs one,
or another way for the renderer to hear that notes changed.

## Renderer

- From the sheet's target, one `EventLink`: `{ id }` for a one-off or a meeting's row,
  `{ seriesId, start }` for an expanded meeting. `EventNoteSection`, `EventLinkedTasks`, Add a note,
  Link and the task defaults use it.
- `NoteSheet` names its meeting from the note's own `linkedEventStart`, not the URL's `occurrence`,
  so its strip is right however the note was opened.
- Pills and rows that show a note's or task's event say which meeting: "Mitchell / Jesse 1:1 ·
  Jun 16" (`TaskProperties`, `NotePills`, mention rows).
- Mentioned in, on a meeting with a row, lists what mentions its series as well as the row.
- The carried line: the meeting before is worked out with `src/common/recurrence.ts`, its open
  tasks read with `tasks.list` by `(eventId, eventStart)`, and Move here is a link change.
- A series opened without a meeting picks the next one (`seriesOccurrenceOf`).

## Tests

- Core: `tests/events/occurrences.test.ts` for each row of the table; the sync writer's tests for
  the exception and the event that became a series; `assignSeriesLinks` on its own.
- `tests/db/migrations.test.ts`: a database at the migration before, with a note on a series,
  migrated and repaired.
- Renderer: the sheet's link for each kind of target, and the carried line.

## Website

`website/src/content/docs/docs/calendar.mdx` says what Add a note does; it gains that each meeting
of a repeating event has its own note and tasks, and Move here.

## Order

1. Schema, migrations, linking and its checks, the filters and types, and `assignSeriesLinks`.
2. The link moves in the table, each with its test. 1 doesn't ship without 2: until links move
   with their meeting, editing a linked meeting would leave its note on the series.
3. The sheets and pills use the meeting's link; a series opens on its next meeting.
4. The carried line and Move here, and the website docs.
