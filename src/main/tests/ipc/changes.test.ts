import { archiveTask } from '@main/core/archive';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { IpcMainInvokeEvent } from 'electron';
import type { AppEventName, AppEvents } from '@common/ipc/app-events';
import type { IpcResult } from '@common/ipc/types';

import { DEFAULT_CALENDAR_ID, setCalendarVisible } from '@main/core/calendars';
import { recordView } from '@main/core/recents';
import { setTaskFavorite } from '@main/core/favorites';
import { getSetting, setSetting } from '@main/core/settings';
import { ChangeTracker, entitiesOfChange } from '@main/ipc/changes';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { t } from '@main/ipc/trpc';
import { wsProcedure } from '@main/ipc/procedures';
import { invokeHandler, resetElectronMock } from '../__mocks__/electron';
import {
  createWorkspace,
  openWorkspaceId,
  tempDevBrain,
  testContext,
  openWorkspace,
} from './helpers';
import { toDateString } from '@common/dates';
import { createEvent, deleteOccurrence } from '@main/core/events';
import { createTask, updateTask } from '@main/core/tasks';
import { createProject } from '@main/core/projects';
import { createNote } from '@main/core/notes';
import type { AppScope, OpenWorkspace } from '@main/core';
import { currentWorkspace, getWorkspace } from '@main/core/workspace';

// What reaches the renderer when core changes rows: the change tracker over a real DevBrain folder,
// through the transport.

let app: AppScope;
let cleanup: () => Promise<void>;
let tracker: ChangeTracker;
// a new one per test: a previous test's tracker may still send what its cleanup changed
let sendToWindows: Mock<
  (name: AppEventName, payload: AppEvents[AppEventName], skipWindow?: unknown) => void
>;

const DUE = new Date('2026-11-02T00:00:00.000Z');
const DUE_DAY = toDateString(DUE);

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
  await openWorkspace(app, await createWorkspace(app, 'Work'));
  sendToWindows = vi.fn();
  tracker = new ChangeTracker(sendToWindows);
  tracker.watch(app);
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

function workspace(): OpenWorkspace {
  return currentWorkspace(app)!;
}

// the app's routes, and two that do what a test passes them, against the open workspace
let action: (ws: OpenWorkspace) => unknown;
const testRouter = t.router({
  ...appRouter._def.record,
  act: wsProcedure.mutation(({ ctx }) => action(ctx.workspace)),
  peek: wsProcedure.query(({ ctx }) => action(ctx.workspace)),
});

function attach() {
  attachRouter(testRouter, { createContext: testContext(app), changeTracker: tracker });
}

function act(
  run: (ws: OpenWorkspace) => unknown,
  sender: unknown = undefined,
  type: 'mutation' | 'query' = 'mutation',
) {
  action = run;
  const event = { sender } as IpcMainInvokeEvent;
  return invokeHandler('ipc:call', event, {
    path: type === 'mutation' ? 'act' : 'peek',
    type,
    input: undefined,
    workspaceId: openWorkspaceId(),
  }) as Promise<IpcResult<unknown>>;
}

// the db.changes events sent so far, with the window each skipped
function sentChanges() {
  return sendToWindows.mock.calls
    .filter(([name]) => name === 'db.changes')
    .map(([, payload, skipWindow]) => ({
      entities: (payload as AppEvents['db.changes']).entities,
      skipWindow,
    }));
}

// background changes are batched per turn of the event loop and sent at its end
function afterBackgroundBatchSent() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

describe('a mutation', () => {
  beforeEach(() => attach());

  it("reports a change of the app's settings, so the settings refetch", async () => {
    const result = await act(() =>
      setSetting(app, 'settings', {
        ...getSetting(app, 'settings'),
        theme: 'light',
      }),
    );

    expect(result.changed).toEqual(['settings']);
  });

  it("returns a cascade's entities in its own response, and sends them only to the other windows", async () => {
    const task = createTask(workspace().scope, { title: 'Ship', dueDate: DUE_DAY });
    await createNote(workspace().scope, { title: 'Plan', linkedTaskId: task.id });
    await afterBackgroundBatchSent();
    sendToWindows.mockReset();

    const result = await act((ws) => archiveTask(ws.scope, task.id), 'window-a');

    expect(result).toMatchObject({ ok: true });
    expect([...result.changed].sort()).toEqual(['note', 'task']);
    // the other windows learn of it as an event; the caller already has it
    expect(sentChanges()).toEqual([{ entities: result.changed, skipWindow: 'window-a' }]);
  });

  it('returns what it changed after an await, as note content saves do', async () => {
    const result = await act((ws) => createNote(ws.scope, { title: 'Later' }));

    expect(result.changed).toEqual(['note']);
  });

  it('returns what committed before it failed', async () => {
    const task = createTask(workspace().scope, { title: 'Ship', dueDate: DUE_DAY });

    const result = await act((ws) => {
      setTaskFavorite(ws.scope, task.id, true);
      throw new Error('after the commit');
    });

    expect(result).toMatchObject({ ok: false, changed: ['task'] });
  });

  it('reports a view as recent alone, so the lists of that entity are not refetched', async () => {
    const task = createTask(workspace().scope, { title: 'Ship', dueDate: DUE_DAY });

    const result = await act((ws) => recordView(ws.scope, task.id));

    expect(result.changed).toEqual(['recent']);
  });

  it('reports a calendar shown or hidden', async () => {
    const result = await act((ws) => setCalendarVisible(ws.scope, DEFAULT_CALENDAR_ID, false));

    expect(result.changed).toEqual(['calendar']);
  });

  it('leaves a query untracked, so what one changed is sent in the background', async () => {
    const result = await act(
      (ws) => setCalendarVisible(ws.scope, DEFAULT_CALENDAR_ID, false),
      'w',
      'query',
    );

    expect(result).toMatchObject({ ok: true, changed: [] });
    await afterBackgroundBatchSent();
    expect(sentChanges()).toEqual([{ entities: ['calendar'], skipWindow: undefined }]);
  });

  it('sends what it left running once it has answered in the background, not in its response', async () => {
    let startLater!: () => void;
    const started = new Promise<void>((resolve) => (startLater = resolve));

    // like a connect whose sync run outlives it: the work inherits the mutation's async context
    const result = await act((ws) => {
      started.then(() => createTask(ws.scope, { title: 'Synced', dueDate: DUE_DAY }));
      return null;
    });
    startLater();
    // the task is written in the microtask after this, which then schedules the send
    await started;
    await afterBackgroundBatchSent();

    expect(result.changed).toEqual([]);
    expect(sentChanges()).toEqual([{ entities: ['task'], skipWindow: undefined }]);
  });

  it('leaves out what something else changed while it waited', async () => {
    let resume!: () => void;
    const waiting = new Promise<void>((resolve) => (resume = resolve));

    const pending = act(async (ws) => {
      await waiting;
      createEvent(ws.scope, { title: 'Standup', startAt: DUE, endAt: DUE });
    });
    // a sync page, say, committing while the call awaits its file write
    createProject(workspace().scope, { title: 'Elsewhere', dueDate: DUE_DAY });
    resume();
    const result = await pending;

    expect(result.changed).toEqual(['event']);
    await afterBackgroundBatchSent();
    expect(sentChanges()).toContainEqual({ entities: ['project'], skipWindow: undefined });
  });
});

describe('changes outside any mutation', () => {
  it('are batched into one db.changes per turn of the event loop', async () => {
    const ws = workspace();

    const task = createTask(ws.scope, { title: 'One', dueDate: DUE_DAY });
    updateTask(ws.scope, task.id, { title: 'Two' });
    createEvent(ws.scope, { title: 'Standup', startAt: DUE, endAt: DUE });
    expect(sentChanges()).toEqual([]);

    await afterBackgroundBatchSent();
    expect(sentChanges()).toEqual([{ entities: ['task', 'event'], skipWindow: undefined }]);

    setCalendarVisible(ws.scope, DEFAULT_CALENDAR_ID, false);
    await afterBackgroundBatchSent();
    expect(sentChanges()).toEqual([
      { entities: ['task', 'event'], skipWindow: undefined },
      { entities: ['calendar'], skipWindow: undefined },
    ]);
  });

  it("send an event write's moved or cleared links as notes and tasks", async () => {
    const ws = workspace();
    const series = createEvent(ws.scope, {
      title: '1:1',
      startAt: DUE,
      endAt: DUE,
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    createTask(ws.scope, {
      title: 'Follow up',
      linkedEventId: series.id,
      linkedEventOriginalStart: DUE,
    });
    await afterBackgroundBatchSent();

    deleteOccurrence(ws.scope, { seriesId: series.id, originalStartAt: DUE }, 'this');
    await afterBackgroundBatchSent();

    expect(sentChanges().at(-1)).toEqual({ entities: ['event', 'task'], skipWindow: undefined });
  });

  it('send nothing once the tracker stops watching', async () => {
    tracker.watch(app)();
    createTask(workspace().scope, { title: 'Unseen', dueDate: DUE_DAY });
    await afterBackgroundBatchSent();

    expect(sentChanges()).toEqual([]);
  });
});

describe('switching workspace', () => {
  it('sends workspace.changed for each step, opening first, and follows the new workspace', async () => {
    const old = workspace();
    const next = await createWorkspace(app, 'Home');

    await openWorkspace(app, next);

    expect(
      sendToWindows.mock.calls
        .filter(([name]) => name === 'workspace.changed')
        .map(([, payload]) => payload),
    ).toEqual([
      // the new one opening while the old one is still open, then the old one closed, then open
      { id: old.scope.info.id, opening: next },
      { id: null, opening: next },
      { id: next, opening: null },
    ]);
    await afterBackgroundBatchSent();
    sendToWindows.mockReset();
    createTask(workspace().scope, { title: 'Here', dueDate: DUE_DAY });
    await afterBackgroundBatchSent();
    expect(sentChanges()).toEqual([{ entities: ['task'], skipWindow: undefined }]);
    expect(old).not.toBe(workspace());
  });

  it('returns workspace in the switching mutation, and sends workspace.changed to every window', async () => {
    attach();
    const next = await createWorkspace(app, 'Home');
    const event = { sender: 'window-a' } as unknown as IpcMainInvokeEvent;

    const result = (await invokeHandler('ipc:call', event, {
      path: 'workspaces.open',
      type: 'mutation',
      input: { id: next },
    })) as IpcResult<unknown>;

    expect(result).toMatchObject({ ok: true, changed: ['workspace'] });
    expect(sendToWindows).toHaveBeenCalledWith('workspace.changed', { id: next, opening: null });
  });

  it('says nothing is opening once an open fails', async () => {
    const next = await createWorkspace(app, 'Home');
    // its database can't be opened
    await fs.writeFile(path.join(getWorkspace(app, next).path, 'db.sqlite'), 'not a db');

    await expect(openWorkspace(app, next)).rejects.toThrow();

    expect(sendToWindows).toHaveBeenLastCalledWith('workspace.changed', {
      id: null,
      opening: null,
    });
  });

  it('reports a new workspace, which core announces, without saying the open one changed', async () => {
    attach();

    const result = (await invokeHandler('ipc:call', {} as IpcMainInvokeEvent, {
      path: 'workspaces.create',
      type: 'mutation',
      input: { name: 'Side', color: '#000000' },
    })) as IpcResult<unknown>;

    expect(result).toMatchObject({ ok: true, changed: ['workspace'] });
    expect(sendToWindows.mock.calls.filter(([name]) => name === 'workspace.changed')).toEqual([]);
  });

  it('reports a renamed open workspace without saying another one opened, and keeps following it', async () => {
    attach();
    const open = workspace();

    const result = (await invokeHandler('ipc:call', {} as IpcMainInvokeEvent, {
      path: 'workspaces.update',
      type: 'mutation',
      input: { id: open.scope.info.id, name: 'Renamed' },
    })) as IpcResult<unknown>;

    expect(result).toMatchObject({ ok: true, changed: ['workspace'] });
    expect(sendToWindows.mock.calls.filter(([name]) => name === 'workspace.changed')).toEqual([]);
    expect(workspace()).toBe(open);
    expect(open.scope.info.name).toBe('Renamed');

    // still listening to its services
    await afterBackgroundBatchSent();
    sendToWindows.mockReset();
    createTask(workspace().scope, { title: 'After', dueDate: DUE_DAY });
    await afterBackgroundBatchSent();
    expect(sentChanges()).toEqual([{ entities: ['task'], skipWindow: undefined }]);
  });
});

describe('the entities of each change', () => {
  const none = { taskIds: [], projectIds: [], noteIds: [] };

  it('names what an archive cascaded to', () => {
    expect(
      entitiesOfChange({ area: 'archive', type: 'archived', ...none, taskIds: ['tsk_1' as never] }),
    ).toEqual(['task']);
    expect(
      entitiesOfChange({
        area: 'archive',
        type: 'restored',
        taskIds: ['tsk_1' as never],
        projectIds: ['prj_1' as never],
        noteIds: ['nte_1' as never],
      }),
    ).toEqual(['task', 'project', 'note']);
  });

  it('names what emptying the trash deleted, and the kinds of rows that lost a link', () => {
    const emptied = {
      area: 'archive' as const,
      type: 'emptied' as const,
      ...none,
      unlinkedTaskIds: [],
      unlinkedNoteIds: [],
    };
    expect(entitiesOfChange(emptied)).toEqual([]);
    expect(entitiesOfChange({ ...emptied, noteIds: ['nte_1' as never] })).toEqual(['note']);
    // a project that went leaves its tasks and notes without one
    expect(
      entitiesOfChange({
        ...emptied,
        projectIds: ['prj_1' as never],
        unlinkedTaskIds: ['tsk_1' as never],
        unlinkedNoteIds: ['nte_1' as never],
      }),
    ).toEqual(['task', 'project', 'note']);
  });

  it('names what a delete removed, and the kinds of rows that lost a link to it', () => {
    const task = { area: 'task', type: 'updated' } as never;
    expect(entitiesOfChange(task)).toEqual(['task']);
    expect(
      entitiesOfChange({
        area: 'task',
        type: 'deleted',
        taskIds: ['tsk_1' as never],
        unlinkedNoteIds: [],
      }),
    ).toEqual(['task']);
    expect(
      entitiesOfChange({
        area: 'task',
        type: 'deleted',
        taskIds: ['tsk_1' as never],
        unlinkedNoteIds: ['nte_1' as never],
      }),
    ).toEqual(['task', 'note']);
    expect(entitiesOfChange({ area: 'event', type: 'updated' } as never)).toEqual(['event']);
    // links an event write moved are the notes' and tasks'
    expect(
      entitiesOfChange({
        area: 'event',
        type: 'links_changed',
        noteIds: ['nte_1' as never],
        taskIds: [],
      }),
    ).toEqual(['note']);
    expect(
      entitiesOfChange({
        area: 'event',
        type: 'links_changed',
        noteIds: ['nte_1' as never],
        taskIds: ['tsk_1' as never],
      }),
    ).toEqual(['note', 'task']);
    expect(entitiesOfChange({ area: 'project', type: 'created' } as never)).toEqual(['project']);
    expect(
      entitiesOfChange({
        area: 'project',
        type: 'deleted',
        projectId: 'prj_1' as never,
        unfiledTaskIds: ['tsk_1' as never],
        unfiledNoteIds: ['nte_1' as never],
      }),
    ).toEqual(['project', 'task', 'note']);
    expect(entitiesOfChange({ area: 'note', type: 'updated' } as never)).toEqual(['note']);
    expect(
      entitiesOfChange({
        area: 'note',
        type: 'deleted',
        noteId: 'nte_1' as never,
        linkedTaskId: null,
        unlinkedTaskIds: ['tsk_1' as never],
      }),
    ).toEqual(['note', 'task']);
    // a task note: its task has none now
    expect(
      entitiesOfChange({
        area: 'note',
        type: 'deleted',
        noteId: 'nte_1' as never,
        linkedTaskId: 'tsk_1' as never,
        unlinkedTaskIds: [],
      }),
    ).toEqual(['note', 'task']);
    expect(
      entitiesOfChange({
        area: 'note',
        type: 'deleted',
        noteId: 'nte_1' as never,
        linkedTaskId: null,
        unlinkedTaskIds: [],
      }),
    ).toEqual(['note']);
  });

  it('maps mentions: what links to the targets changed, and nothing for no targets', () => {
    expect(
      entitiesOfChange({ area: 'mention', type: 'changed', targetIds: ['tsk_1' as never] }),
    ).toEqual(['mention']);
    expect(entitiesOfChange({ area: 'mention', type: 'changed', targetIds: [] })).toEqual([]);
  });

  it('maps favorites, task links and integrations', () => {
    expect(
      entitiesOfChange({
        area: 'favorite',
        type: 'unfavorited',
        entityType: 'events',
        id: 'evt_1' as never,
      }),
    ).toEqual(['event']);
    expect(
      entitiesOfChange({
        area: 'taskLink',
        type: 'reattached',
        taskId: 'tsk_1' as never,
        taskIds: [],
        changed: ['task', 'project'],
      } as never),
    ).toEqual(['task', 'task', 'project']);
    expect(
      entitiesOfChange({
        area: 'taskLink',
        type: 'kept_local',
        integrationId: 'int_1' as never,
        taskIds: ['tsk_1' as never],
      }),
    ).toEqual(['task']);
    const disconnected = entitiesOfChange({
      area: 'integration',
      type: 'disconnected',
      changed: ['task', 'event'],
    } as never);
    expect(disconnected).toEqual(['integration', 'externalSource', 'task', 'event']);
    expect(entitiesOfChange({ area: 'integration', type: 'source_changed' } as never)).toEqual([
      'integration',
      'externalSource',
    ]);
  });
});
