import type { EventId } from '@common/ids';
import { LinkState, type Note, type Project, type Task } from '@common/types';
import { events } from '@main/db/schema/events';
import { externalLinks } from '@main/db/schema/integrations';
import { and, inArray, isNotNull, not, sql, SQL } from 'drizzle-orm';
import type { EventRow } from '../events/model';
import { hasLinkInState } from '../integrations/refs';
import { jsonList, type Db } from '../shared/db';
import { eventEntity, noteEntity, projectEntity, searchableEvents, taskEntity } from './entries';
import type { IndexEntity } from './types';

// Writes of the index, for whoever changed what it holds: each takes the database, so it runs in
// the caller's transaction and commits with the rows. They announce nothing, as the write they
// follow does. What has to read note files is in rebuild.ts.

// rows per INSERT when writing many entries at once: five bound values each, well under SQLite's
// limit on variables in one statement
const INSERT_CHUNK = 1000;
// task ids per lookup of their keys, under the same limit
const KEY_LOOKUP_CHUNK = 5000;

export function indexTask(db: Db, task: Task): void {
  indexTasks(db, [task]);
}

/**
 * Indexes a task just created, which has no entry yet. Only inserts: replacing an entry first
 * deletes by entity_id, which FTS5 can't index, so that delete reads the whole index, and doing
 * it for every row of an import made the import quadratic.
 */
export function indexCreatedTask(db: Db, task: Task): void {
  insertEntries(db, taskEntities(db, [task]));
}

// The plural of each writes the whole batch as one DELETE and one multi-row INSERT in one
// transaction, instead of a pair per entity, which matters past a handful of rows (a page of sync).
export function indexTasks(db: Db, tasks: Task[]): void {
  upsertIndexBatch(db, taskEntities(db, tasks));
}

export function indexProject(db: Db, project: Project): void {
  indexProjects(db, [project]);
}

export function indexProjects(db: Db, projects: Project[]): void {
  upsertIndexBatch(
    db,
    projects.map((project) => projectEntity(project)),
  );
}

export function indexEvent(db: Db, event: EventRow): void {
  indexEvents(db, [event]);
}

/**
 * Indexes these events as they are now, by the rule of `searchableEvents`: an override has an
 * entry only while its title or description differs from its series'. So the overrides of a
 * series written here are looked at again (a renamed series can make one differ, or match again),
 * and an override is compared with its series as stored. Overrides whose provider item was
 * removed stay out, as sync removed them. Inside the caller's transaction, if it has one.
 */
export function indexEvents(db: Db, written: EventRow[]): void {
  if (written.length === 0) return;
  const seriesIds = written.filter((event) => event.recurrenceRule !== null).map(({ id }) => id);
  const writtenIds = new Set(written.map(({ id }) => id));
  // the rows of the series written, and the series of the rows written, as stored
  const rows = seriesIds.length
    ? db
        .select()
        .from(events)
        .where(
          and(
            inArray(events.seriesId, seriesIds),
            not(hasLinkInState('event', events.id, LinkState.REMOVED)),
          ),
        )
        .all()
        .filter(({ id }) => !writtenIds.has(id))
    : [];
  const parentIds = written
    .map((event) => event.seriesId)
    .filter((id): id is EventId => id !== null && !writtenIds.has(id));
  const parents = parentIds.length
    ? db.select().from(events).where(inArray(events.id, parentIds)).all()
    : [];
  const { indexed, left } = searchableEvents([...written, ...rows], parents);
  db.transaction((tx) => {
    removeFromIndex(
      tx,
      left.map(({ id }) => id),
    );
    upsertIndexBatch(
      tx,
      indexed.map((event) => eventEntity(event)),
    );
  });
}

// a note just created, from its markdown; only inserts, as indexCreatedTask does
export function indexCreatedNote(db: Db, note: Note, content: string): void {
  insertEntries(db, [noteEntity(note, content)]);
}

// indexes a note from its markdown, for a write that has it in hand; indexNoteFiles reads the files
export function indexNoteContent(db: Db, note: Note, content: string): void {
  upsertIndexBatch(db, [noteEntity(note, content)]);
}

// drops the entries for these entities, e.g. synced rows that left scope; ids with no entry
// are ignored. One DELETE for the whole batch, like upsertIndexBatch.
export function removeFromIndex(db: Db, entityIds: IndexEntity['entityId'][]): void {
  if (entityIds.length === 0) return;

  // one parameter however many ids: sync drops a whole calendar's events at once (SyncWriter's
  // removeEventLinks and sweepCalendar), which can pass SQLite's limit of 32,766 parameters
  db.run(sql`DELETE FROM search_index WHERE entity_id IN ${jsonList(entityIds)}`);
}

// changes an entry's title and keeps its body; an entity with no entry is ignored
export function updateIndexedTitle(db: Db, entityId: IndexEntity['entityId'], title: string): void {
  db.run(sql`UPDATE search_index SET title = ${title} WHERE entity_id = ${entityId}`);
}

/**
 * The entries of these tasks, each with its provider key (ENG-123) when it has a link with one, in
 * any state: a detached task still shows its key, so it is still found by it. The key lives on
 * the link, so one query reads the keys of the whole batch.
 */
function taskEntities(db: Db, rows: Pick<Task, 'id' | 'title' | 'description'>[]): IndexEntity[] {
  if (rows.length === 0) return [];
  const keys = new Map<string, string>();
  const ids = rows.map(({ id }) => id);
  for (let i = 0; i < ids.length; i += KEY_LOOKUP_CHUNK) {
    for (const { taskId, key } of db
      .select({ taskId: externalLinks.taskId, key: externalLinks.externalKey })
      .from(externalLinks)
      .where(
        and(
          inArray(externalLinks.taskId, ids.slice(i, i + KEY_LOOKUP_CHUNK)),
          isNotNull(externalLinks.externalKey),
        ),
      )
      .all()) {
      keys.set(taskId!, key!);
    }
  }
  return rows.map((task) => taskEntity(task, keys.get(task.id) ?? ''));
}

/** replaces these entities' entries, or adds those that have none */
export function upsertIndexBatch(db: Db, entities: IndexEntity[]): void {
  if (entities.length === 0) return;

  // search_index is a plain (non-content-linked) fts5 table, so there's no
  // rowid tied to entityId to UPSERT against — clear out any existing rows
  // for these entities first, then insert the current versions. entity_id
  // alone is enough to match on: ids are generated per-entity-type-prefixed
  // uuidv7s (see @common/ids), so they're globally unique across every
  // entity type already, the same guarantee the rest of the schema relies
  // on — no need to also filter on entity_type here.
  const entityIds = sql.join(
    entities.map(({ entityId }) => sql`${entityId}`),
    sql.raw(', '),
  );
  const deleteQuery = sql`DELETE FROM search_index WHERE entity_id IN (${entityIds})`;

  db.transaction((tx) => {
    tx.run(deleteQuery);
    insertEntries(tx, entities);
  });
}

/** inserts entries for entities that have none */
export function insertEntries(db: Db, entities: IndexEntity[]): void {
  for (let i = 0; i < entities.length; i += INSERT_CHUNK) {
    db.run(insertQuery(entities.slice(i, i + INSERT_CHUNK)));
  }
}

function insertQuery(entities: IndexEntity[]): SQL {
  const valueRows = sql.join(
    entities.map(
      ({ title, body, key, entityId, entityType }) =>
        sql`(${title}, ${body}, ${key}, ${entityId}, ${entityType})`,
    ),
    sql.raw(', '),
  );
  return sql`INSERT INTO search_index (title, body, key, entity_id, entity_type) VALUES ${valueRows}`;
}
