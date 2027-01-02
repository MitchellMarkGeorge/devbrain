import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskId, WorkspaceId } from '@common/ids';
import {
  LinkState,
  ProjectStatus,
  Provider,
  TaskPriority,
  TaskStatus,
  type DateString,
} from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import {
  byText,
  click,
  eventually,
  filterButton,
  menuItem,
  rightClick,
  startApp,
  stopApps,
} from './harness';
import { addDaysToDateString, todayString } from '@common/dates';

// The projects page (/app/$workspaceId/projects) and a project's page, over a fake main's projects.

const WORK = 'wsp_work' as WorkspaceId;
// a project page's tab, by its label
const TAB = '[role="group"][aria-label="Project"] button';

afterEach(() => {
  stopApps();
  vi.useRealTimers();
});

const auth = fakeProject('prj_auth', 'Auth Overhaul', { description: 'Move to PKCE.' });
const billing = fakeProject('prj_billing', 'Billing Revamp', { status: ProjectStatus.COMPLETED });
const empty = fakeProject('prj_empty', 'Mobile Onboarding', { status: ProjectStatus.NOT_STARTED });

function store() {
  return new FakeTasks(
    [
      fakeTask('tsk_pkce', 'Implement PKCE flow', {
        projectId: auth.id,
        status: TaskStatus.IN_PROGRESS,
      }),
      fakeTask('tsk_audit', 'Audit token storage', { projectId: auth.id }),
      fakeTask('tsk_adr', 'Draft ADR', { projectId: auth.id, status: TaskStatus.COMPLETED }),
      fakeTask('tsk_other', 'Unfiled task'),
    ],
    [{ ...auth }, { ...billing }, { ...empty }],
    [fakeNote('nte_pkce', 'PKCE design notes', { projectId: auth.id })],
  );
}

function open(url: string, tasks = store()) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, tasks);
  const app = startApp(main, { url: `/app/${WORK}${url}` });
  return { main, app, tasks };
}

function typeInto(input: HTMLInputElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setValue.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('the projects page', () => {
  it("lists the active projects with their progress from the list's stats", async () => {
    const { app, main } = open('/projects');
    await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    expect(app.text()).not.toContain('Billing Revamp');
    // 1 of 3 done (the completed task)
    expect(app.text()).toContain('33%');
    // the views, Active the current one; a status's view is one list, each row with its status
    const view = (label: string) => byText(app.container, '[role="group"] button', label);
    expect(view('Active')?.getAttribute('aria-pressed')).toBe('true');
    expect(view('All')?.getAttribute('aria-pressed')).toBe('false');
    expect(app.container.querySelector('[role="heading"]')).toBeNull();
    expect(main.callsTo('projects.stats')).toEqual([]);
  });

  it('groups All by status, each row without its status pill', async () => {
    const { app } = open('/projects');
    await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    click(byText(app.container, '[role="group"] button', 'All'));
    await eventually(() => expect(app.text()).toContain('Billing Revamp'));
    expect(app.path()).toBe(`/app/${WORK}/projects?status=all`);
    const headings = [...app.container.querySelectorAll('[role="heading"]')].map(
      (heading) => heading.textContent,
    );
    // in order, each with its count; On hold has none, so no group
    expect(headings).toEqual(['Active1', 'Not started1', 'Completed1']);
    const row = app.container.querySelector(`[data-project-id="${auth.id}"]`)!;
    expect(row.textContent).not.toContain('Active');
  });

  it('lists All flat, each row with its status, with Display › Group by › None', async () => {
    const { app } = open('/projects?status=all');
    await eventually(() => expect(app.text()).toContain('Billing Revamp'));
    const option = (label: string) => byText(document.body, '[role="option"]', label);
    click(byText(app.container, 'button', 'Display'));
    await eventually(() =>
      expect(document.querySelector('[aria-label="Group by"]')).not.toBeNull(),
    );
    click(document.querySelector('[aria-label="Group by"]'));
    await eventually(() => expect(option('None')).not.toBeNull());
    click(option('None'));
    await eventually(() =>
      expect(app.path()).toBe(`/app/${WORK}/projects?status=all&group_by=none`),
    );
    await eventually(() =>
      expect(app.container.querySelectorAll('[role="heading"]')).toHaveLength(0),
    );
    const row = app.container.querySelector(`[data-project-id="${auth.id}"]`)!;
    expect(row.textContent).toContain('Active');
  });

  it("offers Group by only in All's list", async () => {
    const { app } = open('/projects');
    await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    click(byText(app.container, 'button', 'Display'));
    await eventually(() => expect(document.body.textContent).toContain('Sort by'));
    expect(document.querySelector('[aria-label="Group by"]')).toBeNull();
  });

  it('shows every project with the filter in the URL, as cards', async () => {
    const { app } = open('/projects?status=all&view=card');
    await eventually(() => expect(app.text()).toContain('Billing Revamp'));
    expect(app.text()).toContain('33% · 1/3');
  });

  it('says when a view is empty', async () => {
    const { app } = open('/projects?status=on_hold');
    await eventually(() => expect(app.text()).toContain('No projects on hold'));
    expect(byText(app.container, 'button', 'New project')).not.toBeNull();
  });

  it('says when no project matches, and clears the filters, keeping the view', async () => {
    const { app } = open('/projects?status=all&due=overdue');
    await eventually(() => expect(app.text()).toContain('No projects match these filters'));
    click(byText(app.container, 'button', 'Clear filters'));
    await eventually(() => expect(app.text()).toContain('Billing Revamp'));
    expect(app.path()).toBe(`/app/${WORK}/projects?status=all`);
  });

  it('opens a project from its row', async () => {
    const { app } = open('/projects');
    await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    click(app.container.querySelector(`[data-project-id="${auth.id}"]`));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}`));
  });

  it('selects rows with their checkboxes, and sets their status from the selection bar', async () => {
    const { app, main } = open('/projects?status=all');
    await eventually(() => expect(app.text()).toContain('Billing Revamp'));
    const checkbox = (title: string) =>
      app.container.querySelector<HTMLElement>(`[aria-label="Select ${title}"]`);
    click(checkbox('Auth Overhaul'));
    click(checkbox('Billing Revamp'));
    const bar = () => app.container.querySelector('[aria-label="Selected projects"]');
    await eventually(() => expect(bar()?.textContent).toContain('2'));
    click(byText(bar()!, 'button', 'Status'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'On hold')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'On hold'));
    await eventually(() => expect(main.callsTo('projects.updateStatus')).toHaveLength(2));
    expect(main.callsTo('projects.updateStatus').map((call) => call.input)).toEqual([
      { id: auth.id, status: ProjectStatus.ON_HOLD },
      { id: billing.id, status: ProjectStatus.ON_HOLD },
    ]);
  });

  it('creates a project with its first tasks in one call, then opens it', async () => {
    const { app, main } = open('/projects');
    await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    // the toolbar has no New Project: the title bar's New creates one
    expect(byText(app.container, 'button', 'New Project')).toBeNull();
    click(document.querySelector('[aria-label="New"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'New project')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'New project'));
    const name = () => document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
    await eventually(() => expect(name()).not.toBeNull());
    // written as the Overview is: the description in the rich text editor
    const dialog = document.querySelector('[role="dialog"][aria-label="New project"]')!;
    expect(dialog.querySelector('[role="textbox"][aria-label="Description"]')).not.toBeNull();
    typeInto(name()!, 'Passkey Support');
    // "+ Add task" opens the composer: one added with Enter, the next with its Add task button
    click(byText(dialog, 'button', 'Add task'));
    const task = () => dialog.querySelector<HTMLInputElement>('input[aria-label="Task title"]');
    await eventually(() => expect(task()).not.toBeNull());
    typeInto(task()!, 'Audit WebAuthn libraries');
    task()!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    await eventually(() => expect(document.body.textContent).toContain('Audit WebAuthn libraries'));
    // Enter added the task: it didn't create the project around it
    expect(main.callsTo('projects.create')).toHaveLength(0);
    const addTask = () =>
      [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === 'Add task',
      )!;
    expect(addTask().disabled).toBe(true);
    typeInto(task()!, 'Design the enrolment flow');
    await eventually(() => expect(addTask().disabled).toBe(false));
    click(addTask());
    await eventually(() =>
      expect(document.body.textContent).toContain('Design the enrolment flow'),
    );
    expect(task()!.value).toBe('');
    // Esc closes the composer, not the dialog
    task()!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await eventually(() => expect(task()).toBeNull());
    expect(document.querySelector('[role="dialog"][aria-label="New project"]')).not.toBeNull();
    click(byText(document.body, 'button', 'Create project'));
    await eventually(() => expect(main.callsTo('projects.create')).toHaveLength(1));
    expect(main.callsTo('projects.create')[0].input).toMatchObject({
      title: 'Passkey Support',
      status: ProjectStatus.NOT_STARTED,
      color: '#2b7fff',
      // each with what the composer picked: core's low priority and no due date
      tasks: [
        { title: 'Audit WebAuthn libraries', priority: TaskPriority.LOW, dueDate: null },
        { title: 'Design the enrolment flow', priority: TaskPriority.LOW, dueDate: null },
      ],
    });
    expect(main.callsTo('tasks.create')).toEqual([]);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/prj_new4`));
    await eventually(() => expect(app.text()).toContain('2 not started'));
  });
});

describe("a project row's menu", () => {
  it('changes the status and the due date from Status › and Due date ›', async () => {
    const { app, main } = open('/projects');
    await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    const row = () => app.container.querySelector('[data-project-id="prj_auth"]')!;
    rightClick(row());
    // Open, then the status and date, as the bar's S and D change them
    expect((await menuItem('Open')).querySelector('svg')).not.toBeNull();
    click(await menuItem('Due date'));
    click(await menuItem('Today'));
    await eventually(() =>
      expect(main.callsTo('projects.update').map((call) => call.input)).toEqual([
        { id: auth.id, dueDate: todayString() },
      ]),
    );
    await eventually(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    rightClick(row());
    click(await menuItem('Status'));
    let onHold: HTMLElement | null = null;
    await eventually(() => {
      onHold = byText(document.body, '[role="menuitemradio"]', 'On hold');
      expect(onHold).not.toBeNull();
    });
    click(onHold);
    await eventually(() =>
      expect(main.callsTo('projects.updateStatus').map((call) => call.input)).toEqual([
        { id: auth.id, status: ProjectStatus.ON_HOLD },
      ]),
    );

    // ⌘Z takes each back, newest first, and says which: the row may not show the change
    const undo = () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true }),
      );
    // once the menu has closed and the write has answered (its undo is on the stack by then)
    await eventually(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    undo();
    await eventually(() =>
      expect(main.callsTo('projects.updateStatus').map((call) => call.input)).toEqual([
        { id: auth.id, status: ProjectStatus.ON_HOLD },
        { id: auth.id, status: auth.status },
      ]),
    );
    await eventually(() =>
      expect(document.body.textContent).toContain('UndoneProject status changed'),
    );
    undo();
    await eventually(() =>
      expect(main.callsTo('projects.update').map((call) => call.input)).toEqual([
        { id: auth.id, dueDate: todayString() },
        { id: auth.id, dueDate: auth.dueDate },
      ]),
    );
    await eventually(() =>
      expect(document.body.textContent).toContain('UndoneProject due date changed'),
    );
  });
});

describe("a project's page", () => {
  it.each([undefined, 'tasks'] as const)(
    "shows the project's own skeleton while it is slow to load, for the tab in the URL (%s)",
    async (tab) => {
      const { main, app } = open('/projects');
      await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
      const pending = () => app.container.querySelector('[data-testid="project-loading"]');
      const release = main.hold('projects.get');
      const navigation = app.router.navigate({
        to: '/app/$workspaceId/projects/$projectId',
        params: { workspaceId: WORK, projectId: auth.id },
        search: { tab },
      });
      await eventually(() => expect(pending()).not.toBeNull());
      // the Overview's two columns, or the Tasks tab's rows
      expect(pending()!.querySelector('[class*="layout"]') !== null).toBe(tab === undefined);
      release();
      await navigation;
      await eventually(() => expect(pending()).toBeNull());
      await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    },
  );

  it('shows the overview: the header and its progress, and records the view', async () => {
    const { app, main } = open(`/projects/${auth.id}`);
    const overview = () => app.container.querySelector('[data-testid="project-overview"]')!;
    await eventually(() => expect(overview().textContent).toContain('33%'));
    expect(overview().textContent).toContain('Auth Overhaul');
    expect(overview().textContent).toContain('Active');
    // a wide page: the progress is the rail's, not a pill under the name
    expect(overview().querySelector('[aria-label="Properties"][role="group"]')).toBeNull();
    expect(main.callsTo('recents.recordView').map((call) => call.input)).toEqual([{ id: auth.id }]);
  });

  it('lays the overview out as the document and a rail', async () => {
    const { app } = open(`/projects/${auth.id}`);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    // the rail, quiet: the properties, then the progress by status, nothing else
    await eventually(() => expect(rail().textContent).toContain('33%'));
    expect(rail().textContent).toContain('StatusActive');
    for (const row of ['1 completed', '1 in progress', '1 not started']) {
      expect(byText(rail(), 'button', row)).not.toBeNull();
    }
    // no overdue tasks: no Overdue row
    expect(rail().textContent).not.toContain('Overdue');
    expect(rail().textContent).not.toContain('Color');
    expect(rail().textContent).not.toContain('PKCE design notes');
  });

  it('lists under the description what is up next, the latest notes and what mentions it', async () => {
    const { app } = open(`/projects/${auth.id}`);
    const section = (title: string) =>
      [...app.container.querySelectorAll('section')].find(
        // the Overview's sections are h2s, under the page's h1
        (each) => each.querySelector('h2')?.textContent === title,
      );
    await eventually(() => expect(section('Up next')).toBeDefined());
    // the open tasks, in progress first, each without its project; not the completed one
    const upNext = [...section('Up next')!.querySelectorAll('[data-task-id]')].map((row) =>
      row.getAttribute('data-task-id'),
    );
    expect(upNext).toEqual(['tsk_pkce', 'tsk_audit']);
    expect(section('Up next')!.textContent).not.toContain('Auth Overhaul');
    expect(section('Notes')!.textContent).toContain('PKCE design notes');
    // All tasks opens the Tasks tab
    click(byText(section('Up next')!, 'button', 'All tasks'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=tasks`));
  });

  it("puts a subtask in progress in Up next, with its parent's pill", async () => {
    const tasks = store();
    tasks.tasks.push(
      fakeTask('tsk_rotate', 'Rotate the signing keys', {
        projectId: auth.id,
        status: TaskStatus.IN_PROGRESS,
        parentTaskId: 'tsk_audit' as TaskId,
        parentTask: {
          id: 'tsk_audit' as TaskId,
          title: 'Audit token storage',
          status: TaskStatus.NOT_STARTED,
        },
      }),
    );
    const { app } = open(`/projects/${auth.id}`, tasks);
    const section = () =>
      [...app.container.querySelectorAll('section')].find(
        (each) => each.querySelector('h2')?.textContent === 'Up next',
      );
    const row = () => section()?.querySelector('[data-task-id="tsk_rotate"]');
    await eventually(() => expect(row()).toBeTruthy());
    expect(row()!.textContent).toContain('Audit token storage');
  });

  it("counts every open task in Up next's heading, past the page it reads", async () => {
    const tasks = store();
    for (let i = 0; i < 25; i++) {
      tasks.tasks.push(fakeTask(`tsk_more${i}`, `More work ${i}`, { projectId: auth.id }));
    }
    const { app } = open(`/projects/${auth.id}`, tasks);
    const heading = () =>
      [...app.container.querySelectorAll('section')].find(
        (each) => each.querySelector('h2')?.textContent === 'Up next',
      );
    // the 2 open tasks of the store and the 25 added: 27, though the list read 20
    await eventually(() => expect(heading()?.textContent).toContain('27'));
    expect(heading()!.querySelectorAll('[data-task-id]')).toHaveLength(3);
  });

  it('leads Up next with a task in progress however many are due before it', async () => {
    const tasks = store();
    for (let i = 0; i < 25; i++) {
      tasks.tasks.push(
        fakeTask(`tsk_due${i}`, `Due soon ${i}`, {
          projectId: auth.id,
          dueDate: '2026-01-02' as DateString,
        }),
      );
    }
    // in progress, with no due date: after every dated task, past the twenty the section reads
    tasks.tasks.push(
      fakeTask('tsk_doing', 'Being done', { projectId: auth.id, status: TaskStatus.IN_PROGRESS }),
    );
    const { app } = open(`/projects/${auth.id}`, tasks);
    const rows = () =>
      [...app.container.querySelectorAll('section')]
        .find((each) => each.querySelector('h2')?.textContent === 'Up next')
        ?.querySelectorAll('[data-task-id]');
    await eventually(() => expect(rows()).toHaveLength(3));
    expect([...rows()!].map((row) => row.getAttribute('data-task-id'))).toContain('tsk_doing');
  });

  it('leaves out a section with nothing in it', async () => {
    const { app } = open(`/projects/${empty.id}`);
    await eventually(() => expect(app.text()).toContain('ProgressNo tasks'));
    const titles = [...app.container.querySelectorAll('section h2')].map((h) => h.textContent);
    expect(titles).not.toContain('Up next');
    expect(titles).not.toContain('Notes');
  });

  it("adds its dates from the rail's offer, in one range picker saved on Apply", async () => {
    const { app, main } = open(`/projects/${auth.id}`);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    await eventually(() => expect(rail().textContent).toContain('33%'));
    // unset, the dates offer themselves; there is no "+ Add"
    expect(rail().querySelector('[aria-label="Add property"]')).toBeNull();
    click(rail().querySelector('button[aria-label="Add dates"]'));
    // the quick range sets both ends; nothing is written until Apply
    const picker = () => document.querySelector<HTMLElement>('[aria-label="Start and due dates"]');
    const button = (label: string) =>
      [...(picker()?.querySelectorAll('button') ?? [])].find((found) =>
        found.textContent?.startsWith(label),
      ) ?? null;
    await eventually(() => expect(button('Today')).not.toBeNull());
    click(button('Today'));
    expect(main.callsTo('projects.update')).toEqual([]);
    // once the picker has drawn the range
    await new Promise((resolve) => setTimeout(resolve, 50));
    click(button('Apply'));
    await eventually(() =>
      expect(main.callsTo('projects.update').map((call) => call.input)).toEqual([
        { id: auth.id, startDate: todayString(), dueDate: todayString() },
      ]),
    );
  });

  it('renames the project from its title, and leaves an emptied one as it was', async () => {
    const { app, main } = open(`/projects/${auth.id}`);
    await eventually(() => expect(app.text()).toContain('1 not started'));
    // the heading holds the name's field, so the heading reads as the name
    const title = () =>
      app.container.querySelector<HTMLElement>('h1 [role="textbox"][aria-label="Name"]')!;
    expect(title().closest('h1')!.textContent).toBe('Auth Overhaul');
    title().textContent = '   ';
    title().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(title().textContent).toBe('Auth Overhaul');
    title().textContent = 'Auth Overhaul v2';
    title().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await eventually(() => expect(main.callsTo('projects.update')).toHaveLength(1));
    expect(main.callsTo('projects.update')[0].input).toMatchObject({
      id: auth.id,
      title: 'Auth Overhaul v2',
    });
  });

  it("shows not-found for a project that doesn't exist", async () => {
    const { app } = open('/projects/prj_gone');
    await eventually(() => expect(app.text()).toContain("There's nothing here"));
  });

  it("says where a synced project comes from, in the rail's second card", async () => {
    const tasks = store();
    tasks.projects.push(
      fakeProject('prj_linear', 'API Gateway v2', {
        external: {
          provider: Provider.LINEAR,
          state: LinkState.SYNCED,
          key: null,
          url: 'https://linear.app/acme/project/api-gateway',
          statusLabel: null,
          priorityLabel: null,
          lastSyncedAt: new Date(),
        },
      }),
    );
    const { app } = open('/projects/prj_linear', tasks);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    await eventually(() => expect(rail().textContent).toContain('Synced'));
    const group = rail().querySelector('section[aria-label="Synced from Linear"]')!;
    expect(group.querySelector('h2')?.textContent).toBe('Synced from Linear');
    expect(byText(group as HTMLElement, 'button', 'Linear')).not.toBeNull();
    expect(byText(group as HTMLElement, 'button', 'Open in Linear')).not.toBeNull();
    // not among the properties
    expect(rail().querySelector('section[aria-label="Properties"]')!.textContent).not.toContain(
      'Linear',
    );
  });

  it("draws a synced project's status and dates in its pill rows as pills that do nothing", async () => {
    // its dates are named without their year while that is this year
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 22, 12) });
    const tasks = store();
    tasks.projects.push(
      fakeProject('prj_rows', 'API Gateway v2', {
        status: ProjectStatus.ACTIVE,
        startDate: '2026-06-15' as never,
        dueDate: '2026-06-24' as never,
        external: {
          provider: Provider.LINEAR,
          state: LinkState.SYNCED,
          key: null,
          url: 'https://linear.app/acme/project/api-gateway',
          statusLabel: null,
          priorityLabel: null,
          lastSyncedAt: new Date(),
        },
      }),
    );
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(WORK, tasks);
    const app = startApp(main, { url: `/app/${WORK}/projects/prj_rows`, pageSize: 'narrow' });
    const overview = () =>
      app.container.querySelector<HTMLElement>('[data-testid="project-overview"]')!;
    await eventually(() => expect(overview()?.textContent).toContain('Jun 15 → Jun 24'));
    // the same capsules as a local project's, but spans: nothing to change
    for (const value of ['Active', 'Jun 15 → Jun 24']) {
      expect(byText(overview(), 'span[data-slot="badge"]', value)).not.toBeNull();
      expect(byText(overview(), 'button', value)).toBeNull();
    }
  });

  it("draws the rail as the task page's: a Properties card of unnamed values, and a card for its source", async () => {
    const tasks = store();
    tasks.projects.push(
      fakeProject('prj_card', 'API Gateway v2', {
        external: {
          provider: Provider.LINEAR,
          state: LinkState.SYNCED,
          key: null,
          url: 'https://linear.app/acme/project/api-gateway',
          statusLabel: null,
          priorityLabel: null,
          lastSyncedAt: new Date(),
        },
      }),
    );
    const { app } = open('/projects/prj_card', tasks);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    await eventually(() =>
      expect(rail().querySelector('section[aria-label="Synced from Linear"]')).not.toBeNull(),
    );
    const properties = rail().querySelector('section[aria-label="Properties"]')!;
    const source = rail().querySelector('section[aria-label="Synced from Linear"]')!;
    // a card each (`PropertyRail`)
    expect(properties.parentElement).not.toBe(source.parentElement);
    expect(properties.querySelector('h2')?.textContent).toBe('Properties');
    // the values with no capsule and no name drawn beside them; the names stay for a reader
    const list = properties.querySelector('dl')!;
    expect(list.getAttribute('data-names')).toBe('hidden');
    expect(list.getAttribute('data-values')).toBe('plain');
    expect([...properties.querySelectorAll('dt')].map((dt) => dt.textContent)).toContain('Status');
  });

  it('offers Move tasks here in the rail of a project with no tasks', async () => {
    const { app } = open(`/projects/${empty.id}`);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    await eventually(() => expect(rail().textContent).toContain('ProgressNo tasks'));
    click(byText(rail(), 'button', 'Move tasks here'));
    // the tasks in no project, to move in from their menus
    await eventually(() =>
      expect(app.path()).toBe(`/app/${WORK}/tasks?project=${encodeURIComponent('["none"]')}`),
    );
  });

  it('changes the status through its pill', async () => {
    const { app, main } = open(`/projects/${auth.id}`);
    await eventually(() => expect(app.text()).toContain('1 not started'));
    const overview = app.container.querySelector('[data-testid="project-overview"]')!;
    click(byText(overview, 'button', 'Active'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'On hold')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'On hold'));
    await eventually(() => expect(main.callsTo('projects.updateStatus')).toHaveLength(1));
    expect(main.callsTo('projects.updateStatus')[0].input).toEqual({
      id: auth.id,
      status: ProjectStatus.ON_HOLD,
    });
  });

  it("opens a status's tasks from its row in the rail's progress, completed ones too", async () => {
    const { app } = open(`/projects/${auth.id}`);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    await eventually(() => expect(byText(rail(), 'button', '1 completed')).not.toBeNull());
    click(byText(rail(), 'button', '1 completed'));
    await eventually(() => expect(app.path()).toContain('tab=tasks&status=all'));
    // the one completed task, whatever view the Tasks tab opens on by default
    await eventually(() =>
      expect(app.container.querySelectorAll('[data-task-id]')).toHaveLength(1),
    );
    expect(decodeURIComponent(app.path())).toContain('statuses=["completed"]');
  });

  it('leaves out a status with no tasks, but not Completed', async () => {
    const tasks = store();
    tasks.tasks = tasks.tasks.filter(
      (task) => task.projectId !== auth.id || task.status === TaskStatus.NOT_STARTED,
    );
    const { app } = open(`/projects/${auth.id}`, tasks);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    await eventually(() => expect(byText(rail(), 'button', '0 completed')).not.toBeNull());
    expect(rail().textContent).toContain('0%');
    expect(byText(rail(), 'button', '1 not started')).not.toBeNull();
    expect(rail().textContent).not.toContain('in progress');
  });

  it("opens the overdue tasks from the rail's Overdue row, in the list view", async () => {
    const today = todayString();
    const tasks = store();
    tasks.tasks.push(
      fakeTask('tsk_late', 'Rotate signing keys', {
        projectId: auth.id,
        dueDate: addDaysToDateString(today, -2),
      }),
      // due today: not overdue yet
      fakeTask('tsk_today', 'Write the runbook', { projectId: auth.id, dueDate: today }),
    );
    const { app } = open(`/projects/${auth.id}`, tasks);
    const rail = () => app.container.querySelector('[aria-label="Project details"]')!;
    await eventually(() => expect(byText(rail(), 'button', '1 overdue')).not.toBeNull());
    click(byText(rail(), 'button', '1 overdue'));
    await eventually(() =>
      expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=tasks&due=overdue&view=list`),
    );
    await eventually(() => expect(app.text()).toContain('Rotate signing keys'));
  });

  it('copies the project as Markdown from its menu', async () => {
    const { app, main } = open(`/projects/${auth.id}`);
    await eventually(() => expect(app.text()).toContain('1 not started'));
    click(app.container.querySelector('button[aria-label="More actions"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Copy as Markdown')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Copy as Markdown'));
    await eventually(() =>
      expect(main.callsTo('projects.toMarkdown').map((call) => call.input)).toEqual([
        { id: auth.id },
      ]),
    );
  });

  it('gives each tab an entry, so Back and Forward step through them', async () => {
    const { app } = open(`/projects/${auth.id}`);
    await eventually(() => expect(app.text()).toContain('1 not started'));
    const length = app.router.history.length;
    click(byText(app.container, TAB, 'Notes'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=notes`));
    expect(app.router.history.length).toBe(length + 1);
    await eventually(() => expect(app.text()).toContain('PKCE design notes'));
    click(byText(app.container, TAB, 'Tasks'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=tasks`));
    app.router.history.back();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=notes`));
    app.router.history.back();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}`));
    app.router.history.forward();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=notes`));
  });

  it('goes to the projects list once moved to the trash, whatever tabs were opened', async () => {
    const { app } = open('/projects');
    await eventually(() => expect(app.text()).toContain('Auth Overhaul'));
    app.router.history.push(`/app/${WORK}/projects/${auth.id}`);
    await eventually(() => expect(app.text()).toContain('1 not started'));
    click(byText(app.container, TAB, 'Notes'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=notes`));
    click(byText(app.container, TAB, 'Tasks'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/${auth.id}?tab=tasks`));
    click(document.querySelector('[aria-label="More actions"]'));
    click(await menuItem('Move to trash'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects`));
  });

  it("lists only the project's tasks on its Tasks tab, with no project filter", async () => {
    const { app } = open(`/projects/${auth.id}?tab=tasks&status=all`);
    await eventually(() => expect(app.text()).toContain('Audit token storage'));
    expect(app.text()).toContain('Draft ADR');
    expect(app.text()).not.toContain('Unfiled task');
    click(filterButton(app.container));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Priority')).not.toBeNull(),
    );
    expect(byText(document.body, '[role="menuitem"]', 'Project')).toBeNull();
  });

  it('shows the tabs as views, in plain words', async () => {
    const { app } = open(`/projects/${auth.id}`);
    await eventually(() => expect(app.text()).toContain('1 not started'));
    const tab = (label: string) => byText(app.container, TAB, label);
    expect(tab('Overview')?.getAttribute('aria-pressed')).toBe('true');
    expect(tab('Tasks')?.textContent).toBe('Tasks');
    expect(tab('Notes')?.textContent).toBe('Notes');
  });

  it('holds every task on its Tasks tab, completed ones too, each without its project', async () => {
    const { app } = open(`/projects/${auth.id}?tab=tasks`);
    await eventually(() => expect(app.text()).toContain('Audit token storage'));
    expect(app.text()).toContain('Draft ADR');
    // the tab's row: the tabs, then Filter and Display; no New task
    expect(byText(app.container, TAB, 'Tasks')?.getAttribute('aria-pressed')).toBe('true');
    expect(filterButton(app.container)).not.toBeNull();
    expect(byText(app.container, 'button', 'New task')).toBeNull();
  });

  it('lists its notes as rows without the project, which select', async () => {
    const { app } = open(`/projects/${auth.id}?tab=notes`);
    await eventually(() => expect(app.text()).toContain('PKCE design notes'));
    const row = app.container.querySelector<HTMLElement>('[data-note-id="nte_pkce"]')!;
    expect(row.querySelector('[data-entity-type="project"]')).toBeNull();
    expect(row.textContent).not.toContain('Auth Overhaul');
    click(app.container.querySelector('[aria-label="Select PKCE design notes"]'));
    await eventually(() => expect(app.text()).toContain('1 selected'));
    expect(byText(app.container, 'button', 'New note')).not.toBeNull();
  });

  it('files a task created from its "…" menu in the project', async () => {
    const { app, main } = open(`/projects/${auth.id}?tab=tasks`);
    await eventually(() => expect(app.text()).toContain('Audit token storage'));
    click(document.querySelector('[aria-label="More actions"]'));
    click(await menuItem('New task'));
    const title = () => document.querySelector<HTMLInputElement>('input[aria-label="Title"]');
    await eventually(() => expect(title()).not.toBeNull());
    typeInto(title()!, 'Rotate keys');
    click(byText(document.body, 'button', 'Create task'));
    await eventually(() => expect(main.callsTo('tasks.create')).toHaveLength(1));
    expect(main.callsTo('tasks.create')[0].input).toMatchObject({
      title: 'Rotate keys',
      projectId: auth.id,
    });
  });
});

describe('the project pill on a task row', () => {
  const summary = { id: auth.id, title: auth.title, color: auth.color };
  const withPill = () =>
    new FakeTasks(
      [fakeTask('tsk_audit', 'Audit token storage', { projectId: auth.id, project: summary })],
      [{ ...auth }],
    );
  const row = () => document.querySelector<HTMLElement>('[role="row"][data-task-id="tsk_audit"]');

  it('shows on the tasks page, even filtered to the project', async () => {
    open(`/tasks?project=${auth.id}`, withPill());
    await eventually(() => expect(row()).not.toBeNull());
    expect(row()!.textContent).toContain('Auth Overhaul');
  });

  it("is left off on the project's own Tasks tab", async () => {
    open(`/projects/${auth.id}?tab=tasks`, withPill());
    await eventually(() => expect(row()).not.toBeNull());
    expect(row()!.textContent).not.toContain('Auth Overhaul');
  });
});
