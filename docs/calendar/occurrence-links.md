# Occurrences of a repeating event

A note or a task linked to a repeating event belongs to one occurrence of it: last Tuesday's 1:1, not
"the 1:1". This note says how DevBrain names an occurrence, where the names are stored, what each
write does to them, and how mentions, search, the pickers and the renderer use them.

**Terms.** `docs/calendar/glossary.md` defines the words used here: a series, an occurrence, an
override, an original start, cancelled. The UI says "meeting" for an occurrence; nothing else
does.

## How events are stored

Events are stored as calendars exchange them (RFC 5545, and what Google sends): a series is one row
with a rule; an occurrence has a row of its own, an override, only once it is moved or edited
(`seriesId`, `originalStartAt`); a cancelled occurrence is its original start in `event_exceptions`.
An occurrence nobody has edited has no row: the calendar expands it from the rule.

That stays as it is. A row for every occurrence fails for a series with no end and for rule
changes, a row made only to point at would be one more override every "All events" edit has to
reach (see "Overrides follow their series"), and this is how Google names an instance too: its
series and its `originalStartTime`. So a link can't name an occurrence by a row; it names it by its
series and original start.

## Decisions

1. **Each occurrence has its own note and linked tasks.** "Add a note" on Tuesday's 1:1 makes
   Tuesday's note.
2. **A series has no note or tasks of its own.** A standing agenda is a plain note that mentions the
   event. Two kinds of note on one event would make "Add a note" mean different things depending on
   how the sheet was opened, and a task comes out of one occurrence.
3. **No list of a series' occurrences.** The calendar is where they are. An occurrence still to come
   offers the tasks still open from the occurrence before it, in one line under its tasks: "2 still
   open from Jun 16", with Move here on the right. Move here links them to this occurrence; the day opens that
   occurrence. The occurrence before is the latest earlier one that was not cancelled
   (`occurrenceBefore`).
4. **The event sheet is the one every event has** (Date, Time, Repeats, Meeting, Event note, Linked
   tasks, Mentioned in), for the occurrence it shows.
5. **A series opened without an occurrence** (a link to the series, Recents, Favorites, a search
   result with no meeting around now) shows its next occurrence, or its last once it has ended (`occurrenceToOpen`).
6. **Search finds things by what is in them**, and the calendar finds them by date. An occurrence
   without an override has nothing its siblings don't but its date, so it isn't indexed: search
   finds the series, and gives it with its meetings around now for the caller to choose from (see
   "Search").
7. **Pickers choose occurrences** (see "Link pickers").
8. **A link names an instance by when it was scheduled, not when it is.** Every note and task link
   is an event and an original start, for a one-off as for an occurrence, and moving the instance
   changes neither.

## Naming an occurrence: EventRef

```ts
// src/common/types/events.ts
type OriginalStart = Date | DateString; // a timed instance's instant, an all-day one's day

interface EventRef {
  eventId: EventId; // a one-off, or a series
  originalStart: OriginalStart; // the instance's original start
}
```

**The original start** is when the instance was scheduled, not when it is now:

- for an occurrence, the start its series' rule gives it. Moving or editing the occurrence gives it
  an override and leaves its original start as it was;
- for a one-off, the start it was created with, `events.originalStartAt`, which moving the event never
  changes.

A rule makes no start twice, so `(series, start)` names one occurrence; a one-off has one instance,
so `(event, start)` names it. It is the one name an occurrence without a row has, and the name Google
uses. A timed instance's original start is an instant; an all-day instance's is a day (see "All-day
occurrences").

**Normal form.** A stored ref names an occurrence by its series, never by its override, and always
has a start. Each instance then has one ref, two refs compare by equality, and an occurrence's ref
doesn't change when it gets an override: `resolve` finds the override. Core takes a ref in either of
two forms and stores it normalized:

- `{ eventId, originalStart }`: a series and one of its occurrences' original starts, or a one-off
  and its own;
- `{ eventId }` for an event that is an instance itself: a one-off (its original start is filled
  in), or an override (it becomes its series and its `originalStartAt`). A series without a start is
  refused.

`core/events/refs.ts` holds what reads and writes refs, all synchronous so it runs inside a write's
transaction:

- **`normalize(ref)`**, before a ref is stored. A series' start must be one of its occurrences (one
  its rule makes, `isOccurrence`, or an override's `originalStartAt`) and not cancelled. A one-off's
  start, if given, must be its own.
- **`resolve(ref)`**, before one is shown: for a series, its override at that start if it has one,
  else the series at that start's slot, as the calendar expands it; for any other event, the event as
  it is now. It takes a ref naming an override too, as a link in a note's text may.
- **`instanceOf(ref)`**, what `events.getInstance` returns: what `resolve` finds, and whether it is
  cancelled. It is cancelled when sync removed the event it resolves to (its link `removed`), or the
  instance is no longer one its event has:
  - the series cancelled that start (`event_exceptions`);
  - the series ended before it, with no override there (a "This and following" delete or a split);
  - a one-off named with a start other than its own (an occurrence of a series that lost its rule).
- **`moveRefs(from, to)`** and **`shiftRefs`**, called by every write that gives an instance to
  another event or start (see "Keeping refs on their occurrence"). `clearRef` and `clearRefs`
  unlink what a delete removes.

What points at an occurrence, and what at the series:

| What                  | Points at     | Stored as                                                                          |
| --------------------- | ------------- | ---------------------------------------------------------------------------------- |
| Note and task links   | an instance   | `linkedEventId` and `linkedEventOriginalStart`                                     |
| Mentions              | as written    | `mentions` (a whole event), or `occurrence_mentions` (an occurrence); see Mentions |
| The event sheet's URL | an occurrence | `sheet` and `originalStart`                                                        |
| Favorites, Recents    | the series    | the row                                                                            |
| Search                | the series    | the row; see Search                                                                |

**No override is made just to be pointed at.** An override takes its series' fields when it is made,
and a link would then hold a row the user never edited. A ref names an occurrence without one.

## All-day occurrences

A timed event's original start is the instant it was scheduled at. An all-day event's occurrence
has no instant: it is a day, and the local midnight of a day depends on the zone the app runs in.
Identified by its local midnight, as it was at first, an occurrence of an all-day series became
another day, or none, once the system zone changed (travel, or a workspace opened on a computer in
another zone): a series written in Tokyo and read in Los Angeles showed its cancelled June 3 again
and lost June 2, showed its edited June 5 twice, and "This event" on June 5 made a second override.

**An all-day event's occurrence is identified by its day**, a `DateString` (`2026-06-05`), and a
timed one's by its instant: `OriginalStart = Date | DateString` (`src/common/types/events.ts`). The
type says which, so nothing has to guess what a value means, and the compiler keeps a day from being
formatted, compared or sent as an instant. It is used everywhere an original start is:
`EventRef.originalStart`, `Event.originalStartAt`, `exdates` and `overrideStarts`, a note's and
task's `linkedEventOriginalStart`, an `EventSummary`'s `originalStart`, every route that takes one
(zod `originalStartSchema`: an instant, or a real `YYYY-MM-DD`), the calendar's `originalStart`
param and a note's link. A day never identifies a timed event's occurrence, nor an instant an
all-day one's: core refuses one of the wrong kind where it is stored (`normalize`, an occurrence
edit), and a filter by one matches nothing.

`src/common/original-starts.ts` compares, keys and sorts them (`sameOriginalStart`,
`originalStartKey`, `compareOriginalStarts`), converts one to the time it is shown at
(`originalStartToDate`: a day to the start of that day here) and back (`originalStartFromDate`: for
an all-day event, the local day of a time), gives an event's own (`originalStartOf`: an all-day
event's start date, which its type says it has), and writes and reads the text form
(`formatOriginalStart`, `parseOriginalStart`; see "Schema"). `src/common/recurrence.ts` expands
an all-day series into days (`originalStartsBetween`, `isOccurrenceStart`; its `exdates` are days,
and the range an expansion takes is the times the occurrences are shown at), and
`occurrencesBetween` gives each occurrence's original start beside the times it is shown at
(`ListedOccurrence.originalStart`). The rules in `src/common/occurrences.ts` return original starts
and compare the time each is shown at with now.

Where an original start becomes the time it is shown at, and a time shown becomes an original start:

- **Core:** `slotOf` (an occurrence's dates from its day), `resolve` and `instanceOf` (an instance's
  `start` and `end` are the times it is shown at here: an all-day event's dates, not its stored
  instants), `eventLinkSummaries` and a mention's event source (`startAt`), `shiftOf` (whole days
  between all-day timings; a series moved between all-day and timed goes through the times it is
  shown at), and `inRange` (below). Nothing else converts.
- **Sync:** the Google mapper takes an all-day `originalStartTime.date` as the day it is, and
  `SyncWriter` identifies a synced all-day one-off by its start date.
- **Renderer:** a grid click gives the occurrence FullCalendar shows the day it shows it on
  (`originalStartFromDate`, the one way a time shown becomes an original start); the agenda, the
  pickers, the "@" menu and Home send `ListedOccurrence.originalStart`; the sheet reads the URL's day
  (`originalStartOfParam`) and shows it (`seriesOccurrenceOf`), the grid marks it at the time it is
  shown at (`useSelectedOccurrence`), and `eventEntityRef`, the task page's placeholder instance and
  a pill not loaded yet show each from its day.

**Links written before** in a note's file hold the instant of the day's local midnight in the zone
they were written in: the app hasn't launched, so no file is rewritten. Where core knows the event is
all-day it reads such a start as the day it falls on here (`originalStartOfLink`,
`core/events/refs.ts`), for a link's start only: a mention (`normalizeMention`) and a pill's
`events.getInstance`, which returns the day it read (`EventInstance.originalStart`), so the pill
opens the occurrence by its day. A calendar URL saved before (a workspace's last page) is read the
same way: the sheet asks core for an instant its all-day series' rule doesn't make, and identifies
the occurrence by the day core read (`eventTargetOf`), so its note and tasks are that day's. One
written in a zone other than the one it is read in gives the day beside it, as it did before.

**Range reads.** `listForCalendar` reads an all-day event by its dates, the days the range covers
in the system zone (`inRange`), so an event on the range's first or last day is read in any zone it
was written in. A timed event is read by its instants. Each kind is a range scan of its own index,
`idx_events_start_at_id` and `idx_events_start_date_id` (partial, on all-day rows), which SQLite
reads as the union of the two (`MULTI-INDEX OR`). The events come back in the order they start here,
then by id, sorted after they are read, as an all-day event's start is worked out from its date.

**An all-day event's `startAt` and `endAt`.** An all-day event is its dates alone: its `start_at`
and `end_at` columns are null, and the `all_day_times` CHECK keeps them null on all-day rows and
set on timed ones. Core works the instants an `Event` carries out from its dates when it reads one
(`withAllDayDates`, `allDayTimes`, `core/events/model.ts`): the starts of its first day and of the day after its last, in the zone
the app runs in now. Writes go through `timingColumns`, which leaves them out; sync stores a
provider's all-day item the same way.

Migrations 0051–0053 made it so, split as CLAUDE.md sets out: 0051 (generated) makes the columns
nullable and adds the `start_date` index, rebuilding `events`; 0052 (data) clears the instants of
every all-day row, which were the midnights of the zone it was written in and which nothing read
since the dates were added; 0053 (generated) adds the CHECK, rebuilding `events` again. Only
`events` is rebuilt, so the tasks index a rebuild of `tasks` writes wrongly (0030/0032, 0042–0049) is
untouched.

## Schema

An original start is stored in one text column, in either of two forms: a day, `2026-06-05`, for an
all-day event's occurrence, or an instant in fixed-width ISO 8601 UTC, `2026-06-16T14:30:00.000Z`
(what `toISOString` writes), for a timed one's. The text says which. `originalStart`
(`src/main/db/schema/utils.ts`), a Drizzle custom type, maps the column to an `OriginalStart` and
back with `formatOriginalStart` and `parseOriginalStart` (`src/common/original-starts.ts`), the one
writer and the one reader, so rows read as the read model and a query binds an `OriginalStart` as it
is (`eq`, `inArray`). Each column has a CHECK (`original_start_shape`,
`linked_event_original_start_shape`, built by `originalStartCheck`) that its text comes back
unchanged through SQLite's own date functions:
`x IS NULL OR x IS date(x) OR x IS strftime('%Y-%m-%dT%H:%M:%fZ', x)`. A real day or a real
instant in the one form does; an impossible day (`2026-02-30`) or time (`25:00`), a missing part, a
space for the `T` or a number comes back different or NULL. NULL passes where the column is
nullable. The database's other instants stay integer milliseconds.

Each form sorts in time order as text, so a query compares a series' starts with `=`, `>=` or `>`.
A series' starts are all of one kind (days for an all-day series, instants for a timed one), and no
query compares a day with an instant: the "This and following" writes (`isThisOrFollowing` in
`core/events/service.ts`) also check the text's length, so a start of the other kind, which a series
that changed kind can leave behind until `followSeries` drops it, is never ordered against one.

- `notes` and `tasks` have `linkedEventOriginalStart`, set exactly when `linkedEventId` is (CHECK
  `linked_event_original_start`). The foreign key's `ON DELETE SET NULL` would null only the id and
  fail the check, so a delete clears the links to the event first (`clearRefs`), and sync and
  disconnect keep an event something links to (`isLinked`, which counts an override as linked
  through its series and original start). A calendar goes only once it is empty.
- Notes: one note per instance, a unique index on `(linkedEventId, linkedEventOriginalStart)`.
  Tasks: an index on the same pair of columns, for an instance's tasks.
- `events.originalStartAt` is set on every event but a series (CHECK `instance_start`): a one-off's
  original start, or an override's place in its series (CHECK `series_original_start`). An override
  that leaves its series keeps it, which then identifies the one-off.
- `event_exceptions` (`seriesId`, the start) and `external_event_exceptions` (`sourceId`,
  `seriesExternalId`, the start) are keyed by a composite primary key over the start.
- `occurrence_mentions` (`mentionedInId`, `eventId`, and the start) holds mentions of one
  occurrence. `mentions` keeps its own key, `(mentionedInId, targetId)`: only an event link has a
  start, and a nullable key column would let SQLite store a mention twice.
- "A series' original start identifies one of its occurrences" can't be a CHECK (it depends on the rule): core
  enforces it in `normalize`.

Migrations 0030–0032 added the link columns and constraints, and 0033–0035 `occurrence_mentions` and
`mentions.mentioned_in_id` (renamed from `source_id`: "source" is sync's word for an external
source). Each was split as CLAUDE.md sets out; their own comments say why.

Migrations 0044–0049 made the original starts text and all-day events' ones days, split as
CLAUDE.md sets out (add, data, constrain), with the constrain step in three parts:

- 0044 (generated) adds a text column beside each integer one (`…_text`), and drops the tasks index
  a rebuild writes wrongly.
- 0045 (data) fills it: an all-day event's occurrence's day, `date(x / 1000, 'unixepoch', 'localtime')` as
  0041 did, read in the zone the app runs in (the one it was written in unless the system zone
  changed since); a timed one's instant, `strftime('%Y-%m-%dT%H:%M:%fZ', x / 1000.0, 'unixepoch')`,
  which writes exactly what `toISOString` does for the same ms. Where two rows of one key come to
  hold the same day (one day written in two zones), a note keeps the first by rowid as the day and
  the other as its instant, identifying no occurrence, and a duplicate cancellation or mention,
  which identifies what the first does, is deleted. A parked cancellation whose series hasn't arrived can't say
  whether the series is all-day: it is taken for a day when it falls on a local midnight.
- 0046 (generated) drops the integer columns, rebuilding the six tables with the text columns
  unconstrained; 0047 (generated) renames each text column to the old name; 0048 (generated) adds
  the keys, CHECKs and indexes on them; 0049 adds the tasks index back. drizzle-kit writes a plain
  `RENAME COLUMN` only for a column no key, CHECK or index refers to, and otherwise rebuilds the table
  copying from the new name, which the old table doesn't have; hence the rename on its own, between
  the drop and the constraints.

## Writes that set an original start

- `EventService.createEvent` sets a one-off's `originalStartAt` to its start; `updateEvent` never
  moves it. `SyncWriter` sets a synced one-off's on insert and leaves it alone on update.
- **An event that gains a rule** (`updateEvent` with a rule, or a synced event that became a series):
  its instance becomes the series' first occurrence (`firstOccurrenceStart`: its start, or the first
  the rule makes after it). If that isn't its original start, its refs move there, and its
  `originalStartAt` is cleared, as a series has none. An override can't gain a rule.
- **An event that loses its rule** becomes a one-off named by its start (see below for its other
  occurrences).
- **A "This and following" edit that ends the rule** makes the part from the occurrence a one-off
  named by that occurrence's original start, and its links move to it.

## Keeping refs on their occurrence

A ref names an instance by its event and original start, so most edits leave it alone: moving a
one-off, editing or moving one occurrence ("This event"), and Google sending an override all keep
both. What changes a ref is a write that gives the instance to another event, or moves where the rule
puts it. Each moves the refs in its own transaction, from `EventService` or `SyncWriter`.

**The rule:** an event or occurrence deleted in DevBrain, in any way, takes its links with it, as a
deleted one-off always has. One that sync removes (Google cancelled or deleted it, a full pass didn't
list it, its calendar was unticked) keeps them, with a `removed` link: the user didn't delete it, and
it may come back. A write that moves an occurrence moves its links.

| What happens                                                      | Refs to the instance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A one-off moves; one occurrence is edited or moved ("This event") | Unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Google sends an override (`upsertEvents`)                         | Unchanged: it names the series and the original start the ref already holds.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Sync adopts a row that arrived before its series (`adoptSeries`)  | Moved from the row and its start to the series and the same start.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| An event gains a rule                                             | See "Writes that set an original start".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A series loses its rule ("All events", or in Google)              | It is its first occurrence now: refs to that occurrence stay, moved to the event's start when the rule had skipped it. Locally, that occurrence's override goes, and the other occurrences are removed as for a "This and following" delete from the second. In Google, refs to its other occurrences are kept: an override keeps its row, out of the series, with its refs moved onto it; a ref to one without stays on the former series, where `resolve` finds the event as it is now.                                                 |
| "This event" delete                                               | Cleared (`clearRef`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Google cancels it, or sync removes the event                      | Kept, and shown cancelled (see "Renderer"). A removal can be undone (a calendar ticked again, a restored event); an unlink can't.                                                                                                                                                                                                                                                                                                                                                                                                         |
| "This and following" split                                        | Moved to the new series, their starts shifted as the occurrence moved (`shiftOf`, `shiftRefs`); its overrides and cancellations go with them only where their starts are still ones it has ("Overrides follow their series"). At the first occurrence the series itself is updated, as for "All events" (`followLinks`). A split to a one-off is the occurrence at the split: its refs move to it, its override goes, and the later occurrences are removed as below. In Google, the same, found from the split's shape (`followSplits`). |
| "This and following" delete, or the whole series deleted          | Cleared, with or without an override (`removeOccurrences`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Sync removes the series, or the account is disconnected           | Kept: an event a note or task links to is kept, and these refs name the series.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The series' time or repeat changes ("All events", or in Google)   | Kept on the meetings the series still has; one whose meeting is gone moves with the series' start when that lands on a new meeting, else stays, shown no longer in the series (`followLinks`, and `followSeriesChange` in sync); see "Overrides follow their series" and "A synced series changing in Google".                                                                                                                                                                                                                            |

`moveRefs` moves a note only onto an instance that has none (an instance has one note): one that
would meet another stays where it was, where `resolve` still finds what it names, so no write drops a
ref. Only a restored series adopting a row whose occurrence already has a note can meet this.

Tested in `core/tests/events/occurrences.test.ts` and `core/tests/sync/event-writer.test.ts`.

### Change events

A write that moves or clears links reports them itself, as a deleted task reports the notes it
unlinked. The notes and tasks are named by id, and the renderer refetches notes and tasks for them.

- **Local writes:** `EventService` sends `{ type: 'links_changed', noteIds, taskIds }` once the write
  has committed, after its other changes (`deleted`, `updated`). The `ChangeTracker` maps it to
  `note` and `task` (`entitiesOfEventChange`), each only when it has ids.
- **Sync writes:** the page's summary lists what it changed; the writer adds `NOTE` and `TASK` to
  `changed` when it moves a link.
- **A calendar read that fetches older history** announces only `events_fetched`, mapped to `event`.
  The note and task lists read `event` too, so they refetch with it.
- `TaskService` and the notes' commands send nothing for a moved link: they didn't write the rows, and
  nothing they keep in step (search, mentions) reads a link.
- Mentions don't move (see "Mentions are static"), so nothing is announced for them.

## Note and task links

- Creating and updating a note or a task (`core/notes`, `TaskService`) takes a ref (`linkedEventId`, and
  `linkedEventOriginalStart` for a series) and stores it normalized, in the write's transaction, so
  the occurrence can't get an override or be cancelled in between. `notes.list` and `tasks.list`
  filter by a ref, normalized as it is stored.
- A Google series is linked like a local one: a link doesn't edit the event.
- Every task carries its own link, a subtask included. A local subtask made without one takes its
  parent's where the `tasks.subtaskInheritanceRules.link` setting says so (as a task made a subtask does,
  where it has none), and it is the subtask's own from then on: re-linking a task (Link to, Move
  here) changes that task alone.
- The shared types (`Note`, `Task`, a note mention's source) carry `linkedEventOriginalStart`, and a
  note's or task's `link` summary (`eventLinkSummaries`, `core/shared/summaries.ts`) names the
  instance: an override's id, title and start when it has one, else the series at the occurrence,
  with `originalStart` and `cancelled`.

## Mentions

**The link.** A link in a note or a description names an occurrence by a third path segment, its
original start in basic ISO form, as Google identifies an occurrence: a timed one's instant in UTC,
`[Mitchell / Jesse 1:1](devbrain://event/evt_1on1/20260616T143000Z)`, an all-day one's day,
`[Offsite](devbrain://event/evt_offsite/20260605)` (iCalendar's `VALUE=DATE`). With no segment it
links the event: a one-off, or (written before links identified occurrences) a whole series.
`entityLinkTokenizer` reads the segment (`src/common/entity-links.ts`) and
`entityUrl(type, id, originalStart)` writes it, `formatLinkStart` and `parseLinkStart` converting. A
segment that isn't the basic form of a real day or instant, or one on a task's, project's or note's
link, leaves it an ordinary link. The editor's entity link holds it as `originalStart` and writes it
back byte for byte; `docs/editor.md` and `markdown.test.ts` cover the round trip. A link to an
all-day occurrence written before days had their own form holds an instant (see "All-day
occurrences").

**What a mention stores** (`normalizeMention`, `core/mentions/rows.ts`): a link with a start to a
series is an `occurrence_mentions` row; an override named by its own id (an older link, or one
picked from search) is its occurrence; a one-off is a `mentions` row, with or without its own start;
a series named whole is a `mentions` row. A one-off with a start it doesn't have is kept as an
occurrence, naming an instance that is gone. A link to an event that doesn't exist is kept, as a link
to a deleted task is. An event's description mentioning its own occurrences is left out.

**Only occurrences are mentioned.** "@" offers a repeating event only as its meetings: the series
itself is never shown in the app. A series link written before still reads, and opens on
`occurrenceToOpen`'s occurrence.

**The mention menu** lists each repeating event it finds as its next occurrence (today's counted) and
the one before, each a row of its own: the series' title, and the occurrence's day on the right
("Tue, Jun 23"), as a link picker draws it. When it has none around now, it offers the one
a picker links (`occurrenceToLink`). They are picked from the meetings search gives the series
(`meetingsToMention`, `shared/lib/calendar/link-occurrences.ts`; see "Search"), so an override is
offered at its own time and a cancelled occurrence not at all.

**The pill** (`WorkspaceEntityPill`): a link with a start reads `events.getInstance` by the series
and start and is drawn as task and note pills draw one: "Mitchell / Jesse 1:1" with "Jun 16" a step quieter
after it, dimmed with its title struck through once it is no longer on the calendar. A click opens that occurrence.

**Mentioned in** (`mentions.list` with `originalStart`; `mentioningIds` in `core/mentions/queries.ts`): on an
occurrence, what mentions it and what mentions its series whole, each source once; on anything else,
what mentions it. The event sheet reads it by the sheet's ref, so an override's sheet lists its
occurrence's mentions. A series as a source (an event whose description mentions the item) carries
`occurrenceToOpen`'s occurrence, picked when the list is read, so its row opens on that occurrence's
day; giving the renderer each series' rule, exdates and overrides instead would put a calendar's read
model in every mention.

## Mentions are static

A mention is the user's text, read as written, and nothing rewrites it: no event write moves a
mention or changes the link in a note's file or a description. Its rows are rebuilt from the text on
every save. Moving the rows alone would last until the next save read the old link back, so moving a
mention means rewriting the text: in the event write's transaction for descriptions, and after it for
note files (file I/O, outside the transaction, racing the note's own unsaved edits). That was built
and taken out for being complicated and easy to get wrong for what it gives.

So a mention keeps the instance it was written with, and when that instance is no longer one its
event has, `instanceOf` shows it cancelled:

- a "This event" delete;
- a "This and following" delete, or a split: the old series ends before the start. After a split a
  mention of a later occurrence names the old series, so it shows cancelled and the new series'
  occurrence doesn't list it; the user can mention it again from "@".

A start a series' rule no longer makes, with no override there, is no longer one it has either:
its time changed ("All events", or in Google: its occurrences and their links move, but not a
mention of the old start), or its rule did. So is a start other than its first of a series that
stopped repeating, now a one-off named by that first start. Nobody cancelled it, so `instanceOf` marks it
`notInSeries` as well as cancelled: it is dimmed and read-only the same way, but its pill's
title is not struck through (its `aria-label` says "unscheduled") and its sheet says "This meeting is unscheduled: the event's time or repeat
changed." (`EventSheet` asks core about a start the rule doesn't make, as it does about one in
`exdates`). A link to an override's own id whose row a write deletes names
nothing and is drawn as missing, as a deleted task's link is. Note and task links (Add a note, Link
to) still move with their occurrence: those are DevBrain's, not the user's text. Rewriting a mention
when its occurrence moves can come later, if static links prove a problem in use.

## Search

- **A series is one result of `search.search`, carrying its meetings.** With `withMeetings`, a
  series' result has `meetings`: the original start and the time now of each occurrence of the last
  week and the next four, in time order. Core chooses those days (`meetingRange`,
  `src/common/occurrences.ts`, around the time of the search), so every caller is offered the same
  meetings, and expands them (`core/search`, over `core/events/meetings.ts` and the calendar's own
  `occurrencesBetween`): an override at its new time, a cancelled occurrence not at all, and an
  override that is a result of its own (next point) not under its series too. They are attached to
  the one result rather than being results themselves: a daily series has 35 in those weeks, which
  would use up the limit. So the limit and the counts still count a series once. A search that
  doesn't ask has no `meetings`.
- **Each caller picks which to show.** ⌘K and "@" show the next (today's counted) and the one before
  (`meetingsAround`), ⌘K's each a row with its day and time that opens that occurrence; the pickers
  show them all (see "Link pickers"). With none around now, ⌘K shows one row, opening as decision 5
  says, and the others the one `occurrenceToLink` picks.
- **Every calendar's events are found and expanded,** a hidden one's too. Only the list a picker
  shows while nothing is typed keeps to the visible calendars.
- **An override is a result of its own only while its title or description differs from its
  series'** ("1:1 – performance review"); otherwise the series' result stands for it.
- **An occurrence without an override isn't indexed**: it would be the same text as its series, and a
  weekly series would fill the results.
- **An occurrence's note and tasks are found by what is in them**, and name their occurrence on the
  right of the result, as their pill does (`occurrenceOfResult`, `features/search/lib/results.ts`).

Search decides which events have an entry with one rule, `searchableEvents`
(`core/search/entries.ts`): every event but an override whose title and description (none counting
as empty) are its series'. `indexEvents` looks again at the overrides of every series it is given, as
stored, so renaming a series brings an override that kept the old title into search, and drops one
that now matches. `EventService`'s changes (through `Workspace`), `SyncWriter`'s pages and `rebuildSearch`
all go through it.

## Link pickers

Choosing what a task or note is for is choosing an occurrence, by when it is.

- With nothing typed, a task's Link to › and a note's Link list the **occurrences** of the last week
  and the next four (`useEventLinkRows`, `EventLinkGroup`), from `events.listMeetings`: the events
  `listForCalendar` reads for the same days as a search's meetings (`meetingRange`), each with its
  meetings then, expanded by the same code. An override is an event of its own here, so it is listed at its own time and with its
  own title, and a cancelled occurrence not at all. Each row shows its day on the right ("Tue, Jun
  23"), as the menu item's `meta`.
- Typing searches. A series search finds is shown as its `meetings` (`foundRows`): the
  one `occurrenceToLink` picks first, so Enter links it, then the others in time order. An override
  search finds on its own (its title or description differs) is only its own row. A series with
  none around now is one row, shown with the day of the occurrence a pick links.
- A note's Link leaves out the occurrences and tasks that have a note already, as each takes one.
  Core leaves out what is one item, before its limit, so the hidden ones don't use up the rows
  asked for: search's `exclude: { linkedFrom: ['note'] }` (tasks, one-offs and overrides found on their own) and
  `tasks.list`'s `hasTaskNote: false`. A series is one result for all its
  occurrences, so the same option drops those taken from its `meetings`, and `excludedMeetings` says
  what it dropped: `inRange`, whether any was around now, and `originalStarts`, every one taken at
  any date. A series whose meetings around now are all taken (`meetings` empty, `inRange` true) is
  not offered, where one with none around now is offered as the occurrence `occurrenceToLink` picks,
  unless that one is taken. `events.listMeetings` takes the same `exclude.linkedFrom`. ⌘K, "@" and a
  task's Link to exclude nothing and find everything. `events.listMeetings` has its own entry in
  `ENTITIES_READ_BY_ROUTE`: it reads notes only when it excludes by them, so a note's save refetches
  neither the calendar nor the list a task page keeps loaded. One whose note is in the trash is offered: linking a note there, or Add a note,
  takes the trashed one's place, which stays in the trash as a plain note (`claimLink`). One that gets a
  note while the menu is open is refused (`AlreadyHasNoteError`), and the toast says why. A
  task's Link to leaves nothing out, as an occurrence or a note takes any number of tasks.
- The event sheet's Link (an existing note) lists only notes linked to nothing, and a note's Link
  existing task only tasks linked to nothing: picking one that has a link would take it from
  there. Core filters these too (search's `exclude.linksTo`).
- Every pick sends the full ref (`EventLink`: an override as its series and original start, a one-off
  with its own).

## Which occurrence

Three rules in `src/common/occurrences.ts` pick an occurrence when nothing names one. Each passes over
a cancelled occurrence and counts an override by its original start: a series' read model carries
`overrideStarts` (the original starts of its overrides still on the calendar) beside `exdates`, and
`exdates` less those is what was cancelled (`cancelledStarts`). An override sync removed counts as
cancelled.

- **`occurrenceToOpen`**: where a series opens without an occurrence (a search result, Recents,
  Favorites, an editor link to a whole series, a series as a Mentioned in source): its next
  occurrence, counting one in progress, or its last once it has ended. It is computed where the link
  is made (`eventEntityRef`, and `EventSheet` for a series URL without `originalStart`), at the time
  of the click; core uses it only for a series that is a Mentioned in source.
- **`occurrenceToLink`**: what picking a series links: its occurrence today, else the latest before
  today, else the next. So nothing sends a series without a start.
- **`occurrenceBefore`**: the latest earlier occurrence not cancelled, whose open tasks an occurrence
  still to come offers (decision 3).

## Renderer

- **The sheet's ref** (`eventRefOf`, `features/calendar/lib/occurrence.ts`): `{ eventId }` for a
  one-off or an override (core fills in the start), `{ eventId: seriesId, originalStart }` for an
  expanded occurrence. `EventNoteSection` and `EventLinkedTasks` read and link by it, so an
  occurrence shows only its own note and tasks.
- **`NoteSheet` and `EventStrip`** read the note's own ref with `events.getInstance`. The strip
  names that occurrence however the note was opened, and "‹ Event" opens it: an override by its id,
  any other occurrence as its series and `originalStart`. A note takes no `originalStart` in its
  URL.
- **Pills and rows.** A note's or task's `link` summary names the instance; the task and note pages'
  pills read `events.getInstance` and summarise it the same way (`instanceSummary`), and a row's
  hover card reads the same instance. `EntityPill` draws an occurrence as "Mitchell / Jesse 1:1"
  with "Jun 16" 6px after it in regular `subtle-foreground`, as `SyncedBadge` draws a key. ⌘K names a result's occurrence on the right of its row: the event's
  bar, then "Mitchell / Jesse 1:1, Jun 16". `EntityRef` (`shared/lib/entities.ts`) takes `originalStart` and `cancelled`, so a pill
  opens with `date`, `sheet` and `originalStart`.
- **A link to an event no longer on the calendar** (its link `removed`, or an occurrence its series
  cancelled) is drawn dimmed with its title struck through (its `aria-label` says "cancelled"), and opens the event in the sheet with no `date`,
  read-only, with "This meeting was cancelled." in place of Add a note and Add a task. A note or
  tasks linked to it before are still listed under that line.
- **The grid marks only the occurrence shown** (`CalendarView`'s `selectedStart`, from
  `useSelectedOccurrence`), never the whole series. The series and the URL's `originalStart` are read
  with `events.getInstance`: an override is drawn from its own row at its new time, so that row is
  marked, and `selectedStart` only narrows occurrences drawn from the rule. A series named without a
  start marks the occurrence its sheet opens on.
- **An occurrence the series passes over** (its start in `exdates`), opened by series and start, is
  its override when it has one, else cancelled.
- **The carried line** (`EventCarriedTasks`, drawn by `CarriedTasksLine`): under an occurrence's
  Linked tasks, on an occurrence still to come that isn't cancelled. Its tasks are those of
  `occurrenceBefore`'s occurrence not started or in progress (`tasks.list` by ref, `excludeClosed`).
  The day is where that occurrence is now and opens it. Move here links each to this occurrence
  (one `tasks.updateLinks` per task; a task that fails shows the error toast and stays). A
  subtask linked to that occurrence is counted and moved as any task is: its link is its own.
- `Screens/Meeting series` in Storybook draws the sheet from the built components.

## Overrides follow their series

A local series treats its overrides and cancellations as Google Calendar treats a series' exceptions
(checked against its API, Dec 2026; see "A synced series changing in Google"), so an edit does the
same to a local and a synced series. Before, an override copied all its series' fields once and kept
them: an "All events" edit of a local series skipped every override, and a change to the series'
time or repeat left its rows, cancellations and links at starts the rule no longer made (an edited
meeting on a week a new repeat skips was still drawn).

**The rule.** After an "All events" edit of a series that goes on repeating (`updateEvent`), or a
"This and following" edit for the series from the occurrence (`updateFollowingOccurrences`),
`followSeries` keeps each override and cancellation whose original start the series (as written)
still has, and drops the others: an override's row is deleted, a cancellation forgotten.

| "All events" changes                                   | Its overrides and cancellations                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Its time or weekday (a weekly 1:1 from 10:30 to 11:00) | All dropped: no old start is left; a deleted meeting is back                      |
| Its repeat (weekly to every other week)                | Kept on the dates the new repeat has, dropped on the others                       |
| Its start along the same days (a week later)           | Kept, but those before the new start                                              |
| Its zone, the times staying the same                   | All kept                                                                          |
| Its end (UNTIL or COUNT)                               | Kept up to the new end                                                            |
| Its title, location, length or any other field         | All kept, each taking the new value over its own; a new length from its own start |

An override is still a whole row, every field filled in, so every read (the calendar, `resolve`,
summaries, `searchableEvents`) reads it as before; nothing records what it changed. The edit's fields
are written to every override kept (`followedFields`), over its own: renaming a series renames a
meeting that had a title of its own, as Google does. Fields the edit doesn't give stay as each has
them, a moved meeting's start among them. When the edit gives a timing, each kept override takes the
series' length from its own start (`lengthFrom`; in days, all-day). "This and following" keeps the
later ones in the new series by the same rule: a rename keeps them all, under the new series;
moving the meetings to another time or day drops them. That holds for a move by a whole repeat too (a daily
series a day later, a weekly one a week): every old start is still a start of the new series, but
of the meeting before, so `followSeries` is told which starts the move left in place (`stays`)
and keeps only those.

**Links.** The note and task links to a dropped override name its series and original start, so
they stay (one that named the row moves to its occurrence). After the edit (`followLinks`, as
`SyncWriter` does for a synced series), a link to a start the series still has stays. One to a
start it no longer has moves with the series' start (`movedStarts`, `shiftOf`, `shiftRefs`) when
the moved start is one it has and didn't have before: moving a weekly 1:1 from 10:30 to 11:00 keeps
each note and task on its meeting, now at 11:00. The others stay, and show as unscheduled: the
meetings a new repeat skips, and a first meeting the series' start moved past. A "This and following"
edit moves the links from the occurrence on to the new series, shifted as the occurrence moved,
as before.

`deleted` is sent for the overrides dropped, `updated` for the series and each override kept, and
`links_changed` for the links moved. A mention isn't rewritten (see "Mentions are static"), so one
written before names the old start, which the series may no longer have: it shows as unscheduled.

Search needs nothing new: a series' new title reaches its overrides, so they match it and stay out of
the index (`searchableEvents`), and one renamed again on its own is a result of its own.

## A synced series changing in Google

Checked against the live API and Google's web app (Dec 2026; the recorded responses are in
`core/tests/integrations/fixtures/google-calendar/recorded`). Whatever changes, Google treats a
series' exceptions (its overrides and cancelled occurrences) by one rule: **each one whose original
start the series still has is kept, and the others are discarded**. Then an "All events" change to
a field (title, location, length) is written to every kept override, over its own value; its
other fields, and a moved override's start, stay as they were.

| Change in Google                                                        | Its exceptions                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Its time or weekday (a weekly 1:1 from 10:30 to 11:00)                  | **All discarded**: no old start is left; every occurrence is the series' own again, a deleted one back                                                                                                                                                       |
| Its repeat (weekly to every other week)                                 | Kept on the dates the new repeat has, discarded on the others                                                                                                                                                                                                |
| Its repeat, keeping every old date (Tuesdays to Tuesdays and Thursdays) | All kept                                                                                                                                                                                                                                                     |
| Its start, along the same days (a week later or earlier)                | Kept, but those before the new start                                                                                                                                                                                                                         |
| Its zone, the times staying the same                                    | All kept                                                                                                                                                                                                                                                     |
| Its end only (UNTIL or COUNT)                                           | Kept up to the new end; those past it discarded                                                                                                                                                                                                              |
| Its length, title or location                                           | All kept, each taking the new value                                                                                                                                                                                                                          |
| Its repeat dropped ("Does not repeat")                                  | **All discarded**: the event is its first occurrence                                                                                                                                                                                                         |
| A split ("This and following")                                          | The old series ends before it and keeps its earlier exceptions; the later ones go to the new series by the same rule: kept, re-parented under their own ids, when the split keeps their times (a rename), discarded when it moves them (another time or day) |

A discarded exception comes back cancelled under its old id (`…_20261215T153000Z`) without
`recurringEventId` or `originalStartTime`, which the mapper passes on as a cancelled event id, and
nothing arrives under new starts. A kept one is sent again with both. An occurrence the user deleted
always comes with both. A split's new series has an id of its own: Google's web app made it from the
old one (`…_R20261228`) for a split that kept the times, and gave an unrelated one to one that moved
them, so sync never reads it: ids are the provider's own and opaque. Both halves of a split carry
the same `updated` time. All-day series follow the same rules; the old half of an all-day split ends
with `UNTIL` set to the day before.

What `SyncWriter` does, in the page's transaction:

1. **A discarded override goes** (`discardOverrides`): a cancelled id that is an override's is
   deleted, linked or not. The links to it name its series and original start, so they stay, and
   name that occurrence as the series has it now instead of a cancelled copy.
2. **A series that still repeats changed** (`followSeriesChange`): its cancellations at starts it no
   longer has go. A note or task linked to such a start moves with the series' start
   (`movedStarts`, `shiftOf`, `shiftRefs`) when the moved start is one it has and didn't have
   before: a note on Dec 15 at 10:30 is on Dec 15 at 11:00, which the 11:00 meeting's sheet shows.
   One linked to a start it still has stays put, as does one whose moved start was already another
   meeting (its start moved a week on): it shows as unscheduled. A rule it can't read is taken to
   keep every start.
3. **A series that stopped repeating** (`followRuleDropped`): its cancellations go, the links to its
   first occurrence move to its start, and the others stay, naming starts the event no longer
   has: they show as unscheduled.
4. **An override moved to another series** (`followMovedOverride`): an override whose series
   (its `recurringEventExternalId`) is now another takes the links to its occurrence with it, to
   the new series, or to its own row until that series arrives (`adoptSeries` then moves them on).
   This needs only the ids to be equal, not to have any form.
5. **A series split in two** (`followSplits`), told from its shape, since nothing documented says
   so. On one calendar, the old series was cut short (only its end changed), and the new series'
   first occurrence is after the old one's last and before the start after the first one the old
   rule would make past its end (`startsAfterEnd`): a weekly 1:1 last held on Wednesday Dec 16 and
   split from Wednesday Dec 23 may start the new series on Tuesday Dec 22, at another time on
   Dec 23, or on Thursday Dec 24, but not on Dec 30 or after. And either an
   override moved from the old series to the new one, or the two were last changed (the
   provider's `updated`) within 10 minutes of each other. The note and task links to the old
   series' occurrences from that start on move to the new one, shifted as the split moved the
   occurrence. The cut and the new series may arrive in either order, on different pages or runs
   (an app that splits a series makes two requests): whichever comes second finds the other. A
   pair is left alone when either side could pair with another stored series too, as when one
   series is ended and another split in the same sitting (`series-shortened-*.json` recorded one),
   unless an override moved between the two. Without this the links would name the old series,
   ended before them, and show cancelled.

`links_changed` is reported as `NOTE` and `TASK` in the page's summary. A mention of a start the
series no longer has shows as unscheduled, as for a local series.

Not recognised: a split whose new series starts a full repeat or more after the meeting it was split
from, or whose halves change more than 10 minutes apart with no override between them, or that
could pair with another series ended or split in the same sitting. Its links stay on the
old series, shown cancelled, and can be linked again from the meeting.

**Other calendars.** Steps 1, 4 and 5 rest only on what every calendar has: a series, its
overrides named by series and original start, and when each was last changed. Steps 2 and 3 follow
Google's rule for what a changed series keeps, which `SyncWriter` assumes for every calendar it
syncs today; a calendar that keeps more needs its provider to say so (docs/follow-ups.md). A
provider reports a cancelled occurrence as a cancelled instance, with its series and original
start, and an override it dropped with its series' change as a cancelled id (`CalendarEventPage` in
`core/integrations/providers/provider.ts`).

## Tests

- Core: `tests/events/occurrences.test.ts` for each row of "Keeping refs on their occurrence";
  `tests/events/refs.test.ts` for `normalize`, `resolve` and `instanceOf`; the sync writer's tests
  for the override, the adopted row, a synced one-off's original start and an event that became a
  series; `tests/notes/occurrence-links.test.ts` and `tests/tasks/occurrence-links.test.ts` for the
  links, their filters and subtasks; search through `Workspace` and the sync writer's pages.
- Mentions: the tokenizer and round trip (`src/common/tests/entity-links.test.ts`,
  `markdown.test.ts`); extraction and the tables (`tests/mentions/extract.test.ts`,
  `tests/mentions/occurrences.test.ts`); each write under "Mentions are static"; the "@" menu
  (`rich-text-editor.test.ts`, `tests/shared/mention-occurrences.test.ts`).
- Migrations: `tests/db/migrations.test.ts`, 0030–0032, 0033–0035 and 0044–0049.
- All-day occurrences across a zone change (`tests/events/all-day-zones.test.ts`: west, east and
  across the date line; showing, editing again, deleting, a split, links and their filters,
  mentions with a link written before, a synced series and a parked cancellation, the range read,
  and the key refusing a day twice), the helpers and the text form
  (`src/common/tests/original-starts.test.ts`), the link's day form (`entity-links.test.ts`,
  `markdown.test.ts`), each renderer place that gives or shows one
  (`tests/shared/calendar/all-day-original-starts.test.ts`), the sheet and grid
  (`tests/routing/calendar.test.ts`, "one day of an all-day repeating event") and a pill
  (`tests/routing/note-page.test.ts`).
- Renderer: the sheet's ref (`occurrence-scope.test.ts`); the sheet showing only its occurrence's
  note and tasks, a series opening on its next occurrence, an override, a cancelled occurrence,
  Mentioned in and the carried line (`tests/routing/calendar.test.ts`); the pill naming, opening and
  cancelled (`tests/routing/note-page.test.ts`, `entity-pill-occurrence.test.ts`); `entityLink` and
  `eventEntityRef` (`tests/shared/helpers.test.ts`); the pickers (`pickers.test.ts`); a result's
  occurrence (`results.test.ts`).

## Website

`website/src/content/docs/docs/calendar.mdx` says each meeting of a repeating event has its own note
and tasks, what Add a note does, Move here, and the sheet's Mentioned in. The search docs say a
repeating event is listed as its next meeting and the one before; the tasks and notes docs say Link to
lists meetings; the notes docs say "@" offers a repeating event as its meetings, what a meeting's
link shows and does, and how it is written in the file.

## History

Built in #290 (refs, schema, links), #291 (keeping refs on their occurrence), #292 (the renderer),
#293 (pickers, search, the carried line), #294 (the glossary's terms), #296 (mentions of an
occurrence) and #297 (overrides follow their series). All-day occurrences were identified by day
after, their original starts stored as text (migrations 0044–0049), in place of #321, which
identified them by UTC midnight of their date.
