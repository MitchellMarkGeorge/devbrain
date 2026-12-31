import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { AppEventName, AppEvents } from '@common/ipc/app-events';
import type { TaskId } from '@common/ids';
import { TaskStatus, type TimeBlock } from '@common/types';

import { ChangeTracker } from '@main/ipc/changes';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext, openWorkspace } from './helpers';
import { createTask, updateTaskStatus } from '@main/core/tasks';
import type { AppScope, OpenWorkspace } from '@main/core';
import { currentWorkspace } from '@main/core/workspace';

// The time block routes end to end, through the transport and the change tracker, over a real
// DevBrain folder: what each returns, what it refuses, and which entities it reports changed.

let app: AppScope;
let cleanup: () => Promise<void>;
let sendToWindows: Mock<
  (name: AppEventName, payload: AppEvents[AppEventName], skipWindow?: unknown) => void
>;
let taskId: TaskId;

const TEN = new Date('2026-11-23T10:00:00.000Z');
const NOON = new Date('2026-11-23T12:00:00.000Z');
const DAY = {
  start: new Date('2026-11-23T00:00:00.000Z'),
  end: new Date('2026-11-24T00:00:00.000Z'),
};

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
  await openWorkspace(app, await createWorkspace(app, 'Work'));
  sendToWindows = vi.fn();
  const tracker = new ChangeTracker(sendToWindows);
  tracker.watch(app);
  attachRouter(appRouter, { createContext: testContext(app), changeTracker: tracker });
  taskId = createTask(workspace().scope, { title: 'Refresh token rotation' }).id;
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

function workspace(): OpenWorkspace {
  return currentWorkspace(app)!;
}

// what a call returned, for one that succeeded
async function data<T>(...args: Parameters<typeof call>): Promise<T> {
  const result = await call<T>(...args);
  if (!result.ok) throw new Error(`${args[0]} failed: ${JSON.stringify(result.error)}`);
  return result.data;
}

const mutate = <T = unknown>(path: string, input: unknown) => call<T>(path, input, 'mutation');

const listDay = () => data<TimeBlock[]>('timeBlocks.listBetween', DAY);

describe('the time block routes', () => {
  it('schedules time for a task, moves it and removes it, reporting timeBlock each time', async () => {
    const created = await mutate<TimeBlock>('timeBlocks.create', {
      taskId,
      startAt: TEN,
      endAt: NOON,
    });
    // one block, as the sheet of a scheduled time reads it
    if (!created.ok) throw new Error('not created');
    expect(await data<TimeBlock>('timeBlocks.get', { id: created.data.id })).toMatchObject({
      id: created.data.id,
      taskId,
      startAt: TEN,
    });
    expect(created).toMatchObject({
      ok: true,
      changed: ['timeBlock'],
      data: {
        taskId,
        startAt: TEN,
        endAt: NOON,
        task: { id: taskId, title: 'Refresh token rotation', status: TaskStatus.NOT_STARTED },
      },
    });
    if (!created.ok) throw new Error('create failed');
    const { id } = created.data;
    expect(await listDay()).toEqual([created.data]);
    expect(await data('timeBlocks.listForTask', { taskId })).toEqual([created.data]);

    const moved = await mutate('timeBlocks.update', { id, startAt: new Date(TEN.getTime() + 1) });
    expect(moved).toMatchObject({
      ok: true,
      changed: ['timeBlock'],
      data: { id, startAt: new Date(TEN.getTime() + 1), endAt: NOON },
    });

    expect(await mutate('timeBlocks.delete', { id })).toMatchObject({
      ok: true,
      changed: ['timeBlock'],
    });
    expect(await listDay()).toEqual([]);
  });

  it('refuses an end that is not after the start, a bad id and an unknown block', async () => {
    expect(await mutate('timeBlocks.create', { taskId, startAt: NOON, endAt: TEN })).toMatchObject({
      ok: false,
      error: { data: { code: 'invalid_input' } },
      changed: [],
    });
    expect(
      await mutate('timeBlocks.create', { taskId: 'evt_1', startAt: TEN, endAt: NOON }),
    ).toMatchObject({ ok: false, changed: [] });
    expect(await mutate('timeBlocks.delete', { id: 'tbk_missing' })).toMatchObject({
      ok: false,
      error: { data: { code: 'not_found' } },
    });
    expect(await listDay()).toEqual([]);
  });

  it("leaves out a trashed task's blocks, and reports the trash and the restore as task", async () => {
    await mutate('timeBlocks.create', { taskId, startAt: TEN, endAt: NOON });

    const trashed = await mutate('archive.archiveTask', { id: taskId });
    // what refetches the blocks: timeBlocks reads `task` (ENTITIES_READ_BY_ROUTE)
    expect(trashed).toMatchObject({ ok: true, changed: ['task'] });
    expect(await listDay()).toEqual([]);
    expect(await mutate('timeBlocks.create', { taskId, startAt: TEN, endAt: NOON })).toMatchObject({
      ok: false,
      error: { data: { code: 'already_archived' } },
    });

    expect(await mutate('archive.restoreTask', { id: taskId })).toMatchObject({
      ok: true,
      changed: ['task'],
    });
    expect(await listDay()).toHaveLength(1);
  });

  it("shows a block with its task's new title and status", async () => {
    await mutate('timeBlocks.create', { taskId, startAt: TEN, endAt: NOON });

    const renamed = await mutate('tasks.update', { id: taskId, title: 'Rotate refresh tokens' });
    expect(renamed).toMatchObject({ ok: true, changed: ['task'] });
    updateTaskStatus(workspace().scope, taskId, TaskStatus.COMPLETED);

    expect(await listDay()).toMatchObject([
      { task: { title: 'Rotate refresh tokens', status: TaskStatus.COMPLETED } },
    ]);
  });
});
