import type { NoteId } from '@common/ids';
import { TaskStatus } from '@common/types';
import { trpc } from '@renderer/ipc';
import { noteFileProblemOf } from '../lib/file-problems';
import type { NoteListInput } from './search';

// The notes pages' reads (docs/renderer/implementation-plan.md, "How the infinite lists work").

/** The notes list (`notes.list`), paged by core's cursor. */
export function noteListQuery(input: NoteListInput) {
  return trpc.notes.list.infiniteQueryOptions(input, {
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * A note's markdown (`notes.readContent`): never stale. No change refetches it, and the note's
 * editor writes each save into it (docs/editor.md), so a page opened again reads its latest save
 * from the cache. A file that is missing or can't be read (noteFileProblemOf) fails at once, with
 * no retries, and stays failed when the editor mounts: the page's loader read it a moment ago, and
 * the note shows why (NoteFileProblem), which reads it again when asked. Opening the note again
 * reads it again, as the failed read has no data.
 */
export function noteContentQuery(id: NoteId) {
  return trpc.notes.readContent.queryOptions(
    { id },
    {
      staleTime: Infinity,
      retry: (failures, error) => noteFileProblemOf(error) === null && failures < 3,
      retryOnMount: false,
    },
  );
}

/** The tasks made from a note (`linkedNoteId`): its "3 tasks" pill and the popover it opens. */
export function noteTasksQuery(id: NoteId) {
  return trpc.tasks.list.infiniteQueryOptions(
    { filter: { noteId: id }, sort: { sortBy: 'createdAt', direction: 'asc' }, limit: 100 },
    { getNextPageParam: (page) => page.nextCursor },
  );
}

/** "2 tasks, 1 in progress": the tasks made from a note, for its pill and its task note card. */
export function tasksSummary(statuses: readonly TaskStatus[]): string | undefined {
  if (statuses.length === 0) return undefined;
  const started = statuses.filter((status) => status === TaskStatus.IN_PROGRESS).length;
  const count = `${statuses.length} ${statuses.length === 1 ? 'task' : 'tasks'}`;
  return started > 0 ? `${count}, ${started} in progress` : count;
}
