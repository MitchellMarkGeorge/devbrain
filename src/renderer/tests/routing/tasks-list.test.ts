import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { DateTime } from 'luxon';
import { addDaysToDateString, parseDateString, toDateString, todayString } from '@common/dates';
import type { WorkspaceId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import {
  byText,
  click,
  eventually,
  filterButton,
  filterCount,
  menuItem,
  rightClick,
  startApp,
  stopApps,
} from './harness';

// The tasks page's list and group views: rows from tasks.list, the toolbar in the URL, the list
// keys, the selection bar, the states, and Create task.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

function tasksPage(search = '', tasks = SAMPLE) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, new FakeTasks(tasks.map((task) => ({ ...task }))));
  const app = startApp(main, { url: `/app/${WORK}/tasks${search}` });
  return { main, app };
}

const SAMPLE = [
  fakeTask('tsk_plan', 'Plan the launch', { priority: TaskPriority.HIGH }),
  fakeTask('tsk_build', 'Build the page', { status: TaskStatus.IN_PROGRESS }),
  fakeTask('tsk_ship', 'Ship it', { status: TaskStatus.COMPLETED }),
];

/** A filter's values as the URL holds several: a JSON list. */
const list = (...values: string[]) => encodeURIComponent(JSON.stringify(values));

const row = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="row"][data-task-id]')].find((el) =>
    el.textContent?.includes(title),
  );

/** The view that is pressed in the header's views. */
const pressedView = (container: Element) =>
  container.querySelector('[aria-label="View"] [aria-pressed="true"]')?.textContent;

function key(target: Element, key: string, options: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  );
}

describe('the list view', () => {
  it('keeps its header through a slow change of view, the list drawing its skeleton under it', async () => {
    const { main, app } = tasksPage();
    await eventually(() => expect(app.text()).toContain('Plan the launch'));
    const release = main.hold('tasks.tree');
    await app.router.navigate({
      to: '/app/$workspaceId/tasks',
      params: { workspaceId: WORK },
      search: { status: 'all' },
    });
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="tasks-loading"]')).not.toBeNull(),
    );
    // the views and the toolbar stay, working
    const views = app.container.querySelector('[aria-label="View"]');
    expect(views).not.toBeNull();
    expect(views!.closest('[inert]')).toBeNull();
    release();
    await eventually(() => expect(app.text()).toContain('Ship it'));
    expect(app.container.querySelector('[data-testid="tasks-loading"]')).toBeNull();
  });

  it("lists the open tasks, by the settings' defaults", async () => {
    const { app } = tasksPage();
    await eventually(() => expect(app.text()).toContain('Plan the launch'));
    expect(app.text()).toContain('Build the page');
    expect(app.text()).not.toContain('Ship it');
    expect(pressedView(app.container)).toBe('Open');
    // the title bar's New creates a task: the toolbar has no button for it
    expect(byText(app.container, 'button', 'New task')).toBeNull();
  });

  it('shows the tasks a filter in the URL asks for', async () => {
    const { app } = tasksPage('?status=completed');
    await eventually(() => expect(app.text()).toContain('Ship it'));
    expect(app.text()).not.toContain('Plan the launch');
  });

  it('says when no task matches, and clears the filters', async () => {
    const { app } = tasksPage(`?statuses=${list('cancelled')}&sort=priority`);
    await eventually(() => expect(app.text()).toContain('No tasks match these filters'));
    click(byText(app.container, 'button', 'Clear filters'));
    await eventually(() => expect(app.text()).toContain('Plan the launch'));
    expect(app.path()).toBe(`/app/${WORK}/tasks?sort=priority`);
  });

  it.each(['list', 'board', 'group&group_by=status', 'group&group_by=priority'])(
    'says no task matches when the Status filter leaves nothing of the view (view=%s)',
    async (view) => {
      const { app } = tasksPage(`?view=${view}&status=completed&statuses=${list('not_started')}`);
      await eventually(() => expect(app.text()).toContain('No tasks match these filters'));
      click(byText(app.container, 'button', 'Clear filters'));
      await eventually(() => expect(app.text()).toContain('Ship it'));
    },
  );

  it('says when a view has no tasks, in its own words', async () => {
    const { app } = tasksPage('', []);
    await eventually(() => expect(app.text()).toContain('No open tasks'));
    expect(byText(app.container, 'button', 'New task')).not.toBeNull();
    click(byText(app.container, 'button', 'Completed'));
    await eventually(() => expect(app.text()).toContain('No completed tasks'));
    // no task is added as completed
    expect(byText(app.container, 'button', 'New task')).toBeNull();
  });

  it('switches the view in the URL, replacing the entry', async () => {
    const { app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    const length = app.router.history.length;
    click(byText(app.container, 'button', 'Display'));
    await eventually(() => expect(byText(document.body, 'button', 'Board')).not.toBeNull());
    click(byText(document.body, 'button', 'Board'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks?view=board`));
    expect(app.router.history.length).toBe(length);
  });

  it('switches the views, the default leaving the URL', async () => {
    const { app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    const view = (name: string) =>
      byText(app.container.querySelector('[aria-label="View"]')!, 'button', name);
    click(view('Completed'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks?status=completed`));
    await eventually(() => expect(row('Ship it')).toBeDefined());
    expect(pressedView(app.container)).toBe('Completed');
    click(view('Open'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
  });

  it('shows the open tasks due after today in Upcoming', async () => {
    const today = todayString();
    const { app, main } = tasksPage('?status=upcoming', [
      fakeTask('tsk_soon', 'Due tomorrow', { dueDate: addDaysToDateString(today, 1) }),
      fakeTask('tsk_now', 'Due today', { dueDate: today }),
      fakeTask('tsk_later', 'No date'),
      fakeTask('tsk_done', 'Done tomorrow', {
        dueDate: addDaysToDateString(today, 1),
        status: TaskStatus.COMPLETED,
      }),
    ]);
    await eventually(() => expect(row('Due tomorrow')).toBeDefined());
    expect(row('Due today')).toBeUndefined();
    expect(row('No date')).toBeUndefined();
    expect(row('Done tomorrow')).toBeUndefined();
    expect(main.callsTo('tasks.tree').at(-1)!.input).toMatchObject({
      filter: { upcoming: { today } },
    });
    expect(pressedView(app.container)).toBe('Upcoming');
  });

  it('narrows a view to the statuses of the Status filter', async () => {
    const { app, main } = tasksPage(`?statuses=${list('in_progress')}`);
    await eventually(() => expect(row('Build the page')).toBeDefined());
    expect(row('Plan the launch')).toBeUndefined();
    expect(main.callsTo('tasks.tree').at(-1)!.input).toMatchObject({
      filter: { status: [TaskStatus.IN_PROGRESS] },
    });
    expect(
      [...app.container.querySelectorAll('[data-chip]')].map((chip) => chip.textContent),
    ).toEqual(['Status In progress']);
  });

  it('sets a filter from a submenu of the Filter menu, and removes it with Any', async () => {
    const { app, main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    const field = (label: string) => byText(document.body, '[role="menuitem"]', label);
    // priority holds several values: its values tick on their own
    const value = (label: string) => byText(document.body, '[role="menuitemcheckbox"]', label);
    // opens Filter › Priority, whatever is open already
    const openPriority = async () => {
      if (value('Any')) return;
      if (!field('Priority')) click(filterButton(app.container));
      await eventually(() => expect(field('Priority')).not.toBeNull());
      click(field('Priority'));
      await eventually(() => expect(value('Any')).not.toBeNull());
    };
    await openPriority();
    // a submenu for each field
    for (const label of ['Due', 'Source', 'Project']) expect(field(label)).not.toBeNull();
    click(value('High'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks?priority=${list('high')}`));
    await eventually(() =>
      expect(main.callsTo('tasks.tree').at(-1)!.input).toMatchObject({
        filter: { priority: [TaskPriority.HIGH] },
      }),
    );
    // the filter's chip
    await eventually(() => expect(filterCount(app.container)).toBe(1));
    await openPriority();
    click(value('Any'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
  });

  it('ticks a second value of a filter, and removes the filter by unticking the last', async () => {
    const { app, main } = tasksPage('', [
      ...SAMPLE,
      fakeTask('tsk_test', 'Test the page', { priority: TaskPriority.MEDIUM }),
    ]);
    await eventually(() => expect(row('Build the page')).toBeDefined());
    const value = (label: string) => byText(document.body, '[role="menuitemcheckbox"]', label);
    click(filterButton(app.container));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Priority')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Priority'));
    await eventually(() => expect(value('High')).not.toBeNull());
    click(value('High'));
    await eventually(() => expect(value('High')!.getAttribute('aria-checked')).toBe('true'));
    // the menu stays open for the next one
    click(value('Medium'));
    await eventually(() =>
      expect(app.path()).toBe(`/app/${WORK}/tasks?priority=${list('high', 'medium')}`),
    );
    await eventually(() =>
      expect(main.callsTo('tasks.tree').at(-1)!.input).toMatchObject({
        filter: { priority: [TaskPriority.HIGH, TaskPriority.MEDIUM] },
      }),
    );
    // any of them: the high and the medium task, not the low ones
    await eventually(() => expect(row('Build the page')).toBeUndefined());
    expect(row('Plan the launch')).toBeDefined();
    expect(row('Test the page')).toBeDefined();
    // one filter, however many values: one chip
    expect(filterCount(app.container)).toBe(1);
    // the field's item in the menu names both
    expect(
      [...document.body.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ).toContain('PriorityHigh, Medium');
    click(value('High'));
    await eventually(() =>
      expect(app.path()).toBe(`/app/${WORK}/tasks?priority=${list('medium')}`),
    );
    await eventually(() => expect(value('High')!.getAttribute('aria-checked')).toBe('false'));
    click(value('Medium'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    await eventually(() => expect(row('Build the page')).toBeDefined());
  });

  it("reads a filter's one value from a link made before it could hold several", async () => {
    const { main } = tasksPage('?priority=high&source=local');
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    expect(row('Build the page')).toBeUndefined();
    expect(main.callsTo('tasks.tree').at(-1)!.input).toMatchObject({
      filter: { priority: [TaskPriority.HIGH], origin: 'local' },
    });
  });

  it('draws a chip for a filter that is set, and removes the filter from its ×', async () => {
    const { app } = tasksPage(`?priority=${list('high', 'medium')}&source=local`);
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    const chips = () =>
      [...app.container.querySelectorAll('[data-chip]')].map((chip) => chip.textContent);
    expect(chips()).toEqual(['Priority High, Medium', 'Source Local']);
    expect(filterCount(app.container)).toBe(2);
    click(app.container.querySelector('[aria-label="Remove Priority filter"]'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks?source=local`));
    await eventually(() => expect(chips()).toEqual(['Source Local']));
  });

  it('keeps a filter that holds one value a choice of one', async () => {
    const { app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    click(filterButton(app.container));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Source')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Source'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'Synced')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'Synced'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks?source=external`));
  });

  it('groups by a filtered field into the chosen groups only', async () => {
    const { app } = tasksPage(`?view=group&group_by=priority&priority=${list('high', 'medium')}`, [
      ...SAMPLE,
      fakeTask('tsk_test', 'Test the page', { priority: TaskPriority.MEDIUM }),
    ]);
    await eventually(() => expect(row('Test the page')).toBeDefined());
    const headings = [...app.container.querySelectorAll('[role="row"]:not([data-task-id])')].map(
      (heading) => heading.textContent ?? '',
    );
    expect(headings.some((text) => text.includes('High'))).toBe(true);
    expect(headings.some((text) => text.includes('Medium'))).toBe(true);
    expect(headings.some((text) => text.includes('Low'))).toBe(false);
    expect(row('Build the page')).toBeUndefined();
  });

  it('groups the list from Display, and ungroups it with None', async () => {
    const { app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    const option = (label: string) => byText(document.body, '[role="option"]', label);
    const groupBy = async (label: string) => {
      click(document.querySelector('[aria-label="Group by"]'));
      await eventually(() => expect(option(label)).not.toBeNull());
      click(option(label));
    };
    click(byText(app.container, 'button', 'Display'));
    await eventually(() =>
      expect(document.querySelector('[aria-label="Group by"]')).not.toBeNull(),
    );
    await groupBy('Status');
    await eventually(() =>
      expect(app.path()).toBe(`/app/${WORK}/tasks?view=group&group_by=status`),
    );
    await groupBy('None');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks?view=list`));
  });

  it('starts a parent of more than 50 subtasks folded, and loads them when it is shown', async () => {
    const parent = fakeTask('tsk_big', 'Migrate every endpoint', {
      priority: TaskPriority.HIGH,
      subtaskProgress: { completed: 0, total: 51 },
    });
    const subtasks = Array.from({ length: 51 }, (_, n) =>
      fakeTask(`tsk_big_${n}`, `Endpoint ${n + 1}`, { parentTaskId: parent.id }),
    );
    const { main } = tasksPage('', [parent, ...subtasks]);
    await eventually(() => expect(row('Migrate every endpoint')).toBeDefined());
    // sent alone: its count shows it folded, and none of its rows is loaded
    const toggle = () =>
      row('Migrate every endpoint')!.querySelector<HTMLElement>('[data-subtasks-toggle]')!;
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(row('Endpoint 1')).toBeUndefined();
    expect(main.callsTo('tasks.subtree')).toHaveLength(0);

    click(toggle());
    // the list draws only the rows in view: the first of them
    await eventually(() => expect(row('Endpoint 1')).toBeDefined());
    expect(main.callsTo('tasks.subtree')[0].input).toMatchObject({ id: 'tsk_big' });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it("forgets a parent's folded subtasks once it leaves the list", async () => {
    const parent = fakeTask('tsk_parent', 'Ship the release', {
      priority: TaskPriority.HIGH,
      subtaskProgress: { completed: 0, total: 1 },
    });
    const child = fakeTask('tsk_child', 'Write the notes', { parentTaskId: parent.id });
    const { app, main } = tasksPage('', [parent, child]);
    await eventually(() => expect(row('Write the notes')).toBeDefined());
    // folded
    click(row('Ship the release')!.querySelector('[data-subtasks-toggle]'));
    await eventually(() => expect(row('Write the notes')).toBeUndefined());

    // to the trash and back: the list drops it, then has it again
    row('Ship the release')!.focus();
    key(row('Ship the release')!, 'x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    key(document.activeElement!, 'Backspace', { metaKey: true });
    await eventually(() => expect(main.callsTo('archive.archiveTask')).toHaveLength(1));
    await eventually(() => expect(row('Ship the release')).toBeUndefined());
    click(byText(document.body, 'button', 'Undo'));
    await eventually(() => expect(row('Ship the release')).toBeDefined());
    // its subtasks show, as a parent's do at first
    await eventually(() => expect(row('Write the notes')).toBeDefined());
  });

  it('says a task completed out of the Open view, with Undo that puts its status back', async () => {
    const { main, app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, '3');
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
    // Open holds no completed task: the row goes, and the toast says what happened
    await eventually(() => expect(app.text()).toContain('Completed'));
    const undo = byText(document.body, 'button', 'Undo')!;
    expect(undo).not.toBeNull();
    click(undo);
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(2));
    expect(main.callsTo('tasks.updateStatus')[1].input).toEqual({
      id: 'tsk_plan',
      status: TaskStatus.NOT_STARTED,
    });
  });

  it('puts a reopened task back as completed when it was, not at the time of the Undo', async () => {
    const completedAt = new Date('2026-01-05T10:00:00.000Z');
    const { main } = tasksPage('?status=completed', [
      fakeTask('tsk_ship', 'Ship it', { status: TaskStatus.COMPLETED, completedAt }),
    ]);
    await eventually(() => expect(row('Ship it')).toBeDefined());
    row('Ship it')!.focus();
    // not started: the row leaves the Completed view, with Undo
    key(row('Ship it')!, '1');
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
    await eventually(() => expect(byText(document.body, 'button', 'Undo')).not.toBeNull());
    click(byText(document.body, 'button', 'Undo'));

    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(2));
    expect(main.callsTo('tasks.updateStatus')[1].input).toEqual({
      id: 'tsk_ship',
      status: TaskStatus.COMPLETED,
      completedAt,
    });
  });

  it('closes the toast once ⌘Z has taken the change back, and says what was undone', async () => {
    const { main, app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, '3');
    await eventually(() => expect(byText(document.body, 'button', 'Undo')).not.toBeNull());
    key(document.activeElement ?? document.body, 'z', { metaKey: true });
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(2));
    // its Undo would do nothing now
    await eventually(() => expect(byText(document.body, 'button', 'Undo')).toBeNull());
    await eventually(() =>
      expect(app.text() + document.body.textContent).toContain('UndoneCompleted'),
    );
  });

  it('says nothing when a change leaves the row in the view, and ⌘Z still takes it back', async () => {
    const { main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, '2');
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
    expect(byText(document.body, 'button', 'Undo')).toBeNull();
    key(document.activeElement ?? document.body, 'z', { metaKey: true });
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(2));
    expect(main.callsTo('tasks.updateStatus')[1].input).toEqual({
      id: 'tsk_plan',
      status: TaskStatus.NOT_STARTED,
    });
  });

  it('sets the status from the keyboard, at once', async () => {
    const { main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, '2');
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
    expect(main.callsTo('tasks.updateStatus')[0].input).toEqual({
      id: 'tsk_plan',
      status: TaskStatus.IN_PROGRESS,
    });
  });

  it('selects with X, shows the bar, and moves the selection to the trash with Undo', async () => {
    const { app, main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    key(document.activeElement!, 'Backspace', { metaKey: true });
    await eventually(() => expect(main.callsTo('archive.archiveTask')).toHaveLength(1));
    await eventually(() => expect(document.body.textContent).toContain('Moved to trash'));
    await eventually(() => expect(app.text()).not.toContain('Plan the launch'));
    click(byText(document.body, 'button', 'Undo'));
    await eventually(() => expect(main.callsTo('archive.restoreTask')).toHaveLength(1));
    await eventually(() => expect(app.text()).toContain('Plan the launch'));
  });

  it('puts focus on the next row once the selection is moved to the trash, after asking', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.settings.confirmBeforeArchiving = true;
    main.taskStores.set(WORK, new FakeTasks(SAMPLE.map((task) => ({ ...task }))));
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(row('Build the page')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    key(document.activeElement!, 'Backspace', { metaKey: true });
    let confirm: HTMLElement | null = null;
    await eventually(() => {
      confirm = byText(document.body, '[role="alertdialog"] button', 'Move to trash');
      expect(confirm).not.toBeNull();
    });
    click(confirm);
    await eventually(() => expect(main.callsTo('archive.archiveTask')).toHaveLength(1));
    await eventually(() => expect(row('Plan the launch')).toBeUndefined());
    // not the window's body: the row now where the trashed one was
    await eventually(() => expect(document.activeElement).toBe(row('Build the page')));
  });

  it('moves along the bar with ← →, one Tab stop, and clears it with Esc, back on the row', async () => {
    const { app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    const bar = document.querySelector<HTMLElement>('[role="toolbar"]')!;
    const button = (label: string) => byText(bar, 'button', label)!;
    await eventually(() =>
      expect([...bar.querySelectorAll('button')].filter((b) => b.tabIndex === 0)).toHaveLength(1),
    );
    button('Status').focus();
    key(button('Status'), 'ArrowRight');
    await eventually(() => expect(document.activeElement).toBe(button('Priority')));
    await eventually(() => expect(button('Priority').tabIndex).toBe(0));
    expect(button('Status').tabIndex).toBe(-1);
    key(button('Priority'), 'ArrowLeft');
    await eventually(() => expect(document.activeElement).toBe(button('Status')));
    key(button('Status'), 'Escape');
    await eventually(() => expect(app.text()).not.toContain('1 selected'));
    await eventually(() => expect(document.activeElement).toBe(row('Plan the launch')));
  });

  it("opens the bar's pickers with S, P, D and M, its buttons' keys", async () => {
    const { app, main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    for (const [label, keys] of [
      ['Status', 'S'],
      ['Priority', 'P'],
      ['Due date', 'D'],
      ['Move', 'M'],
    ]) {
      expect(document.querySelector(`button[aria-keyshortcuts="${keys}"]`)?.textContent).toBe(
        label,
      );
    }
    const menu = () => document.querySelector('[role="menu"]');
    key(row('Plan the launch')!, 'p');
    await eventually(() => expect(menu()?.textContent).toContain('Medium'));
    click(byText(menu()!, '[role="menuitem"], [role="menuitemradio"]', 'Medium'));
    // one task: its own update
    await eventually(() => expect(main.callsTo('tasks.update')).toHaveLength(1));
    expect(main.callsTo('tasks.update')[0].input).toMatchObject({
      id: 'tsk_plan',
      priority: TaskPriority.MEDIUM,
    });
  });

  it("opens a focused row's priority menu with P, and selects it for D", async () => {
    const { app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'p');
    await eventually(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    // the row's own menu: nothing is selected
    expect(app.text()).not.toContain('1 selected');
    key(document.activeElement!, 'Escape');
    await eventually(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'd');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    // the bar's date picker, its typed date focused
    const picker = () => document.querySelector('[role="dialog"][aria-label="Due date"]');
    await eventually(() => expect(picker()).not.toBeNull());
    expect(picker()!.querySelector('[role="grid"]')).not.toBeNull();
  });

  it("leaves ↵ on the bar's buttons to them, and Clear puts focus back on the list", async () => {
    const { app } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    const clear = document.querySelector<HTMLElement>('[aria-label="Clear selection"]')!;
    clear.focus();
    // not the list's ↵, which would open the focused task
    key(clear, 'Enter');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(app.path()).toBe(`/app/${WORK}/tasks`);
    click(clear);
    await eventually(() =>
      expect(document.activeElement?.closest('[data-task-id]')).not.toBeNull(),
    );
  });
});

describe("a row's menu", () => {
  it("opens a row's menu on the row, and none on the space below the rows", async () => {
    tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    rightClick(row('Plan the launch')!.closest('[role="grid"]'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    rightClick(row('Plan the launch')!);
    await menuItem('Favorite');
    expect(document.querySelector('[data-popup-open]')).toBe(row('Plan the launch'));
  });

  it('offers the date picker\'s quick picks, and the picker itself from "Pick a date…"', async () => {
    const { main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    rightClick(row('Plan the launch')!);
    click(await menuItem('Due date'));
    // the picker's quick picks, each with the day it lands on, then the picker and No date
    await menuItem('Next week');
    expect(await menuItem('Pick a date…')).not.toBeNull();
    expect(await menuItem('No date')).not.toBeNull();
    // "Pick a date… ›" is a submenu holding the picker
    click(await menuItem('Pick a date…'));
    const picker = () =>
      document.querySelector<HTMLElement>('[role="menu"][aria-label="Due date"]');
    await eventually(() => expect(picker()).not.toBeNull());
    // the month, to pick any day: the 1st of next month
    expect(picker()!.querySelector('[role="grid"]')).not.toBeNull();
    const input = picker()!.querySelector<HTMLInputElement>('input[aria-label="Date"]')!;
    // the picker keeps its keys: ← moves in the field, and doesn't close the submenu
    key(input, 'ArrowLeft');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(picker()).not.toBeNull();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, 'in 10 days');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    key(input, 'Enter');
    await eventually(() =>
      expect(main.callsTo('tasks.update').map((call) => call.input)).toEqual([
        expect.objectContaining({
          id: 'tsk_plan',
          dueDate: addDaysToDateString(todayString(), 10),
        }),
      ]),
    );
    // picking a date closes the whole menu, as picking an item does
    await eventually(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  });

  it('opens "Pick a date… ›" from the keyboard with focus in the picker\'s field', async () => {
    tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    rightClick(row('Plan the launch')!);
    click(await menuItem('Due date'));
    const item = await menuItem('Pick a date…');
    item.focus();
    key(item, 'ArrowRight');
    await eventually(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Date'));
    expect(document.activeElement?.closest('[role="menu"]')?.getAttribute('aria-label')).toBe(
      'Due date',
    );
  });

  it('changes the project and the link from Change project › and Link to ›', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks(
        SAMPLE.map((task) => ({ ...task })),
        [fakeProject('prj_launch', 'Launch')],
      ),
    );
    startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    rightClick(row('Plan the launch')!);
    expect(await menuItem('Link to')).not.toBeNull();
    click(await menuItem('Change project'));
    let launch: HTMLElement | null = null;
    await eventually(() => {
      launch = byText(document.body, '[role="menuitemradio"]', 'Launch');
      expect(launch).not.toBeNull();
    });
    click(launch);
    await eventually(() =>
      expect(main.callsTo('tasks.updateProject').map((call) => call.input)).toEqual([
        { id: 'tsk_plan', projectId: 'prj_launch' },
      ]),
    );
  });
});

describe('a task without a due date', () => {
  it('offers Set due date, and sets the date picked', async () => {
    const { main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    const button = row('Plan the launch')!.querySelector('[aria-label="Set due date"]');
    expect(button).not.toBeNull();
    click(button);
    await eventually(() => expect(byText(document.body, 'button', 'Tomorrow')).not.toBeNull());
    click(byText(document.body, 'button', 'Tomorrow'));
    await eventually(() => expect(main.callsTo('tasks.update')).toHaveLength(1));
    expect(main.callsTo('tasks.update')[0].input).toMatchObject({ id: 'tsk_plan' });
    // the day picked, as core stores it
    expect(main.callsTo('tasks.update')[0].input).toMatchObject({
      dueDate: addDaysToDateString(todayString(), 1),
    });
  });

  it('offers nothing on a closed task', async () => {
    tasksPage('?status=completed');
    await eventually(() => expect(row('Ship it')).toBeDefined());
    expect(row('Ship it')!.querySelector('[aria-label="Set due date"]')).toBeNull();
  });
});

describe('the group view', () => {
  it('draws a heading per status, each over its tasks', async () => {
    const { app } = tasksPage('?view=group&group_by=status');
    await eventually(() => expect(app.text()).toContain('Build the page'));
    const headings = [...app.container.querySelectorAll('[role="row"]:not([data-task-id])')].map(
      (heading) => heading.textContent,
    );
    expect(headings.some((text) => text?.includes('Not started'))).toBe(true);
    expect(headings.some((text) => text?.includes('In progress'))).toBe(true);
    expect(app.text()).toContain('Plan the launch');
  });
});

describe('the group view by project', () => {
  const bands = (app: { container: HTMLElement }) =>
    [...app.container.querySelectorAll('[role="row"]:not([data-task-id])')].map(
      (heading) => heading.textContent ?? '',
    );

  it('asks core for the projects with tasks to show, a page at a time, then No project', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks(
        [
          fakeTask('tsk_auth', 'Fix the login', { projectId: 'prj_auth' as never }),
          fakeTask('tsk_bill', 'Send the invoices', { projectId: 'prj_bill' as never }),
          fakeTask('tsk_loose', 'Water the plants'),
        ],
        [fakeProject('prj_auth', 'Auth'), fakeProject('prj_bill', 'Billing')],
      ),
    );
    // core's pages: Auth, then Billing
    main.routes.set('projects.list', (args) => [
      args.cursor === 'page2'
        ? { items: [fakeProject('prj_bill', 'Billing')], nextCursor: null }
        : { items: [fakeProject('prj_auth', 'Auth')], nextCursor: 'page2' },
      [],
    ]);
    const app = startApp(main, { url: `/app/${WORK}/tasks?view=group&group_by=project` });
    // the last group's heading in view asks for the next page; No project follows the last
    await eventually(() =>
      expect(bands(app).map((text) => text.split(/\d/)[0].trim())).toEqual([
        'Auth',
        'Billing',
        'No project',
      ]),
    );
    expect(row('Fix the login')).toBeDefined();
    expect(row('Send the invoices')).toBeDefined();
    expect(row('Water the plants')).toBeDefined();
    // the group view's asks (the toolbar's Project filter lists projects of its own)
    const asked = main
      .callsTo('projects.list')
      .map(({ input }) => input as { filter?: { withTasks?: unknown }; cursor?: string })
      .filter((input) => input.filter?.withTasks);
    // the first page (primed by the loader, then read again on mounting), and the second once
    expect(asked[0].cursor).toBeUndefined();
    expect(asked.filter((input) => input.cursor === 'page2')).toHaveLength(1);
    // the page's own filter: the open tasks
    expect(asked[0]).toMatchObject({ filter: { withTasks: { excludeClosed: true } }, limit: 20 });
  });

  it('filtered to a project with no tasks for these filters, says none match', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks(
        [fakeTask('tsk_loose', 'Water the plants')],
        [fakeProject('prj_cool', 'Cool project')],
      ),
    );
    // core finds no project with a task to show, so there is no group at all
    const app = startApp(main, {
      url: `/app/${WORK}/tasks?view=group&group_by=project&status=all&project=prj_cool`,
    });
    await eventually(() =>
      expect(app.container.textContent).toContain('No tasks match these filters'),
    );
    expect(bands(app)).toEqual([]);
  });
});

describe('the Focus page', () => {
  const focusPage = (search = '', tasks = SAMPLE) => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(WORK, new FakeTasks(tasks.map((task) => ({ ...task }))));
    return { main, app: startApp(main, { url: `/app/${WORK}/focus${search}` }) };
  };

  const headings = (app: { container: HTMLElement }) =>
    [...app.container.querySelectorAll('[role="row"]:not([data-task-id])')].map(
      (heading) => heading.textContent ?? '',
    );

  it('holds what is due in the period, then what slipped from the period before', async () => {
    window.localStorage.removeItem('devbrain.tasks.collapsed.focus');
    const inDays = (days: number) => toDateString(DateTime.now().plus({ days }).toJSDate());
    const { app, main } = focusPage('', [
      ...SAMPLE,
      fakeTask('tsk_soon', 'Write the guide', { dueDate: inDays(2) }),
      fakeTask('tsk_now', 'Fix the build', {
        dueDate: inDays(1),
        status: TaskStatus.IN_PROGRESS,
      }),
      fakeTask('tsk_late', 'Reply to the questionnaire', { dueDate: inDays(-2) }),
      fakeTask('tsk_old', 'Archive the old logs', { dueDate: parseDateString('2020-01-01') }),
      fakeTask('tsk_far', 'Renew the domain', { dueDate: parseDateString('2099-01-01') }),
      fakeTask('tsk_done', 'Draft the outline', {
        status: TaskStatus.COMPLETED,
        completedAt: new Date(),
      }),
    ]);
    await eventually(() => expect(row('Write the guide')).toBeDefined());
    // a read per group, like every grouping's, Completed's too though it starts collapsed
    const buckets = new Set(
      main
        .callsTo('tasks.tree')
        .map(
          (call) => (call.input as { filter: { focus: { bucket: string } } }).filter.focus.bucket,
        ),
    );
    expect([...buckets].sort()).toEqual(['completed', 'inProgress', 'overdue', 'todo']);
    expect(main.callsTo('tasks.list')).toHaveLength(0);
    // Overdue says the days it reaches back over before its count; Completed comes last
    const groups = () => headings(app).map((text) => text.replace(/^(Overdue).*(\d)$/, '$1$2'));
    await eventually(() =>
      expect(groups()).toEqual(['In progress1', 'To do1', 'Overdue1', 'Completed1']),
    );
    expect(row('Reply to the questionnaire')).toBeDefined();
    // with no due date (started or not), due after the period, or late by more than the period
    // before: not on the page; nor is a task completed before the period
    expect(row('Build the page')).toBeUndefined();
    expect(row('Plan the launch')).toBeUndefined();
    expect(row('Renew the domain')).toBeUndefined();
    expect(row('Archive the old logs')).toBeUndefined();
    expect(row('Ship it')).toBeUndefined();
    // no Status chip: the period decides which tasks the page holds
    expect(byText(app.container, 'button', 'Status')).toBeNull();
    // a task can't be added as late
    const bands = [...app.container.querySelectorAll('[role="row"]:not([data-task-id])')];
    expect(bands[2].querySelector('button[aria-label="Add task"]')).toBeNull();
    // Completed is collapsed until it is opened: what was completed in the period
    expect(row('Draft the outline')).toBeUndefined();
    const toggle = bands[3].querySelector<HTMLElement>('[aria-expanded]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    click(toggle);
    await eventually(() => expect(row('Draft the outline')).toBeDefined());
  });

  it("is not a grouping of the tasks page: its Group by has none, and the URL's is dropped", async () => {
    const { app } = tasksPage('?view=group&group_by=focus');
    await eventually(() => expect(row('Build the page')).toBeDefined());
    // grouped by project, the group view's own grouping
    expect(headings(app).some((text) => text.startsWith('No project'))).toBe(true);
    expect(headings(app).some((text) => text.startsWith('Backlog'))).toBe(false);
    click(byText(app.container, 'button', 'Display'));
    await eventually(() => expect(document.body.textContent).toContain('Group by'));
    click(document.querySelector('[aria-label="Group by"]'));
    await eventually(() => expect(document.body.textContent).toContain('Due date'));
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual([
      'None',
      'Project',
      'Status',
      'Priority',
      'Due date',
    ]);
  });

  const inDays = (days: number) => addDaysToDateString(todayString(), days);
  const focusApp = (period: '7days' | '14days', url = `/app/${WORK}/focus`) => {
    window.localStorage.removeItem('devbrain.tasks.collapsed.focus');
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks([
        ...SAMPLE.map((task) => ({ ...task })),
        fakeTask('tsk_soon', 'Write the guide', { dueDate: inDays(2) }),
        fakeTask('tsk_later', 'Renew the certificate', { dueDate: inDays(9) }),
        fakeTask('tsk_late', 'Reply to the questionnaire', { dueDate: inDays(-2) }),
        fakeTask('tsk_done', 'Draft the outline', {
          status: TaskStatus.COMPLETED,
          completedAt: new Date(),
        }),
      ]),
    );
    main.taskSettings.focusPeriod = period;
    return { main, app: startApp(main, { url }) };
  };

  it('opens on the Focus period setting, and changes the period from its views', async () => {
    const { app, main } = focusApp('7days');
    await eventually(() => expect(row('Write the guide')).toBeDefined());
    // due in nine days: after the next 7, so not on the page
    expect(row('Renew the certificate')).toBeUndefined();
    const day = (days: number) => DateTime.now().plus({ days });
    expect(
      main
        .callsTo('tasks.tree')
        .some((call) => JSON.stringify(call.input).includes(`"until":"${day(6).toISODate()}"`)),
    ).toBe(true);

    // the period's views: the setting's, Next 7 days, is the one shown
    const period = () => app.container.querySelector('[aria-label="Period"]')!;
    expect(byText(period(), 'button', 'Next 7 days')?.getAttribute('aria-pressed')).toBe('true');
    click(byText(period(), 'button', 'Next 14 days'));
    await eventually(() => expect(row('Renew the certificate')).toBeDefined());
    // for this page, in its URL: the setting stays the default
    expect(app.path()).toBe(`/app/${WORK}/focus?period=14days`);
    expect(main.callsTo('settings.set')).toHaveLength(0);
    // back on the setting's period, the param leaves the URL
    click(byText(period(), 'button', 'Next 7 days'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/focus`));
    await eventually(() => expect(row('Renew the certificate')).toBeUndefined());
  });

  it('lists the same set flat with Group by: None, and keeps that through the board', async () => {
    const { app } = focusApp('7days');
    await eventually(() => expect(row('Write the guide')).toBeDefined());
    click(byText(app.container, 'button', 'Display'));
    await eventually(() => expect(document.body.textContent).toContain('Group by'));
    click(document.querySelector('[aria-label="Group by"]'));
    await eventually(() => expect(byText(document.body, '[role="option"]', 'None')).not.toBeNull());
    click(byText(document.body, '[role="option"]', 'None'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/focus?group_by=none`));
    // one list, no headings: every group's tasks, and nothing from outside them
    await eventually(() => expect(headings(app)).toEqual([]));
    await eventually(() => expect(row('Write the guide')).toBeDefined());
    expect(row('Reply to the questionnaire')).toBeDefined();
    expect(row('Draft the outline')).toBeDefined();
    expect(row('Renew the certificate')).toBeUndefined();
    expect(row('Ship it')).toBeUndefined();

    // to the board and back: the list is flat as it was
    click(byText(document.querySelector('[aria-label="Layout"]')!, 'button', 'Board'));
    await eventually(() => expect(app.path()).toContain('view=board'));
    expect(app.path()).toContain('group_by=none');
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="page"]')?.getAttribute('data-view')).toBe(
        'board',
      ),
    );
    click(byText(document.querySelector('[aria-label="Layout"]')!, 'button', 'List'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/focus?group_by=none`));
    await eventually(() => expect(row('Write the guide')).toBeDefined());
    expect(headings(app)).toEqual([]);
  });

  it('keeps a completed task that was due before today, grouped by due date, under Earlier', async () => {
    const { app, main } = focusApp('7days', `/app/${WORK}/focus?group_by=due`);
    main.taskStores.get(WORK)!.tasks.push(
      fakeTask('tsk_done_late', 'Send the invoice', {
        status: TaskStatus.COMPLETED,
        completedAt: new Date(),
        dueDate: inDays(-3),
      }),
    );
    await eventually(() => expect(row('Write the guide')).toBeDefined());
    // the same set as any other grouping: Overdue holds the open late task, Earlier the done one
    await eventually(() => expect(row('Send the invoice')).toBeDefined());
    expect(row('Reply to the questionnaire')).toBeDefined();
    const labels = headings(app).map((text) => text.replace(/\d+$/, ''));
    expect(labels).toContain('Overdue');
    expect(labels).toContain('Earlier');
    expect(labels.indexOf('Earlier')).toBeGreaterThan(labels.indexOf('Overdue'));
  });

  it('groups its tasks by Focus or another way, and has the board as its other layout', async () => {
    const { app } = focusApp('7days', `/app/${WORK}/focus?view=list`);
    await eventually(() => expect(row('Write the guide')).toBeDefined());
    expect(headings(app).some((text) => text.startsWith('To do'))).toBe(true);
    expect(headings(app).some((text) => text.startsWith('Overdue'))).toBe(true);
    expect(headings(app).some((text) => text.startsWith('Completed'))).toBe(true);
    expect(document.title).toContain('Focus');
    // Group by starts with Focus and ends with None
    click(byText(app.container, 'button', 'Display'));
    await eventually(() => expect(document.body.textContent).toContain('Group by'));
    click(document.querySelector('[aria-label="Group by"]'));
    await eventually(() => expect(document.body.textContent).toContain('Due date'));
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual([
      'Focus',
      'Project',
      'Status',
      'Priority',
      'Due date',
      'None',
    ]);
    click(byText(document.body, '[role="option"]', 'Project'));
    await eventually(() => expect(app.path()).toContain('group_by=project'));
    await eventually(() =>
      expect(headings(app).some((text) => text.startsWith('No project'))).toBe(true),
    );
    // the same set, arranged another way: what the Focus grouping holds, overdue and completed
    // tasks too, and nothing from outside it
    expect(row('Write the guide')).toBeDefined();
    expect(row('Reply to the questionnaire')).toBeDefined();
    expect(row('Draft the outline')).toBeDefined();
    expect(row('Ship it')).toBeUndefined();
    expect(row('Build the page')).toBeUndefined();
    expect(row('Plan the launch')).toBeUndefined();
    expect(row('Renew the certificate')).toBeUndefined();

    const layouts = document.querySelector('[aria-label="Layout"]')!;
    click(byText(layouts, 'button', 'Board'));
    await eventually(() => expect(app.path()).toContain('view=board'));
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="page"]')?.getAttribute('data-view')).toBe(
        'board',
      ),
    );
    // the board holds the same set, with what is done in its Completed column
    await eventually(() => expect(document.body.textContent).toContain('Write the guide'));
    await eventually(() => expect(document.body.textContent).toContain('Draft the outline'));
    expect(document.body.textContent).toContain('Reply to the questionnaire');
    expect(document.body.textContent).not.toContain('Ship it');
    expect(document.body.textContent).not.toContain('Renew the certificate');
    // and back to the list, grouped as before
    click(byText(document.querySelector('[aria-label="Layout"]')!, 'button', 'List'));
    await eventually(() => expect(app.path()).not.toContain('view=board'));
    await eventually(() =>
      expect(headings(app).some((text) => text.startsWith('No project'))).toBe(true),
    );
  });
});

describe('Create task', () => {
  it("opens with C and creates with the settings' defaults", async () => {
    const { app, main } = tasksPage();
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    key(document.body, 'c');
    const title = () => document.querySelector<HTMLInputElement>('input[aria-label="Title"]');
    await eventually(() => expect(title()).not.toBeNull());
    const input = title()!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, 'Write the docs');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // the description in the rich text editor, as the task's page shows it: written as markdown
    const description = document.querySelector<HTMLElement>(
      '[role="dialog"] [role="textbox"][aria-label="Description"]',
    );
    (description as unknown as { editor: Editor }).editor
      .chain()
      .focus()
      .toggleBold()
      .insertContent('Draft')
      .unsetBold()
      .insertContent(' first')
      .run();
    // Expand makes it a page and Collapse back: the same editor, what was typed kept
    click(document.querySelector('[role="dialog"] button[aria-label="Expand"]'));
    await eventually(() =>
      expect(
        document.querySelector('[role="dialog"] button[aria-label="Collapse"]'),
      ).not.toBeNull(),
    );
    expect(
      document.querySelector('[role="dialog"] [role="textbox"][aria-label="Description"]'),
    ).toBe(description);
    click(document.querySelector('[role="dialog"] button[aria-label="Collapse"]'));
    await eventually(() =>
      expect(document.querySelector('[role="dialog"] button[aria-label="Expand"]')).not.toBeNull(),
    );
    click(byText(document.body, 'button', 'Create task'));
    await eventually(() => expect(main.callsTo('tasks.create')).toHaveLength(1));
    expect(main.callsTo('tasks.create')[0].input).toMatchObject({
      title: 'Write the docs',
      description: '**Draft** first',
      priority: TaskPriority.LOW,
      status: TaskStatus.NOT_STARTED,
    });
    await eventually(() => expect(app.text()).toContain('Write the docs'));
  });
});

describe('the undo stack', () => {
  const HOME = 'wsp_home' as WorkspaceId;

  /** Work's tasks page, with "Plan the launch" moved to the trash: one entry on the undo stack */
  async function trashedOne() {
    const main = new FakeMain([workspace(WORK, 'Work'), workspace(HOME, 'Home')], WORK);
    main.taskStores.set(WORK, new FakeTasks(SAMPLE.map((task) => ({ ...task }))));
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(row('Plan the launch')).toBeDefined());
    row('Plan the launch')!.focus();
    key(row('Plan the launch')!, 'x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    key(document.activeElement!, 'Backspace', { metaKey: true });
    await eventually(() => expect(main.callsTo('archive.archiveTask')).toHaveLength(1));
    return { main, app };
  }

  const undo = () => key(document.body, 'z', { metaKey: true });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 50));

  it('keeps its entries on going to Create workspace and coming back', async () => {
    const { main, app } = await trashedOne();
    await app.router.navigate({ to: '/workspaces/new' });
    await eventually(() => expect(app.path()).toBe('/workspaces/new'));
    app.router.history.back();
    await eventually(() => expect(app.text()).toContain('Build the page'));
    undo();
    await eventually(() => expect(main.callsTo('archive.restoreTask')).toHaveLength(1));
  });

  it('drops its entries on going from Create workspace into another workspace', async () => {
    const { main, app } = await trashedOne();
    await app.router.navigate({ to: '/workspaces/new' });
    await eventually(() => expect(app.path()).toBe('/workspaces/new'));
    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: HOME } });
    await eventually(() => expect(main.open).toBe(HOME));
    await eventually(() => expect(app.path()).toBe(`/app/${HOME}/tasks`));
    undo();
    await tick();
    expect(main.callsTo('archive.restoreTask')).toHaveLength(0);
  });

  it('drops its entries on a switch to another workspace', async () => {
    const { main, app } = await trashedOne();
    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: HOME } });
    await eventually(() => expect(main.open).toBe(HOME));
    await eventually(() => expect(app.path()).toBe(`/app/${HOME}/tasks`));
    undo();
    await tick();
    expect(main.callsTo('archive.restoreTask')).toHaveLength(0);
  });
});
