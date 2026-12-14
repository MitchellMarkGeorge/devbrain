import { trpc } from '@renderer/ipc';

const PAGE_SIZE = 20;

/**
 * Every workspace, a page at a time, in the order they were created: Choose workspace's list and
 * the workspace menu's. The list is paged, so it is never where one workspace is looked up: the
 * open one is `workspaces.current`, any other `workspaces.get`.
 */
export const workspacePagesOptions = () =>
  trpc.workspaces.list.infiniteQueryOptions(
    { limit: PAGE_SIZE },
    { getNextPageParam: (page) => page.nextCursor },
  );
