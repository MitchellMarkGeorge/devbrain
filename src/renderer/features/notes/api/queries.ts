import { queryOptions } from '@tanstack/react-query';
import type { NoteId } from '@common/ids';
import { TaskStatus, type NoteListItem, type Page } from '@common/types';
import type { WorkspaceApi } from '@renderer/ipc';
import type { NoteListInput } from './search';

// The notes pages' reads (docs/renderer/implementation-plan.md, "How the infinite lists work"). Each
// takes the workspace's client: a component's `useWorkspaceApi()`, a loader's context.

/** The notes list (`notes.list`), paged by core's cursor. */
export function noteListQuery({ trpc }: WorkspaceApi, input: NoteListInput) {
  return trpc.notes.list.infiniteQueryOptions(input, {
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * A group of the grouped list (`notes.list` for its days): its first `pages` pages as one list, so
 * the groups are one `useQueries` and "Show more" asks for one page more. Under `notes.list`'s key,
 * so a change to notes refetches it.
 */
export function noteGroupQuery({ trpc, ipc }: WorkspaceApi, input: NoteListInput, pages: number) {
  return queryOptions({
    queryKey: [...trpc.notes.list.queryKey(input), { pages }],
    queryFn: async (): Promise<Page<NoteListItem>> => {
      const items: NoteListItem[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < pages; page++) {
        const next = await ipc.notes.list.query({ ...input, cursor });
        items.push(...next.items);
        cursor = next.nextCursor;
        if (cursor === null) break;
      }
      return { items, nextCursor: cursor };
    },
  });
}

/**
 * A note's markdown (`notes.readContent`): never stale. No change refetches it, and the note's
 * editor writes each save into it (docs/editor.md), so a page opened again reads its latest save
 * from the cache.
 */
export function noteContentQuery({ trpc }: WorkspaceApi, id: NoteId) {
  return trpc.notes.readContent.queryOptions({ id }, { staleTime: Infinity });
}

/** The tasks made from a note (`linkedNoteId`): its "3 tasks" pill and the popover it opens. */
export function noteTasksQuery({ trpc }: WorkspaceApi, id: NoteId) {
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
