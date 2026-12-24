import type { EventId, NoteId, TaskId } from '@common/ids';
import { type EventRef, type OriginalStart } from '@common/types';
import {
  compareOriginalStarts,
  originalStartKey,
  sameOriginalStart,
} from '@common/original-starts';
import { events } from '@main/db/schema/events';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, exists, inArray, notExists, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../shared/db';
import { InvalidInputError } from '../shared/errors';
import { EventRefColumns, columnsOf, normalize } from './refs';

// The event links notes and tasks hold, as rows: the columns and filters that find them, and the
// writes that move or clear them when the instance they name changes (refs.ts says how a ref names
// an instance). Everything here is synchronous, so it runs inside a transaction too.

/**
 * The link columns a note or task write stores, from its `linkedEventId` and `linkedEventOriginalStart`:
 * the ref they make, normalized (normalize, which throws what it refuses), or no link for a null
 * or missing id. A start without an id is refused: it names an instance of no event.
 */
export function linkColumns(
  db: Db,
  linkedEventId: EventId | null | undefined,
  linkedEventOriginalStart: OriginalStart | undefined,
): EventRefColumns {
  if (linkedEventId == null) {
    if (linkedEventOriginalStart !== undefined) {
      throw new InvalidInputError("An instance's start needs its event's id");
    }
    return columnsOf(null);
  }
  return columnsOf(
    normalize(db, { eventId: linkedEventId, originalStart: linkedEventOriginalStart }),
  );
}

/**
 * A list filter on a note's or task's event link (`notes.list`, `tasks.list`), as what the stored
 * columns must hold:
 *
 * - an id and a start: that instance;
 * - an id alone: every link with that id (a series' occurrences, or a one-off's one instance), or for
 *   an override, that occurrence (its series and original start);
 * - a null id: no link (a start is then refused).
 *
 * It refuses nothing else, so a filter on a ref nothing could store (a day for a timed event's
 * instance) matches nothing. Returns undefined when the filter has no event link.
 */
export function linkFilter(
  db: Db,
  eventId: EventId | null | undefined,
  start: OriginalStart | undefined,
): { linkedEventId: EventId | null; linkedEventOriginalStart?: OriginalStart } | undefined {
  if (eventId == null) {
    if (start !== undefined)
      throw new InvalidInputError("An instance's start needs its event's id");
    return eventId === null ? { linkedEventId: null } : undefined;
  }
  const row = db
    .select({ seriesId: events.seriesId, originalStartAt: events.originalStartAt })
    .from(events)
    .where(eq(events.id, eventId))
    .get();
  if (row?.seriesId) {
    return { linkedEventId: row.seriesId, linkedEventOriginalStart: start ?? row.originalStartAt! };
  }
  return start === undefined
    ? { linkedEventId: eventId }
    : { linkedEventId: eventId, linkedEventOriginalStart: start };
}

/** The notes and tasks whose event link a write moved or cleared, for their services to announce. */
export interface LinkChanges {
  noteIds: NoteId[];
  taskIds: TaskId[];
}

export function noLinkChanges(): LinkChanges {
  return { noteIds: [], taskIds: [] };
}

/** Adds `more` to `into`, each id once, and returns `into`. */
export function addLinkChanges(into: LinkChanges, more: LinkChanges): LinkChanges {
  for (const id of more.noteIds) if (!into.noteIds.includes(id)) into.noteIds.push(id);
  for (const id of more.taskIds) if (!into.taskIds.includes(id)) into.taskIds.push(id);
  return into;
}

export function hasLinkChanges(changes: LinkChanges): boolean {
  return changes.noteIds.length > 0 || changes.taskIds.length > 0;
}

/**
 * Moves the note and task links that name `from` to name `to`, for a write that gives an instance
 * to another event or another start (docs/calendar/occurrence-links.md, "Keeping refs on their
 * occurrence"). Run in that write's transaction. Returns the notes and tasks it moved.
 *
 * An instance has one note, so a note is moved only when `to` has none: one that would meet
 * another stays on `from`, where resolve still finds what it names. A ref is never dropped.
 */
export function moveRefs(db: Db, from: EventRef, to: EventRef): LinkChanges {
  if (from.eventId === to.eventId && sameOriginalStart(from.originalStart, to.originalStart)) {
    return noLinkChanges();
  }
  const other = alias(notes, 'other');
  const noteIds = db
    .update(notes)
    .set(columnsOf(to))
    .where(
      and(
        eq(notes.linkedEventId, from.eventId),
        eq(notes.linkedEventOriginalStart, from.originalStart),
        notExists(
          db
            .select({ id: other.id })
            .from(other)
            .where(
              and(
                eq(other.linkedEventId, to.eventId),
                eq(other.linkedEventOriginalStart, to.originalStart),
              ),
            ),
        ),
      ),
    )
    .returning({ id: notes.id })
    .all()
    .map((row) => row.id);
  const taskIds = db
    .update(tasks)
    .set(columnsOf(to))
    .where(
      and(
        eq(tasks.linkedEventId, from.eventId),
        eq(tasks.linkedEventOriginalStart, from.originalStart),
      ),
    )
    .returning({ id: tasks.id })
    .all()
    .map((row) => row.id);
  return { noteIds, taskIds };
}

/**
 * Moves the links to the occurrences of `fromId` that start at `starts` onto `toId`, each start
 * shifted by `shift`: a "This and following" edit, whose later occurrences move as its rows and
 * cancellations do. Within one event (the series updated in place), a start may shift onto another
 * one being moved, so the starts are moved in the order that leaves each target empty when it is
 * reached: the latest first when they move later, the earliest first when earlier.
 */
export function shiftRefs(
  db: Db,
  fromId: EventId,
  toId: EventId,
  starts: OriginalStart[],
  shift: (at: OriginalStart) => OriginalStart,
): LinkChanges {
  const moves = starts
    .map((start) => ({ from: start, to: shift(start) }))
    .filter((move) => fromId !== toId || !sameOriginalStart(move.from, move.to));
  const later = moves.some((move) => compareOriginalStarts(move.to, move.from) > 0);
  moves.sort((a, b) =>
    later ? compareOriginalStarts(b.from, a.from) : compareOriginalStarts(a.from, b.from),
  );
  const changes = noLinkChanges();
  for (const move of moves) {
    addLinkChanges(
      changes,
      moveRefs(
        db,
        { eventId: fromId, originalStart: move.from },
        { eventId: toId, originalStart: move.to },
      ),
    );
  }
  return changes;
}

/**
 * The original starts the note and task links to a series' occurrences name, each once, in time
 * order: those `where` keeps, or all of them.
 */
export function linkedStarts(
  db: Db,
  seriesId: EventId,
  where: (start: OriginalStart) => boolean = () => true,
): OriginalStart[] {
  const starts = new Map<string, OriginalStart>();
  for (const table of [notes, tasks] as const) {
    db.selectDistinct({ start: table.linkedEventOriginalStart })
      .from(table)
      .where(eq(table.linkedEventId, seriesId))
      .all()
      .forEach(({ start }) => starts.set(originalStartKey(start!), start!));
  }
  return [...starts.values()].filter(where).sort(compareOriginalStarts);
}

/**
 * Whether a note or a task links to the `events` row a query is on, as SQL: by its id (a one-off, or
 * any occurrence of a series), or for an override, by its series and original start. What sync and
 * disconnect keep an event for rather than delete it.
 */
export function isLinked(db: Db): SQL {
  return or(
    ...[notes, tasks].flatMap((table) => [
      exists(db.select({ id: table.id }).from(table).where(eq(table.linkedEventId, events.id))),
      exists(
        db
          .select({ id: table.id })
          .from(table)
          .where(
            and(
              eq(table.linkedEventId, events.seriesId),
              eq(table.linkedEventOriginalStart, events.originalStartAt),
            ),
          ),
      ),
    ]),
  )!;
}

/**
 * Clears the note and task links to any instance of these events, before they are deleted. Returns
 * the notes and tasks it unlinked.
 */
export function clearRefs(db: Db, eventIds: EventId[]): LinkChanges {
  if (eventIds.length === 0) return noLinkChanges();
  return clearLinks(db, eventIds);
}

/** Clears the note and task links to one instance: an occurrence deleted on its own ("This event"). */
export function clearRef(db: Db, ref: EventRef): LinkChanges {
  return clearLinks(db, [ref.eventId], ref.originalStart);
}

// clears the note and task links to these events: every instance, or only the one at `start`
function clearLinks(db: Db, eventIds: EventId[], start?: OriginalStart): LinkChanges {
  const noteIds = db
    .update(notes)
    .set(columnsOf(null))
    .where(
      and(
        inArray(notes.linkedEventId, eventIds),
        start !== undefined ? eq(notes.linkedEventOriginalStart, start) : undefined,
      ),
    )
    .returning({ id: notes.id })
    .all()
    .map((row) => row.id);
  const taskIds = db
    .update(tasks)
    .set(columnsOf(null))
    .where(
      and(
        inArray(tasks.linkedEventId, eventIds),
        start !== undefined ? eq(tasks.linkedEventOriginalStart, start) : undefined,
      ),
    )
    .returning({ id: tasks.id })
    .all()
    .map((row) => row.id);
  return { noteIds, taskIds };
}
