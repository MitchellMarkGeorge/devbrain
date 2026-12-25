import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import type { NoteId, ProjectId, TaskId, WorkspaceId } from '@common/ids';
import {
  LinkState,
  Provider,
  ProjectStatus,
  TaskStatus,
  type ArchivedEntity,
  type EmptyTrashResult,
} from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, startApp, stopApps } from './harness';

// The trash page: its rows by tab (in the URL), Restore with its Open toast, Delete asking first
// when the setting says so, Empty trash with its result, and the empty state.

const WORK = 'wsp_work' as WorkspaceId;
const TRASHED = new Date(2026, 10, 9, 9);

afterEach(() => stopApps());

// a row as archive.listArchived returns it, of the kind its id names
function archived(id: string, title: string, extra: Partial<ArchivedEntity> = {}): ArchivedEntity {
  const base = { title, archivedAt: TRASHED };
  const row: ArchivedEntity = id.startsWith('tsk')
    ? {
        ...base,
        id: id as TaskId,
        entityType: 'tasks',
        status: TaskStatus.NOT_STARTED,
        project: null,
        external: null,
      }
    : id.startsWith('prj')
      ? {
          ...base,
          id: id as ProjectId,
          entityType: 'projects',
          status: ProjectStatus.ACTIVE,
          color: null,
          external: null,
        }
      : { ...base, id: id as NoteId, entityType: 'notes', preview: null, project: null };
  return { ...row, ...extra } as ArchivedEntity;
}

function trashPage(search = '', items = SAMPLE, confirm = true) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.settings.confirmBeforeDeleting = confirm;
  const trash = items.map((item) => ({ ...item }));
  const drop = (id: unknown) =>
    trash.splice(
      trash.findIndex((item) => item.id === id),
      1,
    );
  main.routes.set('archive.listArchived', (args) => [
    {
      items: trash.filter(
        (item) =>
          !args.entityType || args.entityType === 'all' || item.entityType === args.entityType,
      ),
      nextCursor: null,
    },
    [],
  ]);
  // as core: a row no longer in the trash (a cascade took it) is not archived, or not found
  const inTrash = (id: unknown, code: 'not_archived' | 'not_found') => {
    if (!trash.some((item) => item.id === id)) throw FakeMain.error(code, `${String(id)}`);
  };
  for (const kind of ['Task', 'Project', 'Note']) {
    main.routes.set(`archive.restore${kind}`, (args) => {
      inTrash(args.id, 'not_archived');
      drop(args.id);
      return [undefined, [kind.toLowerCase() as 'task']];
    });
  }
  // gone from the trash, and from its own store, so its page's `get` is not found, as core's
  for (const kind of ['tasks', 'projects', 'notes'] as const) {
    main.routes.set(`${kind}.delete`, (args) => {
      inTrash(args.id, 'not_found');
      drop(args.id);
      const store = main.taskStores.get(WORK);
      const rows: { id: string }[] | undefined = store?.[kind];
      rows?.splice(
        rows.findIndex((item) => item.id === args.id),
        1,
      );
      return [{}, [kind.slice(0, -1) as 'task']];
    });
  }
  // the selection bar's: every row named leaves the trash in one call
  const selected = (args: Record<string, unknown>) =>
    ['taskIds', 'projectIds', 'noteIds'].flatMap((key) => args[key] as string[]);
  main.routes.set('archive.restoreMany', (args) => {
    for (const id of selected(args)) drop(id);
    return [args, ['task', 'project', 'note']];
  });
  main.routes.set('archive.deleteMany', (args) => {
    for (const id of selected(args)) drop(id);
    const result: EmptyTrashResult = {
      taskIds: args.taskIds as never,
      projectIds: args.projectIds as never,
      noteIds: args.noteIds as never,
      keptTaskIds: [],
      filesNotRemoved: [],
    };
    return [result, ['task', 'project', 'note']];
  });
  main.routes.set('archive.emptyTrash', () => {
    const result: EmptyTrashResult = {
      taskIds: trash
        .filter((i) => i.entityType === 'tasks' && i.id !== 'tsk_kept')
        .map((i) => i.id) as never,
      projectIds: trash.filter((i) => i.entityType === 'projects').map((i) => i.id) as never,
      noteIds: trash.filter((i) => i.entityType === 'notes').map((i) => i.id) as never,
      keptTaskIds: trash.filter((i) => i.id === 'tsk_kept').map((i) => i.id) as never,
      filesNotRemoved: [],
    };
    trash.splice(0, trash.length, ...trash.filter((i) => i.id === 'tsk_kept'));
    return [result, ['task', 'project', 'note']];
  });
  const app = startApp(main, { url: `/app/${WORK}/trash${search}` });
  return { main, app, drop };
}

const SAMPLE = [
  archived('prj_ai', 'AI Action Items'),
  archived('tsk_summary', 'Summarise sprint feedback'),
  archived('nte_retro', 'Sprint 14 retro'),
];

// the open selection bar, or null
const bar = () =>
  document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Selected items"]');

// ticks a row's checkbox
const select = (title: string) =>
  click(row(title)!.querySelector<HTMLElement>(`[role="checkbox"][aria-label="Select ${title}"]`)!);

// a Linear issue sync moved to the trash (deleted there, or out of what DevBrain syncs)
const REMOVED = {
  provider: Provider.LINEAR,
  state: LinkState.REMOVED,
  key: 'MIT-135',
  url: 'https://linear.app/x/issue/MIT-135',
  statusLabel: null,
  priorityLabel: null,
  lastSyncedAt: TRASHED,
};

// the open confirmation, or null
// a trashed item's page: its status under the title ("Trashed 3m ago"); Trash's rows have none
const trashedStatus = (container: HTMLElement) =>
  [...container.querySelectorAll('[role="status"]')]
    .map((element) => element.textContent ?? '')
    .find((text) => text.startsWith('Trashed '));
const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]');

const row = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-trash-id]')].find((el) =>
    el.textContent?.includes(title),
  );

// the reads of a deleted item's own `get` made after its delete was sent: none, as its page had gone
function asksAfterDelete(main: FakeMain, kind: 'tasks' | 'projects' | 'notes', id: string) {
  const sent = main.calls.findIndex((call) => call.path === `${kind}.delete`);
  return main.calls
    .slice(sent + 1)
    .filter((call) => call.path === `${kind}.get` && (call.input as { id?: unknown }).id === id);
}

describe('the trash page', () => {
  it('lists every kind, and one kind in ?tab', async () => {
    const { app, main } = trashPage();
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    expect(app.text()).toContain('AI Action Items');
    expect(app.text()).toContain('Trashed');
    expect(app.text()).toContain('Items in the trash are kept until you delete them.');
    click(
      app.container.querySelector('[aria-label="Tasks"]') ??
        byText(app.container, 'button', 'Tasks'),
    );
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/trash?tab=tasks`));
    await eventually(() => expect(row('AI Action Items')).toBeUndefined());
    expect(row('Summarise sprint feedback')).toBeDefined();
    expect(main.callsTo('archive.listArchived').map((call) => call.input)).toContainEqual(
      expect.objectContaining({ entityType: 'tasks' }),
    );
  });

  it('falls back to every kind for a bad tab', async () => {
    const { app } = trashPage('?tab=everything');
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    expect(app.text()).toContain('AI Action Items');
  });

  it('restores a row and offers to open it', async () => {
    const { app, main } = trashPage();
    await eventually(() => expect(row('Summarise sprint feedback')).toBeDefined());
    click(byText(row('Summarise sprint feedback')!, 'button', 'Restore'));
    await eventually(() => expect(main.callsTo('archive.restoreTask')).toHaveLength(1));
    await eventually(() =>
      expect(document.body.textContent).toContain('“Summarise sprint feedback” is back in'),
    );
    await eventually(() => expect(row('Summarise sprint feedback')).toBeUndefined());
    click(byText(document.body, 'button', 'Open'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/tsk_summary`));
  });

  it('restores a row from its right-click menu', async () => {
    const { main } = trashPage();
    await eventually(() => expect(row('Summarise sprint feedback')).toBeDefined());
    row('Summarise sprint feedback')!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    );
    let item: HTMLElement | null = null;
    await eventually(() => {
      item = byText(document.body, '[role="menuitem"]', 'Restore');
      expect(item).not.toBeNull();
    });
    click(item);
    await eventually(() =>
      expect(main.callsTo('archive.restoreTask').map((call) => call.input)).toEqual([
        { id: 'tsk_summary' },
      ]),
    );
  });

  it('asks before deleting for good, saying what happens to what links to it', async () => {
    const { main } = trashPage();
    await eventually(() => expect(row('AI Action Items')).toBeDefined());
    click(byText(row('AI Action Items')!, 'button', 'Delete'));
    await eventually(() => expect(document.body.textContent).toContain('Delete project forever?'));
    expect(document.body.textContent).toContain('Its tasks and notes are kept');
    expect(main.callsTo('projects.delete')).toHaveLength(0);
    click(byText(document.body, 'button', 'Delete forever'));
    await eventually(() => expect(main.callsTo('projects.delete')).toHaveLength(1));
    expect(main.callsTo('projects.delete')[0].input).toEqual({ id: 'prj_ai' });
    await eventually(() => expect(row('AI Action Items')).toBeUndefined());
  });

  it('deletes at once when the setting says not to ask', async () => {
    const { main } = trashPage('', SAMPLE, false);
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    click(byText(row('Sprint 14 retro')!, 'button', 'Delete'));
    await eventually(() => expect(main.callsTo('notes.delete')).toHaveLength(1));
  });

  it('empties the trash after asking, and says what stayed', async () => {
    const { app, main } = trashPage('', [
      ...SAMPLE,
      archived('tsk_kept', 'Parent with live subtasks'),
    ]);
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    click(byText(app.container, 'button', 'Empty trash'));
    await eventually(() => expect(document.body.textContent).toContain('Empty the trash?'));
    click(byText(document.querySelector('[role="alertdialog"]')!, 'button', 'Empty trash'));
    await eventually(() => expect(main.callsTo('archive.emptyTrash')).toHaveLength(1));
    await eventually(() => expect(document.body.textContent).toContain('Deleted forever3 items.'));
    expect(document.body.textContent).toContain('1 task stayed');
    await eventually(() => expect(row('Sprint 14 retro')).toBeUndefined());
    expect(row('Parent with live subtasks')).toBeDefined();
  });

  it("opens a row's item read-only, with Restore", async () => {
    const { app, main } = trashPage();
    main.taskStores.set(
      WORK,
      new FakeTasks([
        fakeTask('tsk_summary', 'Summarise sprint feedback', { archivedAt: TRASHED }),
      ]),
    );
    await eventually(() => expect(row('Summarise sprint feedback')).toBeDefined());
    click(row('Summarise sprint feedback')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/tsk_summary`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    expect(app.container.querySelector('[data-trashed]')?.hasAttribute('inert')).toBe(true);
    click(byText(app.container, 'button', 'Restore'));
    await eventually(() => expect(main.callsTo('archive.restoreTask')).toHaveLength(1));
  });

  it('deletes a trashed task for good from its page, after asking, and leaves the page', async () => {
    const { app, main } = trashPage();
    main.taskStores.set(
      WORK,
      new FakeTasks([
        fakeTask('tsk_summary', 'Summarise sprint feedback', { archivedAt: TRASHED }),
      ]),
    );
    await eventually(() => expect(row('Summarise sprint feedback')).toBeDefined());
    click(row('Summarise sprint feedback')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/tsk_summary`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    click(byText(app.container, 'button', 'Delete forever'));
    await eventually(() => expect(alert()?.textContent).toContain('Delete task forever?'));
    expect(main.callsTo('tasks.delete')).toHaveLength(0);
    click(byText(alert()!, 'button', 'Delete forever'));
    await eventually(() =>
      expect(main.callsTo('tasks.delete').map((call) => call.input)).toEqual([
        { id: 'tsk_summary' },
      ]),
    );
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/trash`));
    await eventually(() => expect(document.body.textContent).toContain('Deleted foreverSummarise'));
    expect(asksAfterDelete(main, 'tasks', 'tsk_summary')).toEqual([]);
  });

  // The page goes before the item does: were it still drawn, the delete's refetch of what changed
  // would ask for the item gone, a call that can only fail and that the delete waits on (its
  // retries kept "Delete forever" on the page for seconds)
  it("leaves a trashed note's page before deleting it, so nothing asks for it again", async () => {
    const { app, main } = trashPage();
    main.taskStores.set(
      WORK,
      new FakeTasks([], [], [fakeNote('nte_retro', 'Sprint 14 retro', { archivedAt: TRASHED })]),
    );
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    click(row('Sprint 14 retro')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_retro`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    click(byText(app.container, 'button', 'Delete forever'));
    await eventually(() => expect(alert()?.textContent).toContain('Delete note forever?'));
    click(byText(alert()!, 'button', 'Delete forever'));
    await eventually(() => expect(main.callsTo('notes.delete')).toHaveLength(1));
    // back in Trash when it was sent
    expect(app.path()).toBe(`/app/${WORK}/trash`);
    await eventually(() =>
      expect(document.body.textContent).toContain('Deleted foreverSprint 14 retro'),
    );
    await eventually(() => expect(row('Sprint 14 retro')).toBeUndefined());
    expect(asksAfterDelete(main, 'notes', 'nte_retro')).toEqual([]);
  });

  // Trash is drawn before the delete has gone through, its cached list still holding the item:
  // the row is left out from the moment the delete is confirmed, never drawn and then taken away
  it('comes back to Trash without ever drawing the row being deleted', async () => {
    const { app, main } = trashPage();
    main.taskStores.set(
      WORK,
      new FakeTasks([], [], [fakeNote('nte_retro', 'Sprint 14 retro', { archivedAt: TRASHED })]),
    );
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    click(row('Sprint 14 retro')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_retro`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    const release = main.hold('notes.delete');
    click(byText(app.container, 'button', 'Delete forever'));
    await eventually(() => expect(alert()?.textContent).toContain('Delete note forever?'));
    // every change to the page from here on: was the row ever there?
    let drawn = false;
    const watch = new MutationObserver(() => {
      if (document.querySelector('[data-trash-id="nte_retro"]')) drawn = true;
    });
    watch.observe(document.body, { childList: true, subtree: true });
    try {
      click(byText(alert()!, 'button', 'Delete forever'));
      await eventually(() => expect(main.callsTo('notes.delete')).toHaveLength(1));
      // back in Trash, drawn with the other rows, while main has not yet answered
      expect(app.path()).toBe(`/app/${WORK}/trash`);
      await eventually(() => expect(row('AI Action Items')).toBeDefined());
      release();
      await eventually(() =>
        expect(document.body.textContent).toContain('Deleted foreverSprint 14 retro'),
      );
    } finally {
      watch.disconnect();
    }
    expect(drawn).toBe(false);
  });

  it("leaves a trashed project's page for Projects before deleting it", async () => {
    const { app, main } = trashPage();
    main.taskStores.set(
      WORK,
      new FakeTasks([], [fakeProject('prj_ai', 'AI Action Items', { archivedAt: TRASHED })]),
    );
    await eventually(() => expect(row('AI Action Items')).toBeDefined());
    click(row('AI Action Items')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/prj_ai`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    click(byText(app.container, 'button', 'Delete forever'));
    await eventually(() => expect(alert()?.textContent).toContain('Delete project forever?'));
    click(byText(alert()!, 'button', 'Delete forever'));
    await eventually(() => expect(main.callsTo('projects.delete')).toHaveLength(1));
    expect(app.path()).toBe(`/app/${WORK}/projects`);
    await eventually(() =>
      expect(document.body.textContent).toContain('Deleted foreverAI Action Items'),
    );
    expect(asksAfterDelete(main, 'projects', 'prj_ai')).toEqual([]);
  });

  it('says so in Trash, where the item still is, when deleting from its page fails', async () => {
    const { app, main } = trashPage();
    main.taskStores.set(
      WORK,
      new FakeTasks([], [], [fakeNote('nte_retro', 'Sprint 14 retro', { archivedAt: TRASHED })]),
    );
    main.routes.set('notes.delete', () => {
      throw FakeMain.error('internal', 'disk full');
    });
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    click(row('Sprint 14 retro')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_retro`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    click(byText(app.container, 'button', 'Delete forever'));
    await eventually(() => expect(alert()?.textContent).toContain('Delete note forever?'));
    click(byText(alert()!, 'button', 'Delete forever'));
    await eventually(() => expect(document.body.textContent).toContain("Couldn't delete the note"));
    expect(app.path()).toBe(`/app/${WORK}/trash`);
    // Trash draws the list again after the move there: the row is back once it has
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
  });

  it("draws each row's own fields and pills from the list", async () => {
    const project = { id: 'prj_api' as ProjectId, title: 'API Gateway v2', color: '#f59e0b' };
    trashPage('', [
      archived('prj_ai', 'AI Action Items', { status: ProjectStatus.ON_HOLD, color: '#22c55e' }),
      archived('tsk_gateway', 'Set up API Gateway', {
        status: TaskStatus.COMPLETED,
        project,
        external: {
          provider: Provider.LINEAR,
          state: LinkState.DETACHED,
          key: 'ENG-102',
          url: 'https://linear.app/x/issue/ENG-102',
          statusLabel: null,
          priorityLabel: null,
          lastSyncedAt: TRASHED,
        },
      }),
      archived('nte_retro', 'Sprint 14 retro', {
        preview: 'What went well, and what to change.',
        project,
      }),
    ]);
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    const task = row('Set up API Gateway')!;
    expect(task.textContent).toContain('ENG-102');
    expect(task.textContent).toContain('API Gateway v2');
    expect(task.querySelector('[aria-label="Completed"]')).not.toBeNull();
    const projectRow = row('AI Action Items')!;
    expect(projectRow.textContent).toContain('On hold');
    expect(projectRow.innerHTML).toContain('#22c55e');
    const note = row('Sprint 14 retro')!;
    expect(note.textContent).toContain('What went well, and what to change.');
    expect(note.textContent).toContain('API Gateway v2');
  });

  it('opens a trashed project read-only, with Restore', async () => {
    const { app, main } = trashPage();
    main.taskStores.set(
      WORK,
      new FakeTasks([], [fakeProject('prj_ai', 'AI Action Items', { archivedAt: TRASHED })]),
    );
    await eventually(() => expect(row('AI Action Items')).toBeDefined());
    click(row('AI Action Items')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/prj_ai`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    // under its name, as a task's page says it, not after the tabs
    const status = app.container.querySelector('[role="status"]')!;
    expect(status.closest('[data-testid="project-overview"]')).not.toBeNull();
    expect(app.container.querySelector('[data-trashed]')?.hasAttribute('inert')).toBe(true);
    expect(app.text()).toContain('AI Action Items');
    click(byText(app.container, 'button', 'Restore'));
    await eventually(() => expect(main.callsTo('archive.restoreProject')).toHaveLength(1));
    expect(main.callsTo('archive.restoreProject')[0].input).toEqual({ id: 'prj_ai' });
  });

  it('opens a trashed note read-only, with its body and Restore', async () => {
    const { app, main } = trashPage();
    const store = new FakeTasks(
      [],
      [],
      [fakeNote('nte_retro', 'Sprint 14 retro', { archivedAt: TRASHED })],
    );
    store.contents.set('nte_retro' as NoteId, 'Ship smaller pull requests.');
    main.taskStores.set(WORK, store);
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    click(row('Sprint 14 retro')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_retro`));
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    await eventually(() => expect(app.text()).toContain('Ship smaller pull requests.'));
    expect(app.container.querySelector('[data-trashed]')?.hasAttribute('inert')).toBe(true);
    const editor = app.container.querySelector('[role="textbox"][aria-label="Note"]');
    expect(editor?.getAttribute('contenteditable')).toBe('false');
    click(byText(app.container, 'button', 'Restore'));
    await eventually(() => expect(main.callsTo('archive.restoreNote')).toHaveLength(1));
    expect(main.callsTo('notes.updateContent')).toHaveLength(0);
  });

  it('asks before restoring a task its provider removed, and restores only on Restore', async () => {
    const { main } = trashPage('', [
      archived('tsk_gone', 'test 5', { external: REMOVED }),
      archived('tsk_summary', 'Summarise sprint feedback'),
    ]);
    await eventually(() => expect(row('test 5')).toBeDefined());
    click(byText(row('test 5')!, 'button', 'Restore'));
    await eventually(() => expect(alert()?.textContent).toContain('Restore as a local copy?'));
    expect(alert()!.textContent).toContain('Linear no longer syncs “test 5”');
    expect(alert()!.textContent).toContain('you can reattach it');
    click(byText(alert()!, 'button', 'Cancel'));
    await eventually(() => expect(alert()).toBeNull());
    expect(main.callsTo('archive.restoreTask')).toHaveLength(0);

    click(byText(row('test 5')!, 'button', 'Restore'));
    await eventually(() => expect(alert()).not.toBeNull());
    click(byText(alert()!, 'button', 'Restore'));
    await eventually(() =>
      expect(main.callsTo('archive.restoreTask').map((call) => call.input)).toEqual([
        { id: 'tsk_gone' },
      ]),
    );
  });

  it('restores a local or detached row without asking', async () => {
    const { main } = trashPage('', [
      archived('tsk_mine', 'Detached already', {
        external: { ...REMOVED, state: LinkState.DETACHED },
      }),
    ]);
    await eventually(() => expect(row('Detached already')).toBeDefined());
    click(byText(row('Detached already')!, 'button', 'Restore'));
    await eventually(() => expect(main.callsTo('archive.restoreTask')).toHaveLength(1));
    expect(alert()).toBeNull();
  });

  it('asks once before restoring a selection that holds a removed row', async () => {
    const { main } = trashPage('', [
      archived('tsk_gone', 'test 5', { external: REMOVED }),
      archived('tsk_summary', 'Summarise sprint feedback'),
    ]);
    await eventually(() => expect(row('test 5')).toBeDefined());
    select('test 5');
    select('Summarise sprint feedback');
    await eventually(() => expect(bar()?.textContent).toContain('2 selected'));
    click(byText(bar()!, 'button', 'Restore'));
    await eventually(() =>
      expect(alert()?.textContent).toContain('Linear no longer syncs “test 5”'),
    );
    expect(main.callsTo('archive.restoreMany')).toHaveLength(0);
    click(byText(alert()!, 'button', 'Restore'));
    await eventually(() => expect(main.callsTo('archive.restoreMany')).toHaveLength(1));
  });

  it('asks before restoring a removed task from its page', async () => {
    const { app, main } = trashPage('', [archived('tsk_gone', 'test 5', { external: REMOVED })]);
    main.taskStores.set(
      WORK,
      new FakeTasks([fakeTask('tsk_gone', 'test 5', { archivedAt: TRASHED, external: REMOVED })]),
    );
    await eventually(() => expect(row('test 5')).toBeDefined());
    click(row('test 5')!);
    await eventually(() => expect(trashedStatus(app.container)).toMatch(/^Trashed /));
    click(byText(app.container, 'button', 'Restore'));
    await eventually(() => expect(alert()?.textContent).toContain('Restore as a local copy?'));
    expect(main.callsTo('archive.restoreTask')).toHaveLength(0);
    click(byText(alert()!, 'button', 'Restore'));
    await eventually(() => expect(main.callsTo('archive.restoreTask')).toHaveLength(1));
  });

  it("shows a removed task's description read-only, with no table controls", async () => {
    const description = '| Badge | Status |\n| --- | --- |\n| CI | passing |\n';
    const { app, main } = trashPage('', [archived('tsk_gone', 'test 5', { external: REMOVED })]);
    main.taskStores.set(
      WORK,
      new FakeTasks([
        fakeTask('tsk_gone', 'test 5', { archivedAt: TRASHED, external: REMOVED, description }),
      ]),
    );
    await eventually(() => expect(row('test 5')).toBeDefined());
    click(row('test 5')!);
    await eventually(() => expect(app.container.querySelector('td')).not.toBeNull());
    const editor = app.container.querySelector('[aria-label="Description"]')!;
    expect(editor.getAttribute('contenteditable')).toBe('false');
    // the controls follow the pointer over the document, inert content or not
    await act(async () => {
      app.container
        .querySelector('td')!
        .dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 0, clientY: 0 }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(app.container.querySelector('button[aria-label$=" options"]')).toBeNull();
    expect(app.container.querySelector('button[aria-label="Add row"]')).toBeNull();
  });

  it('restores the selected rows together in one call', async () => {
    const { main } = trashPage();
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    select('AI Action Items');
    select('Summarise sprint feedback');
    await eventually(() => expect(bar()?.textContent).toContain('2 selected'));
    expect(row('AI Action Items')!.getAttribute('aria-selected')).toBe('true');
    expect(row('Sprint 14 retro')!.getAttribute('aria-selected')).toBe('false');

    click(byText(bar()!, 'button', 'Restore'));
    await eventually(() =>
      expect(document.body.textContent).toContain('Restored2 items are back where they were.'),
    );
    expect(main.callsTo('archive.restoreMany').map((call) => call.input)).toEqual([
      { taskIds: ['tsk_summary'], projectIds: ['prj_ai'], noteIds: [] },
    ]);
    expect(main.callsTo('archive.restoreProject')).toHaveLength(0);
    expect(main.callsTo('archive.restoreTask')).toHaveLength(0);
    await eventually(() => expect(row('AI Action Items')).toBeUndefined());
    expect(row('Sprint 14 retro')).toBeDefined();
    await eventually(() => expect(bar()?.hasAttribute('inert') ?? true).toBe(true));
  });

  it('deletes the selected rows for good in one call, after asking once', async () => {
    const { main } = trashPage();
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    select('AI Action Items');
    select('Sprint 14 retro');
    await eventually(() => expect(bar()?.textContent).toContain('2 selected'));

    click(byText(bar()!, 'button', 'Delete forever'));
    await eventually(() => expect(document.body.textContent).toContain('Delete 2 items forever?'));
    expect(main.callsTo('archive.deleteMany')).toHaveLength(0);
    click(byText(document.querySelector('[role="alertdialog"]')!, 'button', 'Delete forever'));
    await eventually(() => expect(document.body.textContent).toContain('Deleted forever2 items'));
    expect(main.callsTo('archive.deleteMany').map((call) => call.input)).toEqual([
      { taskIds: [], projectIds: ['prj_ai'], noteIds: ['nte_retro'] },
    ]);
    expect(main.callsTo('projects.delete')).toHaveLength(0);
    await eventually(() => expect(row('Sprint 14 retro')).toBeUndefined());
    expect(row('Summarise sprint feedback')).toBeDefined();
  });

  it('keeps the whole selection when the call fails, and says so', async () => {
    const { main } = trashPage('', SAMPLE, false);
    main.routes.set('archive.deleteMany', () => {
      throw FakeMain.error('not_archived', 'nte_retro');
    });
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    select('AI Action Items');
    select('Sprint 14 retro');
    await eventually(() => expect(bar()?.textContent).toContain('2 selected'));
    click(byText(bar()!, 'button', 'Delete forever'));
    await eventually(() =>
      expect(document.body.textContent).toContain("Couldn't delete the 2 items"),
    );
    expect(row('AI Action Items')).toBeDefined();
    expect(bar()?.textContent).toContain('2 selected');
  });

  it("clears the selection on another tab, and with the bar's clear", async () => {
    const { app } = trashPage();
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    select('Sprint 14 retro');
    await eventually(() => expect(bar()?.textContent).toContain('1 selected'));
    click(bar()!.querySelector('[aria-label="Clear selection"]')!);
    await eventually(() =>
      expect(row('Sprint 14 retro')!.getAttribute('aria-selected')).toBe('false'),
    );

    select('Summarise sprint feedback');
    await eventually(() => expect(bar()?.textContent).toContain('1 selected'));
    click(byText(app.container, 'button', 'Notes'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/trash?tab=notes`));
    await eventually(() => expect(row('Sprint 14 retro')).toBeDefined());
    expect(row('Sprint 14 retro')!.getAttribute('aria-selected')).toBe('false');
  });

  it('offers Empty trash on a tab of one kind from the first frame it draws', async () => {
    const { app } = trashPage('?tab=tasks');
    // the loader has the whole trash too, so the button never draws off and then on
    await eventually(() => expect(row('Summarise sprint feedback')).toBeDefined());
    expect(byText(app.container, 'button', 'Empty trash')).toHaveProperty('disabled', false);
  });

  it('says when the trash is empty, with Empty trash off', async () => {
    const { app } = trashPage('', []);
    await eventually(() => expect(app.text()).toContain('Nothing in the trash'));
    expect(byText(app.container, 'button', 'Empty trash')).toHaveProperty('disabled', true);
  });
});
