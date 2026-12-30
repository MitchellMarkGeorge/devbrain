import type { NoteId } from '@common/ids';
import type { WorkspaceScope } from '../scope';

/**
 * Runs `work` in the note's turn: once everything asked for earlier of the note's file (content
 * saves, title rewrites, a delete) has settled, however it did. What a note's file holds and what
 * its row and its index entries say come from one write each this way, in the order asked.
 *
 * It is a job, so closing the workspace waits for it. The work is given no signal, as all of it must
 * finish: a save stopped between its file and its row would leave the file ahead of the row. One
 * waiting its turn when the workspace closes still runs. One asked for once the jobs are shut down
 * is refused with a WorkspaceClosedError before it touches the file.
 */
export function inNoteOrder<T>(
  { jobs }: Pick<WorkspaceScope, 'jobs'>,
  id: NoteId,
  work: () => Promise<T>,
): Promise<T> {
  return jobs.inOrder(`note:${id}`, () => work());
}
