import { describe, expect, it } from 'vitest';
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query';
import { taskListQuery, taskTreeQuery } from '@renderer/features/tasks/api/queries';
import { noteListQuery, noteTasksQuery } from '@renderer/features/notes/api/queries';
import { projectListQuery, projectNotesQuery } from '@renderer/features/projects/api/queries';
import { trashListQuery } from '@renderer/features/trash/api/queries';
import { createWorkspaceApi } from '@renderer/ipc';
import type { NoteId, ProjectId, WorkspaceId } from '@common/ids';

// The paged lists keep every page they load. A list that dropped its first pages (React Query's
// `maxPages`) stopped loading at that many pages, with no way to load the dropped ones again, so
// the tasks list ended at 1,000 rows (docs/performance.md).

const API = createWorkspaceApi('wsp_work' as WorkspaceId);

const LISTS = {
  'tasks.list': taskListQuery(API, { limit: 100 }),
  'tasks.tree': taskTreeQuery(API, { limit: 100 }),
  'notes.list': noteListQuery(API, { limit: 100 }),
  "a note's tasks": noteTasksQuery(API, 'nte_note' as NoteId),
  'projects.list': projectListQuery(API, { limit: 100 }),
  "a project's notes": projectNotesQuery(API, 'prj_project' as ProjectId),
  'archive.listArchived': trashListQuery(API, 'all'),
};

describe.each(Object.entries(LISTS))('%s', (_, options) => {
  it('keeps every page it loads, past ten', async () => {
    const queryClient = new QueryClient();
    // a source of 15 pages, each naming the next by its cursor
    const observer = new InfiniteQueryObserver(queryClient, {
      ...(options as object),
      queryFn: ({ pageParam }: { pageParam: unknown }) => {
        const page = typeof pageParam === 'string' ? Number(pageParam) : 0;
        return { items: [page], nextCursor: page < 14 ? String(page + 1) : null };
      },
    } as never);
    const unsubscribe = observer.subscribe(() => {});
    try {
      await observer.refetch();
      while (observer.getCurrentResult().hasNextPage) await observer.fetchNextPage();
      const pages = (observer.getCurrentResult().data as { pages: { items: number[] }[] }).pages;
      expect(pages.flatMap((page) => page.items)).toEqual([...Array(15).keys()]);
    } finally {
      unsubscribe();
      queryClient.clear();
    }
  });
});
