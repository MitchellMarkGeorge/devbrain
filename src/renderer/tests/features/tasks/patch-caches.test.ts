import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { TaskId, WorkspaceId } from '@common/ids';
import { TaskStatus } from '@common/types';
import { createWorkspaceApi } from '@renderer/ipc';
import { patchTaskInCaches } from '@renderer/features/tasks/api/queries';
import { fakeTask } from '../../routing/fake-tasks';

// An optimistic write shows at once wherever a cached read holds the task, under the workspace's
// keys: missed, the row would stay as it was until the refetch, with nothing failing.

const { trpc } = createWorkspaceApi('wsp_work' as WorkspaceId);
const ID = 'tsk_1' as TaskId;

describe('patchTaskInCaches', () => {
  it('patches the task itself, a page and an infinite list, and puts them back', async () => {
    const queryClient = new QueryClient();
    const task = fakeTask(ID, 'Fix login', { status: TaskStatus.NOT_STARTED });
    const page = { items: [task], nextCursor: null };
    const keys = {
      one: trpc.tasks.get.queryKey({ id: ID }),
      page: trpc.tasks.list.queryKey({ limit: 5 }),
      pages: trpc.tasks.list.infiniteQueryKey({ limit: 100 }),
    };
    queryClient.setQueryData(keys.one, task);
    queryClient.setQueryData(keys.page, page);
    queryClient.setQueryData(keys.pages, { pages: [page], pageParams: [null] });
    const statuses = () => [
      queryClient.getQueryData(keys.one)?.status,
      queryClient.getQueryData(keys.page)?.items[0].status,
      queryClient.getQueryData(keys.pages)?.pages[0].items[0].status,
    ];

    const rollback = await patchTaskInCaches(queryClient, [ID], { status: TaskStatus.COMPLETED });
    expect(statuses()).toEqual(Array(3).fill(TaskStatus.COMPLETED));
    rollback();
    expect(statuses()).toEqual(Array(3).fill(TaskStatus.NOT_STARTED));
  });
});
