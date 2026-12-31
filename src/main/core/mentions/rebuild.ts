import { LinkState, type MentionSourceId } from '@common/types';
import { events } from '@main/db/schema/events';
import { mentions, occurrenceMentions } from '@main/db/schema/mentions';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { not, notInArray, type SQLWrapper } from 'drizzle-orm';
import { hasLinkInState } from '../integrations/refs';
import type { WorkspaceScope } from '../scope';
import { jsonList } from '../shared/db';
import { markIndexBuilt } from '../shared/index-builds';
import { isAsRead, readNoteFiles } from '../shared/note-files';
import { rowsOf } from './rows';

// rows per INSERT in a rebuild, well under SQLite's limit on bound parameters
const INSERT_CHUNK = 500;

/**
 * Indexes every task, project, event and note again, trashed ones included, reading each note's
 * file. Synced items are left out, as indexMentions leaves them.
 * A note whose content was saved while the files were read keeps what that save indexed (isAsRead),
 * and one whose file can't be read keeps its rows. Everything else is read in the transaction that
 * writes, so it is current, and what was deleted meanwhile isn't there. Marks the index built
 * (isMentionsBuilt) in the same transaction. Resolves to the number of rows. A job, which closing
 * the workspace waits for; it ignores its signal. One rebuild runs at a time: a call while one runs
 * gets that one.
 */
export function rebuildMentions(
  ws: Pick<WorkspaceScope, 'db' | 'jobs' | 'notesPath' | 'logger' | 'now'>,
): Promise<number> {
  return ws.jobs.shared('mentions index build', async () => {
    const read = await readNoteFiles(ws, undefined, 'mentions');
    return ws.db.transaction((tx) => {
      const current = tx.select({ id: notes.id, contentHash: notes.contentHash }).from(notes).all();
      const kept: MentionSourceId[] = [
        ...current.filter((note) => !isAsRead(read, note)).map(({ id }) => id),
        ...read.unreadable,
      ];
      const contents = current
        .filter((note) => isAsRead(read, note))
        .map(({ id }): [MentionSourceId, string | null] => [id, read.contents.get(id) ?? null]);
      if (kept.length === 0) {
        tx.delete(mentions).run();
        tx.delete(occurrenceMentions).run();
      } else {
        tx.delete(mentions)
          .where(notInArray(mentions.mentionedInId, jsonList(kept)))
          .run();
        tx.delete(occurrenceMentions)
          .where(notInArray(occurrenceMentions.mentionedInId, jsonList(kept)))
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
      const rows = texts.filter(([, text]) => text).map(([id, text]) => rowsOf(tx, id, text!));
      const items = rows.flatMap((row) => row.items);
      const occurrences = rows.flatMap((row) => row.occurrences);
      for (let i = 0; i < items.length; i += INSERT_CHUNK) {
        tx.insert(mentions)
          .values(items.slice(i, i + INSERT_CHUNK))
          .run();
      }
      for (let i = 0; i < occurrences.length; i += INSERT_CHUNK) {
        tx.insert(occurrenceMentions)
          .values(occurrences.slice(i, i + INSERT_CHUNK))
          .run();
      }
      markIndexBuilt(tx, 'mentions', ws.now());
      return (
        tx.select({ id: mentions.mentionedInId }).from(mentions).all().length +
        tx.select({ id: occurrenceMentions.mentionedInId }).from(occurrenceMentions).all().length
      );
    });
  });
}
