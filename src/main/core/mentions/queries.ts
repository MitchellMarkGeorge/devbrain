import { isId, type EventId, type NoteId, type ProjectId, type TaskId } from '@common/ids';
import { occurrenceToOpen } from '@common/occurrences';
import {
  LinkState,
  type Mention,
  type MentionSource,
  type MentionSourceId,
  type MentionTargetId,
  type OriginalStart,
} from '@common/types';
import { calendars } from '@main/db/schema/calendars';
import { events } from '@main/db/schema/events';
import { mentions, occurrenceMentions } from '@main/db/schema/mentions';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNotNull, isNull, not, sql } from 'drizzle-orm';
import { withEventDetails } from '../events/details';
import { withAllDayDates } from '../events/model';
import { slotOf } from '../events/timing';
import { hasLinkInState } from '../integrations/refs';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { isIndexBuilt } from '../shared/index-builds';
import { normalizeMention } from './rows';

// Reads of which items mention which. A trashed source keeps its rows and is left out here until
// it is restored.

// what a read of the items that mention one works with: a series among them opens on an occurrence
// picked by the current time
export type MentionRead = Pick<WorkspaceScope, 'db' | 'now'>;

/**
 * The items that mention `targetId`, most recently changed first, each once. For an occurrence
 * of a series (its series and `originalStart`, or an override's id), what mentions it, and what
 * mentions its series as a whole (links written before mentions named an occurrence;
 * mentioningIds). Trashed sources are left out, as are events whose provider
 * item was removed. An event source that is a series opens on the occurrence `occurrenceToOpen`
 * picks, as of `ws.now()`: its `startAt` and `originalStart` name it.
 */
export function listMentions(
  ws: MentionRead,
  targetId: MentionTargetId,
  originalStart?: OriginalStart,
): Mention[] {
  const { db } = ws;
  const now = ws.now();
  const ids = mentioningIds(db, targetId, originalStart);
  if (ids.length === 0) return [];
  const sources = new Map<MentionSourceId, { source: MentionSource; updatedAt: Date }>();

  const taskIds = ids.filter((id): id is TaskId => isId('task', id));
  if (taskIds.length > 0) {
    const found = db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .where(and(inArray(tasks.id, taskIds), isNull(tasks.archivedAt)))
      .all();
    for (const { updatedAt, ...task } of found) {
      sources.set(task.id, { source: { type: 'task', ...task }, updatedAt });
    }
  }
  const projectIds = ids.filter((id): id is ProjectId => isId('project', id));
  if (projectIds.length > 0) {
    const found = db
      .select({
        id: projects.id,
        title: projects.title,
        color: projects.color,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .where(and(inArray(projects.id, projectIds), isNull(projects.archivedAt)))
      .all();
    for (const { updatedAt, ...project } of found) {
      sources.set(project.id, { source: { type: 'project', ...project }, updatedAt });
    }
  }
  const noteIds = ids.filter((id): id is NoteId => isId('note', id));
  if (noteIds.length > 0) {
    const found = db
      .select({
        id: notes.id,
        title: notes.title,
        linkedEventId: notes.linkedEventId,
        linkedEventOriginalStart: notes.linkedEventOriginalStart,
        updatedAt: notes.updatedAt,
      })
      .from(notes)
      .where(and(inArray(notes.id, noteIds), isNull(notes.archivedAt)))
      .all();
    for (const { updatedAt, ...note } of found) {
      sources.set(note.id, { source: { type: 'note', ...note }, updatedAt });
    }
  }

  const eventIds = ids.filter((id): id is EventId => isId('event', id));
  if (eventIds.length > 0) {
    const found = db
      .select({
        id: events.id,
        title: events.title,
        startAt: events.startAt,
        endAt: events.endAt,
        allDay: events.allDay,
        startDate: events.startDate,
        endDate: events.endDate,
        color: sql<string | null>`coalesce(${events.color}, ${calendars.color})`,
        updatedAt: events.updatedAt,
      })
      .from(events)
      .innerJoin(calendars, eq(events.calendarId, calendars.id))
      // an event whose provider item was removed is kept only for its note, as other lists do
      .where(
        and(
          inArray(events.id, eventIds),
          not(hasLinkInState('event', events.id, LinkState.REMOVED)),
        ),
      )
      .all()
      .map(withAllDayDates);
    const series = new Map(
      withEventDetails(
        db,
        db
          .select()
          .from(events)
          .where(
            and(
              inArray(
                events.id,
                found.map((event) => event.id),
              ),
              isNotNull(events.recurrenceRule),
            ),
          )
          .all(),
      ).map((event) => [event.id, event]),
    );
    for (const { id, title, color, startAt, updatedAt } of found) {
      // a series opens on an occurrence, as everywhere it is opened without one
      const repeating = series.get(id);
      const originalStart = repeating ? occurrenceToOpen(repeating, now) : null;
      sources.set(id, {
        source: {
          type: 'event',
          id,
          title,
          color,
          // an all-day event from the start of its first day here (withAllDayDates)
          startAt: repeating ? slotOf(repeating, originalStart!).startAt : startAt,
          originalStart,
          cancelled: false,
        },
        updatedAt,
      });
    }
  }

  return ids
    .flatMap((id): Mention[] => {
      const found = sources.get(id);
      return found ? [found] : [];
    })
    .sort(
      (a, b) =>
        b.updatedAt.getTime() - a.updatedAt.getTime() || b.source.id.localeCompare(a.source.id),
    );
}

/** how many items mention `targetId`, as `listMentions` counts them */
export function countMentions(
  ws: MentionRead,
  targetId: MentionTargetId,
  originalStart?: OriginalStart,
): number {
  return listMentions(ws, targetId, originalStart).length;
}

/**
 * Whether a rebuild has ever finished in this workspace. Until one has (a workspace from before
 * mentions), links saved earlier aren't indexed; after it, saves keep the index in step.
 */
export function isMentionsBuilt(db: Db): boolean {
  return isIndexBuilt(db, 'mentions');
}

/**
 * The items (notes, tasks, projects, events) whose text links to `targetId`: what its Mentioned
 * in lists, each once.
 *
 * For one occurrence of a series (the series and `originalStart`, or an override's own id),
 * that is the links to that occurrence (`occurrence_mentions`) and the older links to the whole
 * series (`mentions`), which every occurrence lists. For anything else, its `mentions`.
 */
function mentioningIds(
  db: Db,
  targetId: MentionTargetId,
  originalStart?: OriginalStart,
): MentionSourceId[] {
  const key = normalizeMention(db, { targetId, originalStart: originalStart ?? null });
  const itemId = key.kind === 'item' ? key.targetId : key.eventId;
  const ids = db
    .select({ id: mentions.mentionedInId })
    .from(mentions)
    .where(eq(mentions.targetId, itemId))
    .all()
    .map((row) => row.id);
  if (key.kind === 'occurrence') {
    ids.push(
      ...db
        .select({ id: occurrenceMentions.mentionedInId })
        .from(occurrenceMentions)
        .where(
          and(
            eq(occurrenceMentions.eventId, key.eventId),
            eq(occurrenceMentions.originalStart, key.originalStart),
          ),
        )
        .all()
        .map((row) => row.id),
    );
  }
  return [...new Set(ids)];
}
