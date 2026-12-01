# Occurrences of a repeating event

**Status: every step of "Order" is built (1–7).** Step 1 (PR #290): `EventRef`,
`core/events/refs.ts`, the schema, original starts, an event that gains or loses a rule, and note
and task links. Step 2 (PR #291): every row of "Keeping refs on their occurrence" but the series' time
changing, and the change events for what they move. Step 3 (PR #292): the renderer links, reads and
shows notes and tasks by the occurrence's ref; "Renderer" says what was built and where it differs
from the plan. Steps 4–6: the link pickers list occurrences, search finds a series once, and an occurrence
still to come offers the tasks open from the one before; "Link pickers", "Search" and "Renderer"
say what was built. Step 7: a note, or a task's or event's description, can mention one
occurrence; "Mentions" and "Keeping mentions on their occurrence" say what was built and where it
differs from the plan. `Screens/Meeting series` in Storybook draws the sheet from the built
components.

**Terms.** `docs/calendar/glossary.md` defines the words used for events: an occurrence, an
override, a series. The UI says "meeting" for an occurrence.

A note or a task linked to a repeating event belongs to one occurrence of it: last Tuesday's 1:1, not
"the 1:1". The series itself has no note or tasks of its own. This note says how DevBrain names an
occurrence, what points at one, and what each part of the app does with them.

## What happens today

Events are stored as calendars exchange them (RFC 5545, and what Google sends): a series is one
row with a rule, an occurrence has a row only once something about it changes (`seriesId`,
`originalStartAt`), and cancelled occurrences are starts in `event_exceptions`. An occurrence nobody has
edited has no row: the calendar expands the rule, and opening one shows the series with
the start that was clicked (`seriesOccurrenceOf` in `features/calendar/lib/occurrence.ts`).

The rest of DevBrain refers to an event by its row, so an occurrence can be referred to only once it
has been edited:

- **Note and task links** (`linkedEventId`): Add a note and Link in the event sheet use `event.id`
  (`sheets/EventNoteSection.tsx`, `sheets/EventLinkedTasks.tsx`), which for an unedited occurrence is
  the series. Every unedited occurrence shows the same note, and as `notes.linkedEventId` is unique,
  none can have one of its own. The note sheet names the occurrence it was opened from (the URL's
  `occurrence`, since renamed `originalStart`), so one shared note looks like each occurrence's own.
- **Mentions** (`devbrain://event/evt_…`): a note can name the series, never one occurrence of it.
- **Search** indexes rows: a series is found once, an unedited occurrence not at all, and each edited
  occurrence as a result of its own under the same title. A series' result opens the calendar on its
  first occurrence, which may be months ago (`entityLink` in `shared/lib/entities.ts`).
- **Link pickers** (`TaskLinkPicker`) list the events around now, one per row: a weekly 1:1 shows
  once, dated by its first occurrence.

(This section describes DevBrain before this work; steps 3–5 changed each point.)

What is not wrong is how events are stored. Making a row for every occurrence fails for a series with
no end and for rule changes, and an override copies its series' fields once (`copiedFields`
in `events/service.ts`), so a row made only to point at would stop following the series. Google's
API works the same way: a series and its exceptions, an instance named by its series and its
original start.

## Decisions

1. **Each occurrence has its own note and linked tasks.** "Add a note" on Tuesday's 1:1 makes
   Tuesday's note.
2. **A series has no note or tasks of its own.** A standing agenda is a plain note that mentions
   the event: every occurrence lists what mentions its series under Mentioned in. Two kinds of note on
   one event would make "Add a note" mean different things depending on how the sheet was opened,
   and a task comes out of one occurrence.
3. **No list of a series' occurrences.** The calendar is where they are. An occurrence still to come
   offers the tasks still open from the occurrence before it, in one line under its tasks: "2 still
   open from Jun 16 · Move here". Move here re-links them to this occurrence; the day opens that
   occurrence. The occurrence before is the latest earlier one that was not cancelled.
4. **The event sheet is the one every event has** (Date, Time, Repeats, Meeting, Event note,
   Linked tasks, Mentioned in), for the occurrence it shows.
5. **A series opened without an occurrence** (a search result, a mention of the series, Recents) shows
   its next occurrence, or its last once it has ended.
6. **Search finds things by what is in them.** An unedited occurrence has nothing its siblings don't
   but its date, and the calendar finds things by date. See "Search".
7. **Pickers choose occurrences.** See "Link pickers".
8. **A link names an instance by when it was scheduled, not when it is.** Every note and task link
   is an event and an original start, for a one-off as for an occurrence, and moving the instance
   changes neither. See "Naming an occurrence".

## Naming an occurrence: EventRef

A note or a task links to one instance of an event: a one-off, or one occurrence of a series. It knows
nothing of the series or its other occurrences; the events code is the only part that does.

```ts
// src/common/types/events.ts
interface EventRef {
  eventId: EventId; // a one-off, or a series
  originalStart: Date; // the instance's original start
}
```

**The original start** is when the instance was scheduled, not when it is now. It is the name an
instance has without being stored, so it is the one that works for an occurrence nobody has edited, and
it is how Google names an instance (its series and `originalStartTime`).

- An occurrence of a series: the start the rule gives it. Moving or editing that occurrence gives it a row
  (`seriesId`, `originalStartAt`) and leaves its original start as it was.
- A one-off: the start it was created with, stored in `events.originalStartAt` and never changed
  when the event moves.

A rule makes no start twice, so `(series, start)` names one occurrence, and a one-off has one instance,
so `(event, start)` names it.

**Normal form.** A stored ref names an occurrence by its series, never by its row, and always has a
start. Each instance then has one ref, two refs compare by equality, and an occurrence's ref doesn't
change when it gets a row: `resolve` finds the row.

Core takes a ref in either of two forms and stores it in normal form:

- `{ eventId, originalStart }`: a series and the original start of one of its occurrences, or a one-off and its
  own original start.
- `{ eventId }`, for an event that is an instance itself: a one-off (its original start is filled
  in), or an override (it becomes its series and the row's `originalStartAt`). A series without
  a start is refused.

Three functions in `core/events/refs.ts`:

- **`normalize(ref)`** before a ref is stored. A series and start must be one of its occurrences
  (`isOccurrence`, or a row's `originalStartAt`) and not cancelled. A one-off's start, if given, must
  be its original start. A row becomes its series and original start.
- **`resolve(ref)`** before one is shown: for a series, the override if it has one, found by
  `(seriesId, originalStartAt)`, else the series' fields at that start, as the calendar expands it;
  for a one-off, the event as it is now. It accepts a ref naming a row, as a link in a note's file
  may (see Mentions).
- **`moveRefs(tx, from, to)`**, called by every write that changes which event an instance belongs
  to or where the rule puts it (see "Keeping refs on their occurrence"), rewrites the stored refs that
  point at `from`.

What points at an occurrence, and what at the series:

| What                  | Points at         | Stored as                                                                   |
| --------------------- | ----------------- | --------------------------------------------------------------------------- |
| Note and task links   | an instance       | `linkedEventId` (keeps its foreign key) and `linkedEventOriginalStart`      |
| Mentions              | either, as picked | `targetId` and `targetOriginalStart`, and in the note's file (see Mentions) |
| The event sheet's URL | an occurrence     | `sheet` and `originalStart` (named `occurrence` before step 3)              |
| Favorites, Recents    | the series        | the row, as today                                                           |
| Search                | the series        | the row, as today; see Search                                               |

## Schema

- `notes` and `tasks` get `linkedEventOriginalStart`, set exactly when `linkedEventId` is: CHECK
  `(linked_event_id IS NULL) = (linked_event_original_start IS NULL)`. The foreign key's `ON DELETE SET
NULL` would null only the id and fail the check, so a delete clears the links to the event first
  (`clearRefs`); sync and disconnect keep an event something links to (`isLinked`, which counts a
  override as linked through its series and original start), and a calendar goes only once
  it is empty.
- Notes: `unique(linkedEventId)` becomes `unique(linkedEventId, linkedEventOriginalStart)`: one note per
  instance.
- Tasks: an index on `(linkedEventId, linkedEventOriginalStart)` for an instance's tasks.
- `events.originalStartAt` is set on every event but a series: a one-off's original start, or a
  override's slot in its series. A CHECK says so, beside the existing `series_original_start`:
  an event has a `recurrence_rule` or an `original_start_at`. An override that leaves its series
  keeps it, which then names the one-off.
- `mentions` gets `targetOriginalStart` (nullable: a mention may name a whole series or a one-off), and its
  primary key becomes `(sourceId, targetId, targetOriginalStart)`, so a note can mention a series and one
  of its occurrences.
- "A series' start names one of its occurrences" can't be a CHECK (it depends on the rule): core
  enforces it.

Migrations, as CLAUDE.md sets out (0030–0032): **Add** (generated) adds the `linkedEventOriginalStart`
columns, and **Constrain** (generated) rebuilds `events`, `notes` and `tasks` for the CHECKs and
indexes. There is no data step: DevBrain is unreleased, so a development workspace is seeded again
rather than migrated, and one with a linked note or task, or any one-off event, is refused by the
checks and left as it was.

A rebuild of `tasks` makes drizzle-kit write the expression of `idx_tasks_due_date_nulls_last_id`
as a quoted column name, so Add also drops that index and a last generated migration adds it back
with a plain CREATE INDEX, which it writes correctly: each generated from its own schema, none
edited.

The mentions key (step 7) is 0033–0035: **Add** (generated) adds `target_original_start`; **Data**
(custom) deletes the `mentions` row of `index_builds`, so the workspace rebuilds the index from the
text when it opens (rows written before were keyed by the link's id alone, and a link to an
override's row is stored as its occurrence now); **Constrain** (generated) rebuilds `mentions`
for the key and indexes `(target_id, target_original_start)`. SQLite lets a key's columns be null
and counts each null as distinct, so one row per source and item (or whole series) is
`MentionService`'s to keep: it writes a source's rows deduplicated, and `moveMentions` checks before
it inserts.

## Writes that set an original start

- `EventService.createEvent` sets a one-off's `originalStartAt` to its start; `updateEvent` never
  moves it.
- `SyncWriter` sets a synced one-off's on insert and leaves it alone on update: the provider's
  `originalStartAt` is null for a one-off and would otherwise clear it.
- **An event that gains a rule** (`updateEvent` with a `recurrenceRule`, or a synced event that
  became a series): its instance becomes the series' first occurrence (`firstOccurrenceStart`: its start,
  or the first the rule makes after when it skips that day). If that isn't its original start (it
  moved since it was made), its refs move there (`moveRefs`), and the event's `originalStartAt` is
  cleared, as a series has none. In the same transaction. An override can't gain a rule.
- **An event that loses its rule** becomes a one-off named by its start (see "Keeping refs on
  their occurrence" for its other occurrences).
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

- A link in a note names an occurrence by a third path segment, its original start in basic ISO form
  (letters and digits, as the link's id already allows), as Google names an instance:
  `[Mitchell / Jesse 1:1](devbrain://event/evt_1on1/20260616T143000Z)`. With no third segment it
  names the event, or the whole series: unlike a note or task link, a mention may name a series,
  and a one-off needs no start.
- `entityLinkTokenizer` (`src/common/entity-links.ts`) and the editor's markdown layer read and
  write it. Before changing them, read `docs/editor/markdown-layer-maintenance.md`; the new form
  needs a round trip case in `src/renderer/tests/editor/markdown.test.ts`. An older DevBrain shows
  such a link as an ordinary link.
- The mention menu offers a series and its occurrences around now: "Mitchell / Jesse 1:1", then
  "· Tue, Jun 23", "· Tue, Jun 16".
- The text in a file isn't rewritten when its occurrence gets a row, nor need it be: the ref names the
  series and start, and `resolve` finds the row. Where `moveRefs` moves an occurrence, its `mentions`
  row is moved like any stored ref, and its link in the text is rewritten (see "Keeping mentions on
  their occurrence").
- Mentioned in, on an occurrence, lists what mentions it and what mentions its series.

**Built in step 7.**

- **The link.** `entityLinkTokenizer` reads the third segment (`EntityLinkToken.originalStart`, as
  written) and `entityUrl(type, id, originalStart)` writes it, `formatLinkStart` and
  `parseLinkStart` (`src/common/entity-links.ts`) converting. A segment that isn't the basic form of
  a real instant (`2026-06-16T…`, `20261316T…`), or one on a task's, project's or note's link, leaves
  the link an ordinary link. The editor's entity link holds the segment as `originalStart` (null for
  none) and writes it back byte for byte; the round trip cases are in
  `src/renderer/tests/editor/markdown.test.ts`.
- **What a mention stores** (`normalizeMention`, `core/mentions/targets.ts`): an override, named by
  its own id (a link written before this step, or picked from search), is its series and original
  start; a series is as written (with or without a start); a one-off is the event alone, whether its
  link has its own start or none. A one-off with a start it doesn't have (an occurrence of a series
  that became this one-off) is kept as written, so it names an instance that is gone. A link to an
  event that doesn't exist is kept, as a link to a deleted task is. An event's description mentioning
  its own occurrences is left out, as a source's links to itself are.
- **Mentioned in** (`mentions.list` takes `originalStart`; `mentionsOf`): on an occurrence, what
  mentions it and what mentions its series, each source once; on a series named alone, what mentions
  the series; on a one-off, what mentions it. The event sheet reads it by the sheet's ref
  (`eventRefOf`), so an override's sheet lists its occurrence's mentions too.
- **The mention menu** ("@") follows each repeating event it finds with its next occurrence (today's
  counted) and the one before, under it: "Mitchell / Jesse 1:1", "· Tue, Jun 23", "· Tue, Jun 16".
  They are step 4's occurrences (`occurrencesToPick` over `linkEventsQuery`, moved to
  `shared/lib/calendar/link-occurrences.ts` and `shared/api/events.ts` for the editor's host,
  `occurrencesAround`), so an override is offered at its own time and a cancelled one not at all,
  and only within the pickers' range (the last week, the next four). `MentionMenu` draws an
  occurrence as a row of its own, lined up under its series' title; picking the series links the
  series, picking an occurrence links it. **Differs from the plan:** two occurrences, not a list;
  more would push the other events out of the menu's five.
- **The pill** (`WorkspaceEntityPill`): a link with a start reads `events.getInstance` by the series
  and start and is drawn as the task and note pills draw one (`instanceSummary`, `EntityPill`):
  "Mitchell / Jesse 1:1 · Jun 16", dimmed with "· Cancelled" once it is no longer on the calendar. A
  click opens that occurrence (`entityLink` with `originalStart`). A series link opens on
  `occurrenceToOpen`'s occurrence, as it did since step 3.
- **A series as a Mentioned in source** (an event whose description mentions the item): its row
  opens the calendar on `occurrenceToOpen`'s day, where it opened on the series' first day before.
  Core gives the source what it needs: `MentionService.list` reads each series source with its
  details and sets the source's `originalStart` to `occurrenceToOpen`'s occurrence and `startAt` to
  its slot. **Differs from step 3's rule** of picking at the click: here the occurrence is picked
  when Mentioned in is read, which is again on every mention and event change. Giving the renderer
  the series' rule, exdates and overrides instead would put a calendar's read model in every mention.

## Keeping refs on their occurrence

A ref names an instance by its event and original start, so most edits leave it alone: moving a
one-off, editing or moving one occurrence ("This event", which makes or updates its row), and Google
sending an override all keep the event and the original start. What changes a ref is
a write that gives the instance to another event, or moves where the rule puts it. Each moves the
refs in the same transaction, with `moveRefs`, from `EventService` and `SyncWriter`.

**The rule:** an event or occurrence deleted in DevBrain, in any way, takes its links with it, as a
deleted one-off always has. One sync removes (Google cancelled or deleted it, a full pass didn't
list it, its calendar was unticked) keeps them, hidden with a `removed` link: the user didn't delete
it, and it may come back. A write that moves an occurrence moves its links.

Built in step 2 for every row but the last. Each is in `EventService` (`core/events/service.ts`)
or `SyncWriter`, and tested in `tests/events/occurrences.test.ts` and
`tests/sync/event-writer.test.ts`.

| What happens                                                      | Refs to the instance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A one-off moves; one occurrence is edited or moved ("This event") | Unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Google sends an override (`upsertEvents`)                         | Unchanged: it names the series and the original start the ref already holds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Sync adopts a row that arrived before its series (`adoptSeries`)  | Move from the row and its original start to the series and the same start. **Built.** The writer's comment and `docs/integrations/tech-design.md` say sync moves a ref and never drops one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| An event gains a rule                                             | See "Writes that set an original start".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A series loses its rule ("All events", or in Google)              | It is its first occurrence now: refs to that occurrence stay, moved to its start, the event's `originalStartAt`, when the rule had skipped it. **Built.** Locally, that override goes (the event is that occurrence now), and its other occurrences are removed as for a "This and following" delete from the second: their rows deleted and their refs cleared. In Google, the refs to its other occurrences are kept: an override keeps its row, out of the series, with its refs moved onto it; refs to one with no row stay on the former series, naming its start, where `resolve` finds the event as it is now (Google never sent that occurrence, so no row is made for it). Unlinked rows and cancellations are Google's to send. |
| "This event" delete                                               | Cleared, as deleting a one-off clears what points at it. **Built** (`clearRef`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Google cancels it, or sync removes the event                      | Kept: the user didn't delete it, and a removal can be undone (a calendar ticked again, a restored event), where an unlink can't. The event is hidden, and its note still names it. **Confirmed by a test**; nothing changed. Since step 3 the note's pill shows it as cancelled; see "Renderer".                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| "This and following" split                                        | Move to the new series, their starts shifted as its rows and cancellations are (`shiftOf`). **Built** (`shiftRefs`). At the first occurrence the series itself is updated, and its refs shift in place, in the order that never lands one on a start another still holds. A split to a one-off (null rule) is the occurrence at the split: its refs move to it, its row goes, and the later occurrences are removed as for the delete below.                                                                                                                                                                                                                                                                                              |
| "This and following" delete, or the whole series deleted          | Cleared, with or without a row, as for "This event": deleting an occurrence in DevBrain, in any way, unlinks what points at it. **Built** (`removeOccurrences`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Sync removes the series, or the account is disconnected           | Nothing new: an event a note or task links to is kept, and these refs name the series.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The series' time changes ("All events", or in Google)             | Starts no longer match the rule, as rows and cancellations already don't (`updateEvent` doesn't shift them). Such a ref still opens its series at its date. Fixed with the follow-up below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

`moveRefs` moves a note only onto an instance that has none (an instance has one note): one that
would meet another stays where it was, where `resolve` still finds what it names, so no write
drops a ref. Only a restored series adopting a row whose occurrence already has a note can meet this.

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
- `MentionService`'s rows move with step 7, in the same transaction (`moveMentions`, from
  `moveRefs`): `links_changed` carries them as `mentionMoves`, and the `ChangeTracker` maps them to
  `mention`, and to `task`, `project` and `event` for the descriptions their links were rewritten in.
  A sync page carries them in its summary (`SyncSummary.mentionMoves`), as does an `EventFetcher`
  page (`onChange`, `mentions_moved`). See "Keeping mentions on their occurrence".

## Keeping mentions on their occurrence

A mention's ref is stored twice: as a `mentions` row, and as the link in its source's text, which is
read again on every save of that source. `moveRefs` moves the row with the occurrence as it moves a
note's or task's link, but on its own the next save would read the old link back. After a split
(starts shifted, a new series), a split to a one-off, a series losing its rule (in DevBrain or in
Google), or sync adopting an override, that link would name an occurrence that is no longer there.

**Decision: the link in the text is rewritten to where its occurrence went.** The text is the
source of the mention, so it is made to say what the row says, and every save after keeps it:

- **In the write's transaction** (`moveMentions`, called by `moveRefs`, `core/mentions/targets.ts`):
  the rows that named the occurrence (its series and start, or an override's id that held it) move
  to where it went, as a mention stores it; and the links in a task's, project's or event's
  description are rewritten (`rewriteEventLinks`), as those are rows. A link to an override's own id
  is rewritten too when the write deletes that override (its occurrence lives on as the one-off),
  which the write passes as an alias. Mentioned starts count among a series' linked starts
  (`linkedStarts`), so a split shifts an occurrence only a mention names.
- **Once the write commits**, a note's file is rewritten (`MentionService.rewriteNoteLinks`, through
  `NoteService.rewriteContent`): files are file I/O, so async and outside the transaction. The
  workspace calls it for `EventService`'s `links_changed`, a sync page's summary and an
  `EventFetcher` page. A rewrite is queued behind the note's own saves, reads what the last of them
  wrote, and is announced as `updated` with `rewritten`, which the `ChangeTracker` maps to
  `noteText`, the one change `notes.readContent` reads, so an open editor loads it (a change from
  outside, `docs/editor.md`). A note in the trash is rewritten too.
- **Only the link's URL changes.** Its label is kept as written, and so is everything around it: the
  text is rewritten link by link within its top-level block. A link in code is never rewritten, and a
  block where the same text is also code is left as it was (which is the link can't be told from the
  text). The file stays plain markdown, readable in any app.
- **A deleted occurrence keeps its mentions.** The user wrote them; nothing is dropped from the text.
  `instanceOf` shows the occurrence as cancelled, so the pill is dimmed with "· Cancelled": a "This
  event" delete (as before), a series that ended before the start (a "This and following" delete, or
  the occurrences after a split to a one-off), and a one-off named with a start other than its own
  (a series that lost its rule; Google's keeps such note links too, which now show cancelled as a
  link to a series Google removed does). A start the rule no longer makes while the series goes on
  (its time changed, the follow-up below) still opens the series at its date, as before. A whole
  series deleted leaves its mentions drawn as missing, as a deleted task's are.

Considered and not built: **mapping a stale ref where it went** (`normalize`/`resolve` following a
record of moves). It leaves the file wrong for every other app, the pill must look the record up as
core does, and a series shifted in place (day 1 to day 2, day 2 to day 3) makes the record chain
unless each move is versioned.

Known limits:

- A note open in its editor with an edit waiting for its save when the event write happens: the save
  is written over the rewrite (`docs/editor.md`, "A change from outside while a change is waiting
  for its save loses to that save"), so the old link comes back. The mention then names the old ref,
  shown cancelled or at its old date; nothing is lost from the text.
- A description being edited at the same moment is the same: its autosave writes the old text back.
- A source the mentions index hasn't read yet (a workspace from before mentions, before its rebuild)
  has no rows, so nothing knows to rewrite it.

Tested in `src/main/core/tests/mentions/occurrences.test.ts` (each local write, a save after it, a
trashed note, code, the change), `tests/sync/event-writer.test.ts` (adoption, a Google series losing
its rule) and `tests/mentions/extract.test.ts` (`rewriteEventLinks`).

## Search

Search finds things by what is in them; the calendar finds things by date.

- **A series is one result.** It opens on its next occurrence (decision 5), chosen by `occurrenceToOpen`
  where it is opened (step 3; see "Renderer"), as Recents and Favorites do, so they agree on where
  a series opens.
- **An override is a result of its own only when its title or description differs from its
  series'** ("1:1 – performance review"); otherwise it is left out of the index, and the series'
  result stands for it. This ends today's repeated results.
- **An occurrence's note and tasks are found by what is in them**, and name their occurrence: "1:1 ·
  Jun 16" in the note's pill. Searching "sync retry" finds Jun 16's note, which opens that occurrence.
- Unedited occurrences are not indexed: each would be the same text as its series, and a weekly series
  would fill the results.

**Built in step 5.** `SearchService` decides which events have an entry with one rule,
`searchableEvents` (`core/search/service.ts`): every event but an override whose title and
description (none counting as empty) are its series'. `indexEvents` looks again at the rows of
every series it is given, as stored, so renaming the series brings a row that kept the old title
into search, and drops one that now matches; a row is compared with its series as stored.
`EventService`'s changes (through `Workspace`), `SyncWriter`'s pages and `rebuild` all go through
it. An occurrence's note or task found by search names its occurrence on the right of its result, as
its pill does (`occurrenceOfResult`, `features/search/lib/results.ts`); one linked to a one-off names
nothing there, as before. Where a series opens is still `occurrenceToOpen`, in the renderer (step 3).

## Link pickers

Choosing what a task or note is for is choosing an occurrence, by when it is.

- With nothing typed, the picker lists **occurrences** of the last week and the next four, expanded,
  each with its day: "Mitchell / Jesse 1:1 · Tue, Jun 23".
- Typing searches as today. Picking a series links its occurrence today, or else the latest one before
  today, or else the next.
- The note sheet's Link and Add a note, and the task sheet's Link to ›, all link a ref.

**Built in step 4.** A task's Link to › and a note's Link draw their Events group from the calendar
feature (`useEventLinkRows`, `EventLinkGroup`, `features/calendar/lib/link-occurrences.ts`): the events
`listForCalendar` reads for the range, expanded with `occurrencesBetween` as the calendar draws
them, so an override is listed from that row at its own time and a cancelled one not at
all. Each row shows its day ("Tue, Jun 23") on the right, beside the title, rather than in the
title ("Mitchell / Jesse 1:1 · Tue, Jun 23"), as the menu item's `meta` (plain text, not a
shortcut's tracked keys), in the 320px `xl` picker width that leaves the title room. A series search
finds is one row, shown with the day of the occurrence a pick links. Every pick sends the full ref
(`EventLink`: an override as its series and original start, a one-off with its own), where
before a one-off or a row left the start to core.

Both occurrence rules (`occurrenceToLink`, `occurrenceToOpen`) now count an override:
a series' read model carries `overrideStarts`, the original starts of its rows still on the
calendar, beside `exdates`, and the rules pass over only the starts in `exdates` that aren't among
them (`cancelledStarts`). So a series picked from search on the day one of its occurrences was edited
links that occurrence, and a series opens on its next occurrence though that one has a row. A row sync
removed counts as cancelled.

## Renderer

Built in step 3, but for the carried line (step 6).

- **The sheet's ref** (`eventRefOf`, `features/calendar/lib/occurrence.ts`): `{ eventId }` for a
  one-off or an override (core fills in the start), `{ eventId: seriesId, originalStart }` for
  an expanded occurrence. `EventNoteSection` (its query, Add a note, Link) and `EventLinkedTasks` (its
  query, Add, the new task's defaults) read and link by it, so an occurrence shows only its own note
  and tasks.
- **`NoteSheet` and `EventStrip`** read the note's own ref with `events.getInstance` (one service
  call, `EventService.getInstance`: `resolve`, the calendar's colour, and whether it is
  cancelled). The strip names that occurrence however the note was opened, and "‹ Event" opens it: a
  override by its id, an unedited occurrence as its series and `originalStart`. The calendar's
  `occurrence` param is renamed `originalStart`, the name the ref gives the same value, and goes
  with an event only; a note takes none.
- **Pills and rows.** A note's or task's `link` (`EventSummary`) names the instance: core's
  `eventLinkSummaries` (`core/shared/summaries.ts`) gives an occurrence its row's id, title and start
  when it has one, else the series at the occurrence, with `originalStart` and `cancelled`. The task
  and note pages' pills read `events.getInstance` and summarise it the same way
  (`instanceSummary`), and a row's hover card reads the same instance. `EntityPill` draws an occurrence
  as "Mitchell / Jesse 1:1 · Jun 16" and a cancelled one dimmed, with "· Cancelled".
- **Opening an occurrence.** `EntityRef` (`shared/lib/entities.ts`) takes `originalStart` and
  `cancelled`, as a summary carries them, so a pill opens with `date`, `sheet` and `originalStart`.
  Mention rows open their source; a note source shows no event name, so there was nothing to
  rename there.
- **A series opened without an occurrence** opens on its next one, or its last once it has ended
  (`occurrenceToOpen`, `src/common/occurrences.ts`). This is computed in the renderer, not put on the
  event by core as planned: search, Recents, Favorites and an editor link all hold the full `Event`
  (rule, start, exdates), so `eventEntityRef` picks the occurrence where the link is made, and
  `EventSheet` does the same for a series URL without `originalStart`. One function decides for every
  place, at the time of the click rather than of the read. The one source without a rule was
  "Mentioned in"'s event source (an event whose description mentions an item): its sheet opened on
  the next occurrence, but the calendar's `date` was the series' first. Step 7 fixed it in core: a
  series source carries `occurrenceToOpen`'s occurrence, picked when the list is read (see
  "Mentions").
- **A link to an event no longer on the calendar** (its link `removed`, or an occurrence its series
  cancelled, which sync keeps links to) shows as cancelled: the pill dimmed with "· Cancelled", and
  opening it shows the event in the sheet with no `date`, read-only, with "This meeting was
  cancelled." in place of Add a note and Add a task. Unlike the mock, a note or tasks linked to it
  before are still listed under that line.
- **The grid marks only the occurrence shown** (`CalendarView`'s `selectedStart`, from
  `useSelectedOccurrence`), never the whole series, as it used to. A series and the URL's
  `originalStart` are read with `events.getInstance`, as the sheet reads them: an occurrence that was
  edited or moved is drawn from its own row at its new time, so that row is marked, and
  `selectedStart` only narrows occurrences drawn from the rule. A series named without a start
  marks the occurrence its sheet opens on.
- **An occurrence the series passes over** (its start in the series' `exdates`) opened by series and
  start is read with `events.getInstance`: its row when it has one, else it is cancelled.
- **Link pickers** (Link to › and the note's Link) listed each series once in step 3; step 4 lists
  occurrences (see "Link pickers"). Picking a series links its occurrence today, else the latest before
  today, else the next (`occurrenceToLink`), so nothing sends a series without a start. In step 3 both
  rules passed over every start in `exdates`, so an occurrence edited today wasn't picked this way;
  step 4 counts those (`overrideStarts`).
- **The carried line** (step 6): `EventCarriedTasks` (`src/renderer/sheets`) under an occurrence's
  Linked tasks, drawn by the `CarriedTasksLine` component (the mock's `CarriedLine`, with its
  stories and guide). Shown on an occurrence of a series whose start is still to come and that isn't
  cancelled. The occurrence before is `occurrenceBefore` (`src/common/occurrences.ts`): the latest earlier
  original start of the series not cancelled, an override counted. Its open tasks are read
  with `tasks.list` by `(eventId, eventOriginalStart)` and `excludeClosed` (not started or in
  progress; archived ones are never listed). The day is where that occurrence is now (read with
  `events.getInstance`, so an override shows its own day), and opens it in the sheet by its series
  and original start. Move here links each
  of them to this occurrence by its series and original start (`setEventLink` in the task actions,
  one `tasks.updateLinks` per task: the app has no undo for a link, so it has none; a task that
  fails shows the error toast and stays where it was). A local subtask takes its parent's link
  (core refuses `updateLinks` on one), so it is neither counted nor moved; it keeps the link it
  was created with, as when its parent is re-linked any other way.

## Tests

- Core: `tests/events/occurrences.test.ts` for each row of "Keeping refs on their occurrence"; the sync
  writer's tests for the override, the adopted row, a synced one-off's original start and the
  event that became a series; `normalize` and `resolve` on their own; search's index of edited
  occurrences.
- `tests/db/migrations.test.ts`: a database at the migration before, with notes and tasks on a
  one-off, an override and a series, migrated: every row kept and each link given its start.
- Step 7: the tokenizer and round trip (`src/common/tests/entity-links.test.ts`, `markdown.test.ts`);
  extraction and the key (`tests/mentions/extract.test.ts`, `tests/mentions/occurrences.test.ts`);
  every move above; the migration (`tests/db/migrations.test.ts`, 0033–0035); the "@" menu
  (`rich-text-editor.test.ts`, `tests/shared/mention-occurrences.test.ts`); the pill naming,
  opening and cancelled (`tests/routing/note-page.test.ts`); Mentioned in on an occurrence
  (`tests/routing/calendar.test.ts`) and from a series source (`tests/features/mentions`).
- Renderer: the sheet's ref for each kind of target (`occurrence-scope.test.ts`); the sheet showing
  only its occurrence's note and tasks, a series opening on its next occurrence, an override and
  a cancelled one (`tests/routing/calendar.test.ts`); `entityLink` and `eventEntityRef`
  (`tests/shared/helpers.test.ts`); the pill (`entity-pill-occurrence.test.ts`); the pickers' occurrences
  and the ref each pick links (`pickers.test.ts`); the carried line and Move here
  (`tests/routing/calendar.test.ts`).
- Step 5: `searchableEvents` through `Workspace` (an unedited series, a moved occurrence, a renamed
  one, the series renamed, a rebuild), the sync writer's pages, and the occurrence a result names
  (`results.test.ts`).

## Website

`website/src/content/docs/docs/calendar.mdx` says what Add a note does, that each occurrence of a
repeating event has its own note and tasks (step 3), and Move here (step 6). The search docs say a
repeating event is one result and opens on its next occurrence (step 5); the tasks and notes docs say
Link to lists occurrences (step 4). The notes docs say "@" offers a repeating event's meetings, what
a meeting's link shows and does, and how it is written in the file, and Mentioned in on a meeting
(step 7); the calendar docs say the same of the sheet's Mentioned in.

## Order

1. `EventRef`, `normalize` and `resolve`; the schema and migrations; one-offs' original starts and
   an event that gains a rule; note and task links with their checks, filters and types.
2. `moveRefs` and every row of its table, each with its test. 1 doesn't ship without 2: until refs
   move with their occurrence, splitting or deleting a series would leave its notes on the old one.
3. The sheets, pills and `entityLink` use the occurrence's ref; a series opens on its next occurrence; a
   removed event's pill shows it as cancelled.
4. The link pickers list occurrences.
5. Search: one result per series, overrides only when their text differs.
6. The carried line and Move here, and the website docs.
7. Mentions of an occurrence: the link's third segment, the markdown layer, `targetOriginalStart`.

## Follow-up: an override stores a copy, not what changed

An override copies all its series' fields (`copiedFields`) and keeps them: "All events"
edits of a local series skip every override, and a change to the series' time leaves its
rows, cancellations and refs at starts the rule no longer makes. Storing only what an occurrence
changed, and shifting starts when the series' time changes, fixes both; a synced series is
unaffected, as Google sends its exceptions already resolved. Separate from this work. What it does
to links in the renderer (notes and tasks dropping off their occurrence, stale pills, the grid marking
nothing) and the options are in `docs/follow-ups.md`, "A series' time changing leaves its meetings'
links behind".
