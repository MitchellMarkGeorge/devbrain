import { describe, expect, it } from 'vitest';
import type { TaskId, WorkspaceId } from '@common/ids';
import { trpc, createWorkspaceApi } from '@renderer/ipc';
import { readRouteKey } from '@renderer/ipc/query-keys';

// Keys as the clients really make them, so a change to tRPC's shape for them fails here: read
// wrongly, a changed row would stay on screen as it was, with no error.

const WORK = 'wsp_work' as WorkspaceId;
const HOME = 'wsp_home' as WorkspaceId;
const work = createWorkspaceApi(WORK).trpc;
const id = 'tsk_1' as TaskId;

describe('readRouteKey', () => {
  it("reads a workspace's client's keys: whose they are, the route and its input", () => {
    const task = { workspaceId: WORK, path: ['tasks', 'get'], input: { id } };
    expect(readRouteKey(work.tasks.get.queryKey({ id }))).toEqual(task);
    expect(readRouteKey(work.tasks.get.queryOptions({ id }).queryKey)).toEqual(task);
    expect(readRouteKey(work.tasks.list.infiniteQueryKey({ limit: 5 }))).toEqual({
      workspaceId: WORK,
      path: ['tasks', 'list'],
      input: { limit: 5 },
    });
    // a route with no input, a router's keys, and a key with more after it (a group's pages)
    expect(readRouteKey(work.calendars.list.queryKey())).toMatchObject({
      path: ['calendars', 'list'],
      input: undefined,
    });
    expect(readRouteKey(work.timeBlocks.pathKey())).toMatchObject({ path: ['timeBlocks'] });
    expect(readRouteKey([...work.tasks.get.queryKey({ id }), { pages: 2 }])).toEqual(task);
  });

  it("reads the app's client's keys, which name no workspace", () => {
    const settings = { workspaceId: null, path: ['settings', 'get'], input: undefined };
    expect(readRouteKey(trpc.settings.get.queryKey())).toEqual(settings);
    // one word long, but no workspace's id
    expect(readRouteKey(trpc.workspaces.pathKey())).toMatchObject({
      workspaceId: null,
      path: ['workspaces'],
    });
  });

  it('reads no route in a key that is not one', () => {
    expect(readRouteKey(['group', 1])).toEqual({ workspaceId: null, path: [], input: undefined });
    expect(readRouteKey([])).toMatchObject({ path: [] });
  });

  it('two workspaces share no key', () => {
    const home = createWorkspaceApi(HOME).trpc;
    expect(work.tasks.get.queryKey({ id })).not.toEqual(home.tasks.get.queryKey({ id }));
    expect(work.integrations.connect.mutationKey()).not.toEqual(
      home.integrations.connect.mutationKey(),
    );
  });
});
