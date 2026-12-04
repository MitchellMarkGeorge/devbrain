import { isId, type EventId, type NoteId, type ProjectId, type TaskId } from '@common/ids';
import {
  LinkState,
  type Mention,
  type MentionSource,
  type MentionSourceId,
  type MentionTargetId,
  type InstanceStart,
} from '@common/types';
import { calendars } from '@main/db/schema/calendars';
import { events } from '@main/db/schema/events';
import { mentions, occurrenceMentions } from '@main/db/schema/mentions';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  not,
  notInArray,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { hasLinkInState } from '../integrations/refs';
import type { NoteService } from '../notes/service';
import { ChangeListener, ChangeListeners } from '../shared/changes';
import type { Db } from '../shared/db';
import { isIndexBuilt, markIndexBuilt } from '../shared/index-builds';
import { errorClass, type Logger } from '../shared/logger';
import { occurrenceToOpen } from '@common/occurrences';
import { slotOf, withEventDetails } from '../events/service';
import { linkedStart, withLinkStart } from '../events/refs';
import {
  originalStartOf,
  originalStartValues,
  startIs,
  type StartColumns,
} from '../shared/instance-starts';
import {
  drawnStart,
  instanceStartKey,
  ownInstanceStart,
  sameInstanceStart,
} from '@common/instance-starts';
import { extractMentions, type MentionLink } from './extract';

// What indexing changed, for in-process subscribers such as the IPC layer forwarding it to the
// renderer: the items whose Mentioned in now reads differently. Sent after the write commits.
export type MentionChange = { type: 'changed'; targetIds: MentionTargetId[] };

// rows per INSERT in a rebuild, well under SQLite's limit on bound parameters
const INSERT_CHUNK = 500;

// a row of `mentions`: a source mentions an item, or a whole event
interface MentionRow {
  mentionedInId: MentionSourceId;
  targetId: MentionTargetId;
}

// a row of `occurrence_mentions`: a source mentions one occurrence of a series
interface OccurrenceMentionRow {
  mentionedInId: MentionSourceId;
  eventId: EventId;
  originalStart: InstanceStart;
}

// the columns `occurrence_mentions` stores an original start in
const MENTION_START: StartColumns = {
  instant: occurrenceMentions.originalStartInstant,
  date: occurrenceMentions.originalStartDate,
};

/** A source's rows in both tables: what it mentions whole, and the occurrences it mentions. */
interface SourceRows {
  items: MentionRow[];
  occurrences: OccurrenceMentionRow[];
}

/**
 * Which items mention which, from the `devbrain://` links in notes and in task, project and event
 * descriptions (docs: src/common/entity-links.ts). The workspace keeps it in step: it indexes a
 * source whenever its text is saved, and removes deleted items, as it does for search.
 *
 * Indexing is synchronous: the caller already has the text. Only `rebuild` reads note files.
 * A trashed source keeps its rows but is left out of `list` until it is restored.
 */
export class MentionService {
  private readonly changes: ChangeListeners<MentionChange>;
  // sources indexed while a rebuild reads the note files: newer than what it read, so it keeps them
  private rebuildWrites: Set<MentionSourceId> | null = null;
  private rebuilding: Promise<number> | null = null;

  constructor(
    private readonly db: BetterSQLite3Database,
    private readonly notesService: Pick<NoteService, 'readContent'>,
    private readonly logger?: Pick<Logger, 'error'>,
  ) {
    this.changes = new ChangeListeners<MentionChange>('Mention', { logger });
  }

  // returns a function that unsubscribes the listener
  onChange(listener: ChangeListener<MentionChange>): () => void {
    return this.changes.add(listener);
  }

  /**
   * Replaces what `sourceId` mentions with the links in `markdown` (a note's content, a task's,
   * project's or event's description; null when it has none). A synced item (from Linear or Google)
   * mentions nothing: its text is the provider's. A source's links to itself are left out (an
   * event's own occurrences included). Each link is stored as `normalizeMention` names it: an
   * occurrence of a series in `occurrence_mentions`, by its series and original start (an override's
   * own id included), anything else in `mentions`.
   * Announces the targets it now mentions or no longer does, if any.
   */
  indexSource(sourceId: MentionSourceId, markdown: string | null): void {
    this.rebuildWrites?.add(sourceId);
    // a synced item's text is the provider's: it holds no links of the user's
    const text = markdown && !this.isSynced(sourceId) ? markdown : null;

    const changed = this.db.transaction((tx) => {
      const rows = text ? rowsOf(tx, sourceId, text) : noRows();
      const before: SourceRows = {
        items: tx.select().from(mentions).where(eq(mentions.mentionedInId, sourceId)).all(),
        occurrences: tx
          .select()
          .from(occurrenceMentions)
          .where(eq(occurrenceMentions.mentionedInId, sourceId))
          .all()
          .map(occurrenceMentionOf),
      };
      tx.delete(mentions).where(eq(mentions.mentionedInId, sourceId)).run();
      tx.delete(occurrenceMentions).where(eq(occurrenceMentions.mentionedInId, sourceId)).run();
      if (rows.items.length > 0) tx.insert(mentions).values(rows.items).run();
      if (rows.occurrences.length > 0) {
        tx.insert(occurrenceMentions).values(rows.occurrences.map(storedOccurrenceMention)).run();
      }
      return changedTargets(before, rows);
    });
    if (changed.length > 0) this.changes.emit({ type: 'changed', targetIds: changed });
  }

  /**
   * Drops what deleted items mention and what mentions them. Deleted targets' lists go with them,
   * so only the targets of deleted sources are announced.
   */
  removeItems(ids: MentionTargetId[]): void {
    if (ids.length === 0) return;
    // a rebuild reading the files mustn't bring a deleted item's rows back
    for (const id of ids) this.rebuildWrites?.add(id);
    const changed = this.db.transaction((tx) => {
      const sourced: MentionTargetId[] = [
        ...tx
          .select({ targetId: mentions.targetId })
          .from(mentions)
          .where(inArray(mentions.mentionedInId, ids))
          .all()
          .map((row) => row.targetId),
        ...tx
          .select({ eventId: occurrenceMentions.eventId })
          .from(occurrenceMentions)
          .where(inArray(occurrenceMentions.mentionedInId, ids))
          .all()
          .map((row) => row.eventId),
      ];
      tx.delete(mentions).where(inArray(mentions.mentionedInId, ids)).run();
      tx.delete(mentions).where(inArray(mentions.targetId, ids)).run();
      tx.delete(occurrenceMentions).where(inArray(occurrenceMentions.mentionedInId, ids)).run();
      const eventIds = ids.filter((id): id is EventId => isId('event', id));
      if (eventIds.length > 0) {
        tx.delete(occurrenceMentions).where(inArray(occurrenceMentions.eventId, eventIds)).run();
      }
      const deleted = new Set<string>(ids);
      return [...new Set(sourced)].filter((id) => !deleted.has(id));
    });
    if (changed.length > 0) this.changes.emit({ type: 'changed', targetIds: changed });
  }

  /**
   * The items that mention `targetId`, most recently changed first, each once. For an occurrence
   * of a series (its series and `originalStart`, or an override's id), what mentions it, and what
   * mentions its series as a whole (links written before mentions named an occurrence;
   * mentioningIds). Trashed sources are left out, as are events whose provider
   * item was removed. An event source that is a series opens on the occurrence `occurrenceToOpen`
   * picks, as of `now`: its `startAt` and `originalStart` name it.
   */
  list(
    targetId: MentionTargetId,
    originalStart?: InstanceStart,
    now: Date = new Date(),
  ): Mention[] {
    const ids = this.mentioningIds(targetId, originalStart);
    if (ids.length === 0) return [];
    const sources = new Map<MentionSourceId, { source: MentionSource; updatedAt: Date }>();

    const taskIds = ids.filter((id): id is TaskId => isId('task', id));
    if (taskIds.length > 0) {
      const found = this.db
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
      const found = this.db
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
      const found = this.db
        .select({
          id: notes.id,
          title: notes.title,
          linkedEventId: notes.linkedEventId,
          linkedEventOriginalStartInstant: notes.linkedEventOriginalStartInstant,
          linkedEventOriginalStartDate: notes.linkedEventOriginalStartDate,
          updatedAt: notes.updatedAt,
        })
        .from(notes)
        .where(and(inArray(notes.id, noteIds), isNull(notes.archivedAt)))
        .all()
        .map(withLinkStart);
      for (const { updatedAt, ...note } of found) {
        sources.set(note.id, { source: { type: 'note', ...note }, updatedAt });
      }
    }

    const eventIds = ids.filter((id): id is EventId => isId('event', id));
    if (eventIds.length > 0) {
      const found = this.db
        .select({
          id: events.id,
          title: events.title,
          startAt: events.startAt,
          allDay: events.allDay,
          startDate: events.startDate,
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
        .all();
      const series = new Map(
        withEventDetails(
          this.db,
          this.db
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
      for (const { updatedAt, allDay, startDate, ...event } of found) {
        // a series opens on an occurrence, as everywhere it is opened without one
        const repeating = series.get(event.id);
        const originalStart = repeating ? occurrenceToOpen(repeating, now) : null;
        sources.set(event.id, {
          source: {
            type: 'event',
            ...event,
            // an all-day event from the start of its first day here
            startAt: repeating
              ? slotOf(repeating, originalStart!).startAt
              : drawnStart(ownInstanceStart({ allDay, startDate, startAt: event.startAt })),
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

  /** how many items mention `targetId`, as `list` counts them */
  count(targetId: MentionTargetId, originalStart?: InstanceStart): number {
    return this.list(targetId, originalStart).length;
  }

  /**
   * Whether a rebuild has ever finished in this workspace. Until one has (a workspace from before
   * mentions), links saved earlier aren't indexed; after it, saves keep the index in step.
   */
  isBuilt(): boolean {
    return isIndexBuilt(this.db, 'mentions');
  }

  /**
   * Indexes every task, project, event and note again, trashed ones included, reading each note's
   * file. Synced items are left out, as indexSource leaves them.
   * A source saved while the files are read keeps what that save indexed; a note whose file can't
   * be read keeps its rows. Marks the index built (isBuilt) in the same transaction. Resolves to
   * the number of rows. One rebuild runs at a time: a call while one runs gets that one.
   */
  rebuild(): Promise<number> {
    this.rebuilding ??= this.runRebuild().finally(() => {
      this.rebuilding = null;
    });
    return this.rebuilding;
  }

  /** Resolves once a rebuild in progress has settled; the workspace waits on it before closing. */
  async whenIdle(): Promise<void> {
    await this.rebuilding?.catch(() => undefined);
  }

  private async runRebuild(): Promise<number> {
    const written = new Set<MentionSourceId>();
    this.rebuildWrites = written;
    try {
      const noteIds = this.db
        .select({ id: notes.id })
        .from(notes)
        .all()
        .map(({ id }) => id);
      const files = await Promise.allSettled(
        noteIds.map((id) => this.notesService.readContent(id, { includeArchived: true })),
      );
      const contents = new Map<NoteId, string>();
      const unreadable: NoteId[] = [];
      files.forEach((file, i) => {
        if (file.status === 'fulfilled') contents.set(noteIds[i], file.value);
        else {
          unreadable.push(noteIds[i]);
          // the class only: the error quotes the note's file path
          this.logError(`Reading note ${noteIds[i]} for mentions failed`, file.reason);
        }
      });

      return this.db.transaction((tx) => {
        const kept: MentionSourceId[] = [...written, ...unreadable];
        if (kept.length === 0) {
          tx.delete(mentions).run();
          tx.delete(occurrenceMentions).run();
        } else {
          tx.delete(mentions).where(notInArray(mentions.mentionedInId, kept)).run();
          tx.delete(occurrenceMentions)
            .where(notInArray(occurrenceMentions.mentionedInId, kept))
            .run();
        }

        // descriptions, but not synced items': their text is the provider's
        const local = (entity: 'task' | 'project' | 'event', id: SQLWrapper) =>
          not(hasLinkInState(entity, id, LinkState.SYNCED));
        const texts: [MentionSourceId, string | null][] = [
          ...tx
            .select({ id: tasks.id, text: tasks.description })
            .from(tasks)
            .where(local('task', tasks.id))
            .all()
            .map(({ id, text }): [MentionSourceId, string | null] => [id, text]),
          ...tx
            .select({ id: projects.id, text: projects.description })
            .from(projects)
            .where(local('project', projects.id))
            .all()
            .map(({ id, text }): [MentionSourceId, string | null] => [id, text]),
          ...tx
            .select({ id: events.id, text: events.description })
            .from(events)
            .where(local('event', events.id))
            .all()
            .map(({ id, text }): [MentionSourceId, string | null] => [id, text]),
          ...contents,
        ];
        const rows = texts
          .filter(([id, text]) => text && !written.has(id))
          .map(([id, text]) => rowsOf(tx, id, text!));
        const items = rows.flatMap((row) => row.items);
        const occurrences = rows.flatMap((row) => row.occurrences);
        for (let i = 0; i < items.length; i += INSERT_CHUNK) {
          tx.insert(mentions)
            .values(items.slice(i, i + INSERT_CHUNK))
            .run();
        }
        for (let i = 0; i < occurrences.length; i += INSERT_CHUNK) {
          tx.insert(occurrenceMentions)
            .values(occurrences.slice(i, i + INSERT_CHUNK).map(storedOccurrenceMention))
            .run();
        }
        markIndexBuilt(tx, 'mentions');
        return (
          tx.select({ id: mentions.mentionedInId }).from(mentions).all().length +
          tx.select({ id: occurrenceMentions.mentionedInId }).from(occurrenceMentions).all().length
        );
      });
    } finally {
      this.rebuildWrites = null;
    }
  }

  /**
   * The items (notes, tasks, projects, events) whose text links to `targetId`: what its Mentioned
   * in lists, each once.
   *
   * For one occurrence of a series (the series and `originalStart`, or an override's own id),
   * that is the links to that occurrence (`occurrence_mentions`) and the older links to the whole
   * series (`mentions`), which every occurrence lists. For anything else, its `mentions`.
   */
  private mentioningIds(
    targetId: MentionTargetId,
    originalStart?: InstanceStart,
  ): MentionSourceId[] {
    const key = normalizeMention(this.db, { targetId, originalStart: originalStart ?? null });
    const itemId = key.kind === 'item' ? key.targetId : key.eventId;
    const ids = this.db
      .select({ id: mentions.mentionedInId })
      .from(mentions)
      .where(eq(mentions.targetId, itemId))
      .all()
      .map((row) => row.id);
    if (key.kind === 'occurrence') {
      ids.push(
        ...this.db
          .select({ id: occurrenceMentions.mentionedInId })
          .from(occurrenceMentions)
          .where(
            and(
              eq(occurrenceMentions.eventId, key.eventId),
              startIs(MENTION_START, key.originalStart),
            ),
          )
          .all()
          .map((row) => row.id),
      );
    }
    return [...new Set(ids)];
  }

  // whether the item is synced from a provider (a Linear task or project, a Google event); a note
  // never is. Detached and removed items are the user's own.
  private isSynced(id: MentionSourceId): boolean {
    if (isId('note', id)) return false;
    const entity = isId('task', id) ? 'task' : isId('project', id) ? 'project' : 'event';
    const [[synced]] = this.db.values<[number]>(
      sql`select ${hasLinkInState(entity, sql`${id}`, LinkState.SYNCED)}`,
    );
    return synced === 1;
  }

  private logError(message: string, error: unknown): void {
    const line = `${message} error=${errorClass(error)}`;
    if (this.logger) this.logger.error(line);
    else console.error(line);
  }
}

/**
 * The rows for what `text` mentions, each target once as `normalizeMention` stores it, leaving out
 * the source itself (and, for an event, its own occurrences).
 */
function rowsOf(db: Db, sourceId: MentionSourceId, text: string): SourceRows {
  const keys = new Map<string, MentionKey>();
  for (const link of extractMentions(text)) {
    if (link.targetId === sourceId) continue;
    const key = normalizeMention(db, link);
    if ((key.kind === 'item' ? key.targetId : key.eventId) === sourceId) continue;
    keys.set(keyOf(key), key);
  }
  const rows = noRows();
  for (const key of keys.values()) {
    if (key.kind === 'item') rows.items.push({ mentionedInId: sourceId, targetId: key.targetId });
    else {
      rows.occurrences.push({
        mentionedInId: sourceId,
        eventId: key.eventId,
        originalStart: key.originalStart,
      });
    }
  }
  return rows;
}

function noRows(): SourceRows {
  return { items: [], occurrences: [] };
}

// an `occurrence_mentions` row as read, its start as one InstanceStart, and back
function occurrenceMentionOf(row: {
  mentionedInId: MentionSourceId;
  eventId: EventId;
  originalStartInstant: Date | null;
  originalStartDate: string | null;
}): OccurrenceMentionRow {
  return {
    mentionedInId: row.mentionedInId,
    eventId: row.eventId,
    originalStart: originalStartOf(row)!,
  };
}

function storedOccurrenceMention(row: OccurrenceMentionRow) {
  return {
    mentionedInId: row.mentionedInId,
    eventId: row.eventId,
    ...originalStartValues(row.originalStart),
  };
}

/**
 * The targets whose Mentioned in changed: mentioned before or after, but not both (an item, or a
 * series for any of its occurrences).
 */
function changedTargets(before: SourceRows, after: SourceRows): MentionTargetId[] {
  const keys = (rows: SourceRows) =>
    new Map<string, MentionTargetId>([
      ...rows.items.map((row): [string, MentionTargetId] => [row.targetId, row.targetId]),
      ...rows.occurrences.map((row): [string, MentionTargetId] => [
        `${row.eventId}@${instanceStartKey(row.originalStart)}`,
        row.eventId,
      ]),
    ]);
  const old = keys(before);
  const now = keys(after);
  const changed = [...old, ...now].filter(([key]) => old.has(key) !== now.has(key));
  return [...new Set(changed.map(([, id]) => id))];
}

// What a mention names, as it is stored (docs/calendar/occurrence-links.md, "Mentions"): an item
// or a whole event in `mentions`, or one occurrence of a series, by its series and original start
// as an EventRef names it, in `occurrence_mentions`.

/** A mention's target as stored: an item (a row of `mentions`), or an occurrence. */
type MentionKey =
  | { kind: 'item'; targetId: MentionTargetId }
  | { kind: 'occurrence'; eventId: EventId; originalStart: InstanceStart };

/** a key's identity, to deduplicate them */
function keyOf(key: MentionKey): string {
  return key.kind === 'item'
    ? key.targetId
    : `${key.eventId}@${instanceStartKey(key.originalStart)}`;
}

/**
 * A link as a mention stores it. Only an event link changes:
 *
 * - an override, named by its own id (a link written before links named occurrences, or picked
 *   from search): its occurrence, its series and original start, whatever start the link holds;
 * - a series: the whole series without a start (a link written before links named occurrences), the occurrence
 *   with one;
 * - a one-off: the event, whether its link has its own start or none. A start it doesn't have (an
 *   occurrence of a series that became this one-off) is kept as an occurrence: it names an instance
 *   that is gone, which `instanceOf` shows as cancelled;
 * - an event that doesn't exist: as written, as a link to a deleted task is kept.
 *
 * A link's start to an all-day event's instance written as an instant (before such links had a
 * day of their own) is read as the day it falls on (`linkedStart`).
 *
 * A mention is never moved afterwards: it is read again from its text, as written.
 */
function normalizeMention(db: Db, link: MentionLink): MentionKey {
  const item: MentionKey = { kind: 'item', targetId: link.targetId };
  if (!isId('event', link.targetId)) return item;
  const asWritten: MentionKey = link.originalStart
    ? { kind: 'occurrence', eventId: link.targetId, originalStart: link.originalStart }
    : item;
  const row = db
    .select({
      seriesId: events.seriesId,
      recurrenceRule: events.recurrenceRule,
      allDay: events.allDay,
      startDate: events.startDate,
      originalStartInstant: events.originalStartInstant,
      originalStartDate: events.originalStartDate,
    })
    .from(events)
    .where(eq(events.id, link.targetId))
    .get();
  if (!row) return asWritten;
  const event = { ...row, originalStartAt: originalStartOf(row) };
  if (event.seriesId !== null) {
    return { kind: 'occurrence', eventId: event.seriesId, originalStart: event.originalStartAt! };
  }
  const start = link.originalStart && linkedStart(event, link.originalStart);
  if (event.recurrenceRule !== null) {
    return start ? { kind: 'occurrence', eventId: link.targetId, originalStart: start } : item;
  }
  const own =
    start === null ||
    (event.originalStartAt !== null && sameInstanceStart(start, event.originalStartAt));
  return own ? item : { kind: 'occurrence', eventId: link.targetId, originalStart: start };
}
