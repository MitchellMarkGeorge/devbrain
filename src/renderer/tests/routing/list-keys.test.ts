import { afterEach, describe, expect, it } from 'vitest';
import type { TaskId, WorkspaceId } from '@common/ids';
import { TaskStatus, type ArchivedEntity } from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeCalendar, FakeCalendar } from './fake-calendar';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, startApp, stopApps } from './harness';

// The list keys as the pages mount them: each page's main list is an ambient key scope, so ↓ works
// on arriving, without a click into the list, and lands on the first row (↑ on the last). Each list
// runs its own keys, whichever registered last: a project Overview's Open tasks while focus is in
// it, not Recently completed; a task sheet's subtasks while focus is in them. Nothing fires while
// typing in a field or the editor.
//
// No page shows a task sheet beside a list today (the list views open a task as a page; the board,
// the calendar and a note page show sheets), so a page's list with a sheet open is covered by the
// dispatcher's tests (tests/keyboard/dispatcher.test.ts).

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

const PROJECT = fakeProject('prj_auth', 'Auth Overhaul');

function store() {
  return new FakeTasks(
    [
      fakeTask('tsk_plan', 'Plan the launch'),
      fakeTask('tsk_draft', 'Draft the post', { parentTaskId: 'tsk_plan' as TaskId }),
      fakeTask('tsk_review', 'Review the post', { parentTaskId: 'tsk_plan' as TaskId }),
      fakeTask('tsk_build', 'Build the page', {
        status: TaskStatus.IN_PROGRESS,
        projectId: PROJECT.id,
      }),
      fakeTask('tsk_pkce', 'Implement PKCE flow', { projectId: PROJECT.id }),
      fakeTask('tsk_adr', 'Draft ADR', { projectId: PROJECT.id, status: TaskStatus.COMPLETED }),
    ],
    [{ ...PROJECT }, fakeProject('prj_billing', 'Billing Revamp')],
    [fakeNote('nte_plan', 'Launch plan'), fakeNote('nte_pkce', 'PKCE design notes')],
  );
}

const TRASHED = new Date(2026, 5, 20);
const TRASH: ArchivedEntity[] = [
  {
    id: 'tsk_old' as TaskId,
    entityType: 'tasks',
    title: 'Old task',
    archivedAt: TRASHED,
    status: TaskStatus.NOT_STARTED,
    project: null,
    external: null,
  },
  {
    id: 'tsk_older' as TaskId,
    entityType: 'tasks',
    title: 'Older task',
    archivedAt: TRASHED,
    status: TaskStatus.NOT_STARTED,
    project: null,
    external: null,
  },
];

function start(url: string) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, store());
  main.routes.set('archive.listArchived', () => [{ items: TRASH, nextCursor: null }, []]);
  main.calendarStores.set(
    WORK,
    new FakeCalendar([fakeCalendar('cal_work', 'Work', { isPrimary: true })], []),
  );
  const app = startApp(main, { url: `/app/${WORK}${url}` });
  return { main, app };
}

function key(name: string, target: EventTarget = document.activeElement ?? document.body) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
const inSheet = (el: Element) => sheet()?.contains(el) ?? false;
// a row of the page's list, or of the sheet's subtasks, by its title
const pageRow = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="row"]')].find(
    (el) => !inSheet(el) && el.textContent?.includes(title),
  );
const sheetRow = (title: string) =>
  [...(sheet()?.querySelectorAll<HTMLElement>('[role="row"]') ?? [])].find((el) =>
    el.textContent?.includes(title),
  );
const focusedRow = () => document.activeElement?.closest('[role="row"]');

/** Arrives at `url` from Home's sidebar link, which keeps focus, as a click does. */
async function arrive(url: string, link: string, firstRow: string) {
  const started = start('/home');
  const { app } = started;
  await eventually(() => expect(app.text()).toContain('Work recents.list'));
  const anchor = byText(app.container, 'nav[aria-label="Main"] a', link)!;
  anchor.focus();
  click(anchor);
  await eventually(() => expect(app.path()).toBe(`/app/${WORK}${url}`));
  await eventually(() => expect(pageRow(firstRow)).toBeDefined());
  expect(document.activeElement).toBe(anchor);
  return started;
}

describe('a page’s main list', () => {
  it('takes ↓ on arriving at Tasks, from the sidebar link, landing on the first row', async () => {
    await arrive('/tasks', 'Tasks', 'Plan the launch');
    expect(key('ArrowDown').defaultPrevented).toBe(true);
    await eventually(() => expect(focusedRow()).toBe(pageRow('Plan the launch')));
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Draft the post')));
  });

  it('takes ↑ from nothing to the last row', async () => {
    const { app } = start('/tasks');
    await eventually(() => expect(pageRow('Implement PKCE flow')).toBeDefined());
    expect(app.container.contains(document.activeElement)).toBe(false);
    key('ArrowUp', document.body);
    await eventually(() => expect(focusedRow()).toBe(pageRow('Implement PKCE flow')));
  });

  it('takes ↓ on arriving at the group view', async () => {
    start('/tasks?groupBy=status');
    await eventually(() => expect(pageRow('Plan the launch')).toBeDefined());
    key('ArrowDown', document.body);
    await eventually(() => expect(focusedRow()?.textContent).toContain('Plan the launch'));
  });

  it('takes ↓ on arriving at Projects, Notes and Trash', async () => {
    await arrive('/projects', 'Projects', 'Auth Overhaul');
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Auth Overhaul')));
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Billing Revamp')));
    stopApps();

    await arrive('/notes', 'Notes', 'Launch plan');
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Launch plan')));
    stopApps();

    // Trash's link is an icon in the sidebar's footer: arrive with focus on nothing
    start('/trash');
    await eventually(() => expect(pageRow('Old task')).toBeDefined());
    key('ArrowDown', document.body);
    await eventually(() => expect(focusedRow()).toBe(pageRow('Old task')));
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Older task')));
  });

  it('selects in Trash with x and opens with ↵ once a row has focus', async () => {
    const { app } = start('/trash');
    await eventually(() => expect(pageRow('Old task')).toBeDefined());
    key('ArrowDown', document.body);
    await eventually(() => expect(focusedRow()).toBe(pageRow('Old task')));
    key('x');
    await eventually(() => expect(app.text()).toContain('1 selected'));
    key('Escape');
    await eventually(() => expect(app.text()).not.toContain('1 selected'));
    key('Enter');
    await eventually(() => expect(app.path()).toContain('tsk_old'));
  });

  it('takes ↓ on arriving at a project’s Overview into Open tasks, not Recently completed', async () => {
    start(`/projects/${PROJECT.id}`);
    await eventually(() => expect(pageRow('Draft ADR')).toBeDefined());
    await eventually(() => expect(pageRow('Build the page')).toBeDefined());
    key('ArrowDown', document.body);
    await eventually(() => expect(focusedRow()?.textContent).toMatch(/Build the page|PKCE/));
    expect(document.querySelector('[data-testid="overview-done"]')?.contains(focusedRow()!)).toBe(
      false,
    );
  });

  it('leaves ↵, x and the status keys to what has focus while no row has it', async () => {
    const { main } = await arrive('/tasks', 'Tasks', 'Plan the launch');
    // ↵ on the sidebar's link is the link's, not the list's Open
    for (const name of ['Enter', 'x', '2', 's']) {
      expect(key(name).defaultPrevented).toBe(false);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(main.callsTo('tasks.updateStatus')).toEqual([]);
    expect(document.body.textContent).not.toContain('1 selected');
  });

  it('leaves ↓ to a widget that moves focus with arrows, such as Trash’s tabs', async () => {
    const { app } = start('/trash');
    await eventually(() => expect(pageRow('Old task')).toBeDefined());
    const tab = byText(app.container, '[data-slot="toggle-group"] button', 'Tasks')!;
    tab.focus();
    expect(key('ArrowDown', tab).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(tab);
  });
});

describe('each list’s own keys', () => {
  const done = () => document.querySelector<HTMLElement>('[data-testid="overview-done"]')!;
  const openRow = (title: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="row"]')].find(
      (el) => !done().contains(el) && el.textContent?.includes(title),
    );
  const doneRow = (title: string) =>
    [...done().querySelectorAll<HTMLElement>('[role="row"]')].find((el) =>
      el.textContent?.includes(title),
    );

  it('move through a project’s Open tasks while focus is in them, not Recently completed', async () => {
    start(`/projects/${PROJECT.id}`);
    await eventually(() => expect(doneRow('Draft ADR')).toBeDefined());
    await eventually(() => expect(openRow('Implement PKCE flow')).toBeDefined());
    const [first, second] = [...document.querySelectorAll<HTMLElement>('[role="row"]')].filter(
      (el) => !done().contains(el),
    );
    first.focus();
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(second));
    key('ArrowUp');
    await eventually(() => expect(focusedRow()).toBe(first));
  });

  it('set the status of the row focused in Recently completed', async () => {
    const { main } = start(`/projects/${PROJECT.id}`);
    await eventually(() => expect(doneRow('Draft ADR')).toBeDefined());
    doneRow('Draft ADR')!.focus();
    key('1');
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
    expect(main.callsTo('tasks.updateStatus')[0].input).toEqual({
      id: 'tsk_adr',
      status: TaskStatus.NOT_STARTED,
    });
  });
});

describe('a task sheet’s subtasks', () => {
  async function withSheet() {
    const started = start('/calendar?sheet=tsk_plan');
    await eventually(() => expect(sheetRow('Review the post')).toBeDefined());
    return started;
  }

  it('are driven by the list keys while focus is in them', async () => {
    const { main } = await withSheet();
    sheetRow('Draft the post')!.focus();
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(sheetRow('Review the post')));
    key('2');
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
    expect(main.callsTo('tasks.updateStatus')[0].input).toEqual({
      id: 'tsk_review',
      status: TaskStatus.IN_PROGRESS,
    });
  });

  it('are not ambient: ↓ from the sheet’s buttons leaves them be', async () => {
    await withSheet();
    const button = sheet()!.querySelector<HTMLElement>('button')!;
    button.focus();
    expect(key('ArrowDown', button).defaultPrevented).toBe(false);
    expect(focusedRow()).toBeFalsy();
  });

  it('take no keys while typing in the sheet’s title or its editor', async () => {
    const { main } = await withSheet();
    await eventually(() =>
      expect(sheet()?.querySelector('[role="textbox"][aria-label="Description"]')).toBeTruthy(),
    );
    const title = sheet()!.querySelector<HTMLInputElement>('input[aria-label="Title"]')!;
    const description = sheet()!.querySelector<HTMLElement>(
      '[role="textbox"][aria-label="Description"]',
    )!;
    for (const target of [title, description]) {
      target.focus();
      // the field's own keys (↵ saves the title) are its; none reaches the subtasks
      for (const name of ['ArrowDown', 'ArrowUp', 'x', '2', 'Home', 'End', 'Enter']) {
        key(name, target);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(focusedRow()).toBeFalsy();
    expect(main.callsTo('tasks.updateStatus')).toEqual([]);
  });
});

describe('an ambient list while typing', () => {
  it('takes no keys in a field outside it: the Overview’s “Add task…”', async () => {
    const { app, main } = start(`/projects/${PROJECT.id}`);
    await eventually(() => expect(pageRow('Build the page')).toBeDefined());
    const field = app.container.querySelector<HTMLInputElement>(
      'input:not([type="checkbox"]):not([type="hidden"])',
    );
    expect(field).not.toBeNull();
    // in no key scope, so the Open tasks list is ambient, but a typing target takes no list keys
    expect(field!.closest('[data-key-scope]')).toBeNull();
    field!.focus();
    for (const name of ['ArrowDown', 'ArrowUp', 'x', '2', 'f', 'Home', 'End']) {
      expect(key(name, field!).defaultPrevented).toBe(false);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(field);
    expect(main.callsTo('tasks.updateStatus')).toEqual([]);
  });
});

describe('the shortcuts dialog', () => {
  // the sections as drawn, in order, with the one marked as this page's
  const sections = () =>
    [...document.querySelectorAll('[role="dialog"] section')].map((section) =>
      section.hasAttribute('data-here')
        ? `${section.querySelector('h3')!.textContent} (here)`
        : section.querySelector('h3')!.textContent,
    );
  const openShortcuts = (target: Element = document.activeElement ?? document.body) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }),
    );
  const toggle = () =>
    [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) =>
      /^Show (all|fewer) shortcuts$/.test(button.textContent ?? ''),
    );

  it('opens on Tasks on the list keys and those for every page, and shows the rest on asking', async () => {
    start('/tasks');
    await eventually(() => expect(pageRow('Plan the launch')).toBeDefined());
    openShortcuts(document.body);
    await eventually(() =>
      expect(sections()).toEqual(['Lists (here)', 'Everywhere', 'Dialogs and search']),
    );
    expect(toggle()?.textContent).toBe('Show all shortcuts');
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');
    click(toggle()!);
    await eventually(() =>
      expect(sections()).toEqual([
        'Lists (here)',
        'Everywhere',
        'Calendar',
        'Board',
        'Dialogs and search',
      ]),
    );
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    click(toggle()!);
    await eventually(() => expect(sections()).toHaveLength(3));
  });

  it('opens on the board’s keys on the board', async () => {
    start('/tasks?view=board');
    await eventually(() =>
      expect(document.querySelector('section[aria-label="Not started"]')).not.toBeNull(),
    );
    openShortcuts(document.body);
    await eventually(() =>
      expect(sections()).toEqual(['Board (here)', 'Everywhere', 'Dialogs and search']),
    );
  });

  it('opens on the keys for every page where no part of the page has keys, as on Home', async () => {
    const { app } = start('/home');
    await eventually(() => expect(app.text()).toContain('Work recents.list'));
    openShortcuts(document.body);
    await eventually(() => expect(sections()).toEqual(['Everywhere', 'Dialogs and search']));
    expect(toggle()).toBeDefined();
  });
});

describe('selecting rows', () => {
  const held = (name: string, target: Element = document.activeElement ?? document.body) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, repeat: true, bubbles: true, cancelable: true }),
    );
  const shiftKey = (name: string) =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: name, shiftKey: true, bubbles: true, cancelable: true }),
    );
  // a click with Shift held, as the browser sends one
  function shiftClick(element: Element) {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      element.dispatchEvent(new MouseEvent(type, { bubbles: true, shiftKey: true }));
    }
  }
  const checkbox = (title: string) =>
    document.querySelector<HTMLElement>(`[aria-label="Select ${title}"]`)!;
  const selectedText = (app: { text(): string }) => /(\d+) selected/.exec(app.text())?.[1];

  it('extends the selection with Shift+↓ and takes it back with Shift+↑, as in Linear', async () => {
    const { app } = start('/tasks');
    await eventually(() => expect(pageRow('Plan the launch')).toBeDefined());
    pageRow('Plan the launch')!.focus();
    shiftKey('ArrowDown');
    await eventually(() => expect(selectedText(app)).toBe('2'));
    expect(focusedRow()).toBe(pageRow('Draft the post'));
    shiftKey('ArrowDown');
    await eventually(() => expect(selectedText(app)).toBe('3'));
    shiftKey('ArrowUp');
    await eventually(() => expect(selectedText(app)).toBe('2'));
    // a plain move ends it: the next Shift+↓ starts from where focus is
    key('ArrowDown');
    key('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Build the page')));
    shiftKey('ArrowDown');
    await eventually(() => expect(selectedText(app)).toBe('4'));
  });

  it('extends the selection with Shift+j and Shift+k too', async () => {
    const { app } = start('/notes');
    await eventually(() => expect(pageRow('PKCE design notes')).toBeDefined());
    pageRow('Launch plan')!.focus();
    shiftKey('J');
    await eventually(() => expect(selectedText(app)).toBe('2'));
    shiftKey('K');
    await eventually(() => expect(selectedText(app)).toBe('1'));
  });

  it('selects the rows between two checkboxes with Shift on the second, as in Gmail', async () => {
    const { app } = start('/tasks');
    await eventually(() => expect(pageRow('Build the page')).toBeDefined());
    click(checkbox('Plan the launch'));
    await eventually(() => expect(selectedText(app)).toBe('1'));
    shiftClick(checkbox('Build the page'));
    // Plan, its two subtasks, and Build
    await eventually(() => expect(selectedText(app)).toBe('4'));
    // and unselects the same way: Draft is selected, so Draft to Build (the last ticked) go
    shiftClick(checkbox('Draft the post'));
    await eventually(() => expect(selectedText(app)).toBe('1'));
  });

  it('selects every row with ⌘A, and Esc clears it', async () => {
    const { app } = start('/projects');
    await eventually(() => expect(pageRow('Billing Revamp')).toBeDefined());
    pageRow('Auth Overhaul')!.focus();
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'a',
        code: 'KeyA',
        // the harness's window is macOS's: ⌘A
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await eventually(() => expect(selectedText(app)).toBe('2'));
    key('Escape');
    await eventually(() => expect(selectedText(app)).toBeUndefined());
  });

  it('selects once when x is held, rather than flickering', async () => {
    const { app } = start('/notes');
    await eventually(() => expect(pageRow('Launch plan')).toBeDefined());
    pageRow('Launch plan')!.focus();
    key('x');
    for (let i = 0; i < 5; i++) held('x');
    await eventually(() => expect(selectedText(app)).toBe('1'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(selectedText(app)).toBe('1');
  });

  it('keeps moving while ↓ or j is held', async () => {
    start('/tasks');
    await eventually(() => expect(pageRow('Implement PKCE flow')).toBeDefined());
    key('j', document.body);
    await eventually(() => expect(focusedRow()).toBe(pageRow('Plan the launch')));
    held('j');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Draft the post')));
    held('ArrowDown');
    await eventually(() => expect(focusedRow()).toBe(pageRow('Review the post')));
  });

  it('extends Trash’s selection with Shift+↓', async () => {
    const { app } = start('/trash');
    await eventually(() => expect(pageRow('Older task')).toBeDefined());
    key('ArrowDown', document.body);
    await eventually(() => expect(focusedRow()).toBe(pageRow('Old task')));
    shiftKey('ArrowDown');
    await eventually(() => expect(selectedText(app)).toBe('2'));
  });
});
