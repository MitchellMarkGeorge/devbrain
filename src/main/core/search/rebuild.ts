import type { NoteId } from '@common/ids';
import { LinkState } from '@common/types';
import { events } from '@main/db/schema/events';
import { externalLinks } from '@main/db/schema/integrations';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, inArray, isNotNull, isNull, not, sql, type SQL } from 'drizzle-orm';
import { hasLinkInState } from '../integrations/refs';
import type { WorkspaceScope } from '../scope';
import { jsonList, type Db } from '../shared/db';
import { markIndexBuilt } from '../shared/index-builds';
import { isAsRead, readNoteFiles } from '../shared/note-files';
import { eventEntity, noteEntity, projectEntity, searchableEvents, taskEntity } from './entries';
import { insertEntries, upsertIndexBatch } from './index-writes';
import type { IndexEntity, RebuildResult } from './types';

// The index writes that wait on note files. Each is a job, so closing the workspace waits for it.
// They ignore the job's signal: a note left out here would stay out of search until its next save.

// what they work with
export type SearchIndexing = Pick<WorkspaceScope, 'db' | 'jobs' | 'notesPath' | 'logger'>;

/**
 * Indexes these notes from their files, for notes coming back into search with no content in
 * hand, such as restored ones. Only notes still active once their files are read are indexed,
 * and a note whose content was saved meanwhile keeps that save's entry (isAsRead). A file that
 * can't be read keeps only its own note out. Returns the ids of the notes whose files couldn't be
 * read.
 */
export function indexNoteFiles(ws: SearchIndexing, ids: NoteId[]): Promise<NoteId[]> {
  return ws.jobs.run('restored notes index', async () => {
    if (ids.length === 0) return [];
    const read = await readNoteFiles(
      ws,
      and(inArray(notes.id, ids), isNull(notes.archivedAt)),
      'search',
    );
    ws.db.transaction((tx) => {
      const current = activeNotes(tx, inArray(notes.id, ids)).filter((note) =>
        isAsRead(read, note),
      );
      upsertIndexBatch(tx, noteEntities(current, read.contents));
    });
    return read.unreadable;
  });
}

/**
 * Rebuilds the whole index from the current rows and note files, to repair one that drifted.
 * Indexes what saves keep searchable: active tasks, projects and notes, and every event
 * except those whose provider item was removed and the overrides that read as their series
 * (`searchableEvents`). The old entries are replaced in one transaction,
 * once the note files are read, so searches see the old index until then. A note whose content was
 * saved meanwhile, or that was created or restored then, keeps the entry that write gave it
 * (isAsRead); one whose file can't be read is left out and reported. Marks the index built
 * (isSearchBuilt) in the same transaction. One rebuild runs at a time: a call while one runs gets
 * that one.
 */
export function rebuildSearch(
  ws: SearchIndexing & Pick<WorkspaceScope, 'now'>,
): Promise<RebuildResult> {
  return ws.jobs.shared('search index build', async () => {
    const read = await readNoteFiles(ws, isNull(notes.archivedAt), 'search');
    return ws.db.transaction((tx) => {
      const current = activeNotes(tx);
      const kept = current.filter((note) => !isAsRead(read, note)).map(({ id }) => id);
      const entities: IndexEntity[] = [
        ...allTaskEntities(tx),
        ...tx
          .select()
          .from(projects)
          .where(isNull(projects.archivedAt))
          .all()
          .map((project) => projectEntity(project)),
        ...searchableEvents(
          tx
            .select()
            .from(events)
            .where(not(hasLinkInState('event', events.id, LinkState.REMOVED)))
            .all(),
        ).indexed.map((event) => eventEntity(event)),
        ...noteEntities(
          current.filter((note) => isAsRead(read, note)),
          read.contents,
        ),
      ];

      tx.run(
        kept.length === 0
          ? sql`DELETE FROM search_index`
          : sql`DELETE FROM search_index WHERE entity_id NOT IN ${jsonList(kept)}`,
      );
      insertEntries(tx, entities);
      markIndexBuilt(tx, 'search', ws.now());
      const [[indexed]] = tx.values<[number]>(sql`SELECT count(*) FROM search_index`);
      return { indexed, unreadableNoteIds: read.unreadable };
    });
  });
}

// every active task's entry: the keys of every task link read at once
function allTaskEntities(db: Db): IndexEntity[] {
  const keys = new Map(
    db
      .select({ taskId: externalLinks.taskId, key: externalLinks.externalKey })
      .from(externalLinks)
      .where(and(isNotNull(externalLinks.taskId), isNotNull(externalLinks.externalKey)))
      .all()
      .map(({ taskId, key }) => [taskId!, key!]),
  );
  return db
    .select()
    .from(tasks)
    .where(isNull(tasks.archivedAt))
    .all()
    .map((task) => taskEntity(task, keys.get(task.id) ?? ''));
}

// the active notes as they are now (those matching `condition`), with what isAsRead compares
function activeNotes(db: Db, condition?: SQL) {
  return db
    .select({ id: notes.id, title: notes.title, contentHash: notes.contentHash })
    .from(notes)
    .where(and(condition, isNull(notes.archivedAt)))
    .all();
}

// the entries of the notes whose files were read: their title as it is now, their body as read
function noteEntities(
  current: { id: NoteId; title: string }[],
  contents: Map<NoteId, string>,
): IndexEntity[] {
  return current.flatMap((note) => {
    const content = contents.get(note.id);
    return content === undefined ? [] : [noteEntity(note, content)];
  });
}
