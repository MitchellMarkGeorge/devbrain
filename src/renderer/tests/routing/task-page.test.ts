import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { WorkspaceId } from '@common/ids';
import { addDaysToDateString, todayString } from '@common/dates';
import { LinkState, Provider, TaskPriority, TaskStatus } from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeEvent } from './fake-calendar';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, menuItem, rightClick, startApp, stopApps } from './harness';

// The task page (/app/$workspaceId/tasks/$taskId) over a fake main's tasks.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

/**
 * Sets the clock to a Wednesday morning for the test: Schedule time's week leaves the weekend out
 * at this width, so by the real clock a time today, or the free hours of today and tomorrow, are
 * not on it from Friday evening to Sunday.
 */
function midweek() {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 17, 10, 0) });
  onTestFinished(() => void vi.useRealTimers());
}

function mainWith(store: FakeTasks) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, store);
  return main;
}

const parent = fakeTask('tsk_pkce', 'Implement OAuth2 PKCE flow', {
  status: TaskStatus.IN_PROGRESS,
  description: 'Replace the implicit flow.',
});
const subtask = fakeTask('tsk_mobile', 'Mobile fallback', { parentTaskId: parent.id });

function store() {
  return new FakeTasks(
    [{ ...parent }, { ...subtask }],
    [],
    [fakeNote('nte_pkce', 'PKCE design notes', { linkedTaskId: parent.id })],
  );
}

// whether `text` was on the page in the frame `testId` first appeared in
function firstFrameHas(container: HTMLElement, testId: string, text: string) {
  let seen: boolean | undefined;
  const observer = new MutationObserver(() => {
    const page = container.querySelector(`[data-testid="${testId}"]`);
    if (page && seen === undefined) seen = (page.textContent ?? '').includes(text);
  });
  observer.observe(container, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    return seen;
  };
}

describe('the task page', () => {
  it('draws its own loading state while its task is slow to load', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(app.text()).toContain('Implement OAuth2 PKCE flow'));
    const release = main.hold('tasks.get');
    const navigation = app.router.navigate({
      to: '/app/$workspaceId/tasks/$taskId',
      params: { workspaceId: WORK, taskId: parent.id },
    });
    const pending = () => app.container.querySelector('[data-testid="task-loading"]');
    await eventually(() => expect(pending()).not.toBeNull());
    release();
    await navigation;
    await eventually(() => expect(pending()).toBeNull());
    expect(app.container.querySelector('[data-testid="task-page"]')).not.toBeNull();
  });

  it('shows the task, its properties, its subtasks and its note, and records the view', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    const page = app.container.querySelector('[data-testid="task-page"]')!;
    expect(page.textContent).toContain('Implement OAuth2 PKCE flow');
    // the page's heading holds the title's field: the heading is named by the task's title
    const heading = page.querySelector('h1')!;
    expect(heading.querySelector('[role="textbox"][aria-label="Title"]')).not.toBeNull();
    expect(heading.hasAttribute('aria-label')).toBe(false);
    expect(heading.textContent).toBe('Implement OAuth2 PKCE flow');
    expect(page.textContent).toContain('In progress');
    expect(page.textContent).toContain('Subtasks');
    await eventually(() => expect(page.textContent).toContain('Task note'));
    expect(main.callsTo('recents.recordView').map((call) => call.input)).toEqual([
      { id: parent.id },
    ]);
  });

  it("outlines the page without a jump: the title, then its sections and the rail's Properties", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const page = () => app.container.querySelector('[data-testid="task-page"]')!;
    await eventually(() => expect(page().textContent).toContain('Subtasks'));
    const outline = [...page().querySelectorAll('h1, h2, h3, h4, h5, h6')].map(
      (heading) => `${heading.tagName} ${heading.textContent}`,
    );
    expect(outline[0]).toBe('H1 Implement OAuth2 PKCE flow');
    // every heading under the title is one level down: the column's sections
    expect(outline.slice(1).every((line) => line.startsWith('H2 '))).toBe(true);
    expect(outline).toContain('H2 Subtasks');
    // its task note is a pill under the title, not a section
    expect(outline).not.toContain('H2 Task note');
    // the rail's card is headed too, a section a screen reader also finds by its name
    expect(outline).toContain('H2 Properties');
    expect(page().querySelector('section[aria-label="Properties"]')).not.toBeNull();
  });

  it("names the task's project from the task, though no picker lists it (completed)", async () => {
    const task = fakeTask('tsk_shipped', 'Write the launch post', {
      projectId: 'prj_done' as never,
      project: { id: 'prj_done' as never, title: 'Shipped launch', color: '#123456' },
    });
    const main = mainWith(new FakeTasks([task]));
    // the pickers' list holds open projects only
    main.routes.set('projects.list', () => [{ items: [], nextCursor: null }, []]);
    const app = startApp(main, { url: `/app/${WORK}/tasks/${task.id}` });
    await eventually(() =>
      expect(app.container.querySelector('section[aria-label="Project"]')?.textContent).toContain(
        'Shipped launch',
      ),
    );
  });

  it("shows not-found for a task that doesn't exist", async () => {
    const app = startApp(mainWith(store()), { url: `/app/${WORK}/tasks/tsk_gone` });
    await eventually(() => expect(app.text()).toContain("There's nothing here"));
  });

  it("schedules time in a dialog over the page, from its row and from the page's menu", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    // nothing scheduled: no pill, and its row offers it
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    expect(app.container.querySelector('[data-testid="task-scheduled"]')).toBeNull();
    click(app.container.querySelector('[aria-label="Add property"]'));
    const add = await menuItem('Schedule time');

    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    const named = () => dialog()?.querySelector('[data-testid="schedule-time-task"]')?.textContent;
    click(add);
    await eventually(() => expect(named()).toBe('Implement OAuth2 PKCE flow'));
    expect(dialog()!.textContent).toContain('Nothing scheduled');
    // the page behind is the task's still, and nothing is scheduled by opening it
    expect(app.path()).toContain(`/tasks/${parent.id}`);
    expect(main.callsTo('timeBlocks.create')).toEqual([]);

    click(byText(dialog()!, 'button', 'Done'));
    await eventually(() => expect(dialog()).toBeNull());

    // its menu opens the same dialog
    click(document.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Schedule time…'));
    await eventually(() => expect(named()).toBe('Implement OAuth2 PKCE flow'));
    expect(app.path()).toContain(`/tasks/${parent.id}`);
  });

  it("unschedules one of the task's times from the dialog, with its ×", async () => {
    midweek();
    const main = mainWith(store());
    // earlier today: on the week the dialog opens on, and over, so the pill still says Schedule time
    const start = new Date();
    start.setHours(0, 30, 0, 0);
    main.timeBlocks.push({
      id: 'tbk_today' as never,
      taskId: parent.id,
      startAt: start,
      endAt: new Date(start.getTime() + 60_000),
      task: { id: parent.id, title: '', status: TaskStatus.IN_PROGRESS },
      createdAt: start,
      updatedAt: start,
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    click(document.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Schedule time…'));
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    // the column lists the time as a row, its total in the label
    const times = () => dialog()?.querySelectorAll('[data-testid="schedule-time-block"]').length;
    const count = () => dialog()?.querySelector('[data-testid="schedule-time-count"]')?.textContent;
    await eventually(() => expect(times()).toBe(1));
    expect(count()).toBe('1 min');
    const remove = () => dialog()!.querySelector<HTMLElement>('[data-event-remove]');
    await eventually(() => expect(remove()?.getAttribute('aria-label')).toBe('Unschedule'));

    click(remove());
    await eventually(() =>
      expect(main.callsTo('timeBlocks.delete').map((call) => call.input)).toEqual([
        { id: 'tbk_today' },
      ]),
    );
    await eventually(() => expect(times()).toBe(0));
    expect(dialog()!.textContent).toContain('Nothing scheduled yet');
    // the dialog stays open, for more time to be added
    expect(dialog()).not.toBeNull();
  });

  it("lists every time in the dialog's column, and a time's row shows its week", async () => {
    midweek();
    const main = mainWith(store());
    // three weeks on: not on the week the dialog opens on
    const later = new Date(Date.now() + 21 * 86_400_000);
    later.setHours(10, 0, 0, 0);
    main.timeBlocks.push({
      id: 'tbk_later' as never,
      taskId: parent.id,
      startAt: later,
      endAt: new Date(later.getTime() + 90 * 60_000),
      task: { id: parent.id, title: '', status: TaskStatus.IN_PROGRESS },
      createdAt: later,
      updatedAt: later,
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    click(document.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Schedule time…'));
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    const chip = () => dialog()?.querySelector<HTMLElement>('[data-testid="schedule-time-block"]');
    await eventually(() => expect(chip()?.textContent).toContain('10:00 AM – 11:30 AM'));
    expect(dialog()!.querySelector('[data-testid="schedule-time-count"]')!.textContent).toBe(
      '1 hr 30 min',
    );
    // on the week shown, nothing of it: its block is drawn once its week is
    const block = () => dialog()!.querySelector('[data-view="week"] [data-event-remove]');
    expect(block()).toBeNull();
    click(chip()!.querySelector('button'));
    await eventually(() => expect(block()).not.toBeNull());
    expect(chip()!.getAttribute('aria-current')).toBe('true');
  });

  it('schedules a free hour from the dialog, a picked time, and unschedules with ⌫', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    click(document.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Schedule time…'));
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    // tomorrow always has one (today's may be over): an hour, from 9 AM on
    const free = () => [
      ...dialog()!.querySelectorAll<HTMLElement>('[data-testid="schedule-time-free"]'),
    ];
    await eventually(() => expect(free().length).toBeGreaterThan(0));
    const tomorrow = free().at(-1)!;
    expect(tomorrow.textContent).toContain('Tomorrow');
    click(tomorrow);
    await eventually(() => expect(main.callsTo('timeBlocks.create')).toHaveLength(1));
    const [{ input }] = main.callsTo('timeBlocks.create') as {
      input: { startAt: Date; endAt: Date };
    }[];
    expect(input.endAt.getTime() - input.startAt.getTime()).toBe(3_600_000);
    expect(input.startAt.getHours()).toBeGreaterThanOrEqual(9);
    expect(input.startAt.getDate()).toBe(new Date(Date.now() + 86_400_000).getDate());

    // Pick a time…: the day, the start and the end, then Add
    click(byText(dialog()!, 'button', 'Pick a time…'));
    const pick = () => dialog()!.querySelector<HTMLElement>('[data-testid="schedule-time-pick"]');
    await eventually(() => expect(pick()).not.toBeNull());
    expect(pick()!.querySelector('[aria-label^="Start time"]')).not.toBeNull();
    click(byText(pick()!, 'button', 'Add'));
    await eventually(() => expect(main.callsTo('timeBlocks.create')).toHaveLength(2));
    await eventually(() => expect(pick()).toBeNull());

    // ⌫ on a time's row unschedules it, as its × does
    const chip = () =>
      dialog()!.querySelector<HTMLElement>('[data-testid="schedule-time-block"] button');
    await eventually(() => expect(chip()).not.toBeNull());
    chip()!.focus();
    chip()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    await eventually(() => expect(main.callsTo('timeBlocks.delete')).toHaveLength(1));
  });

  it("draws the free hours on the dialog's week, each a click to take", async () => {
    midweek();
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    click(document.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Schedule time…'));
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    const offered = () =>
      [
        ...(dialog()?.querySelectorAll<HTMLElement>('[data-view="week"] [role="listitem"]') ?? []),
      ].filter((item) => item.textContent?.includes('Add time'));
    await eventually(() => expect(dialog()?.querySelector('[data-view="week"]')).toBeTruthy());
    await eventually(() => expect(offered()).toHaveLength(2));
    // FullCalendar hears a click on what the item draws
    const label = [...offered().at(-1)!.querySelectorAll<HTMLElement>('span')].find(
      (span) => span.textContent === 'Add time',
    );
    click(label ?? null);
    await eventually(() => expect(main.callsTo('timeBlocks.create')).toHaveLength(1));
    const [{ input }] = main.callsTo('timeBlocks.create') as {
      input: { startAt: Date; endAt: Date };
    }[];
    expect(input.endAt.getTime() - input.startAt.getTime()).toBe(3_600_000);
  });

  it("steps the dialog's week with → and comes back with T, as the calendar's keys do", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    click(document.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Schedule time…'));
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    const firstDay = () =>
      dialog()?.querySelector('[data-view="week"] [data-date]')?.getAttribute('data-date');
    await eventually(() => expect(firstDay()).toBeTruthy());
    const thisWeek = firstDay()!;
    // focus is in the dialog (its heading, opened with a pointer)
    const press = (key: string) =>
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    await eventually(() => expect(dialog()!.contains(document.activeElement)).toBe(true));
    press('ArrowRight');
    await eventually(() => expect(firstDay()).not.toBe(thisWeek));
    press('t');
    await eventually(() => expect(firstDay()).toBe(thisWeek));
  });

  it("offers the free hours in the pill's list, and Pick on the week… opens the dialog", async () => {
    const main = mainWith(store());
    const soon = new Date(Date.now() + 3 * 86_400_000);
    soon.setHours(10, 0, 0, 0);
    main.timeBlocks.push({
      id: 'tbk_soon' as never,
      taskId: parent.id,
      startAt: soon,
      endAt: new Date(soon.getTime() + 3_600_000),
      task: { id: parent.id, title: '', status: TaskStatus.IN_PROGRESS },
      createdAt: soon,
      updatedAt: soon,
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const pill = () => app.container.querySelector<HTMLElement>('[data-testid="task-scheduled"]');
    await eventually(() => expect(pill()?.textContent).toContain('10:00 AM'));
    click(pill());
    const times = () => document.querySelector<HTMLElement>('[data-testid="scheduled-times"]');
    const free = () => [
      ...(times()?.querySelectorAll<HTMLElement>('[data-testid="scheduled-free"]') ?? []),
    ];
    await eventually(() => expect(free().length).toBeGreaterThan(0));
    click(free().at(-1)!);
    await eventually(() => expect(main.callsTo('timeBlocks.create')).toHaveLength(1));
    // the list stays open, for more
    expect(times()).not.toBeNull();
    click(byText(times()!, 'button', 'Pick on the week…'));
    await eventually(() =>
      expect(document.querySelector('[data-testid="schedule-time"]')).not.toBeNull(),
    );
  });

  it("opens Schedule time from the task's sheet, beside the tasks, with nothing navigating", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks?view=board&sheet=${parent.id}` });
    const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Implement OAuth2 PKCE flow',
      ),
    );
    const path = app.path();
    const pill = sheet()!.querySelector<HTMLElement>('[data-testid="task-scheduled"]');
    if (pill) click(pill);
    else {
      click(sheet()!.querySelector('[aria-label="Add property"]'));
      click(await menuItem('Schedule time'));
    }
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    await eventually(() =>
      expect(dialog()?.querySelector('[data-testid="schedule-time-task"]')?.textContent).toBe(
        'Implement OAuth2 PKCE flow',
      ),
    );
    expect(app.path()).toBe(path);
    click(byText(dialog()!, 'button', 'Done'));
    await eventually(() => expect(dialog()).toBeNull());
    // the sheet is still open
    expect(sheet()).not.toBeNull();
  });

  it('names the next time scheduled on the pill, which lists them all', async () => {
    const main = mainWith(store());
    const soon = new Date(Date.now() + 3 * 86_400_000);
    soon.setHours(10, 0, 0, 0);
    const block = (id: string, startAt: Date) => ({
      id: id as never,
      taskId: parent.id,
      startAt,
      endAt: new Date(startAt.getTime() + 3_600_000),
      task: { id: parent.id, title: '', status: TaskStatus.IN_PROGRESS },
      createdAt: startAt,
      updatedAt: startAt,
    });
    main.timeBlocks.push(
      block('tbk_soon', soon),
      block('tbk_later', new Date(soon.getTime() + 86_400_000)),
      block('tbk_past', new Date(soon.getTime() - 30 * 86_400_000)),
    );
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const pill = () => app.container.querySelector<HTMLElement>('[data-testid="task-scheduled"]');
    // the soonest one coming, not the one that has passed
    await eventually(() => expect(pill()?.textContent).toContain('10:00 AM+2'));

    // the pill lists every time, and shows the one it names on the calendar
    click(pill());
    const times = () => document.querySelector<HTMLElement>('[data-testid="scheduled-times"]');
    await eventually(() => expect(times()).not.toBeNull());
    expect(times()!.querySelectorAll('[data-testid="scheduled-time"]')).toHaveLength(3);
    click(byText(times()!, 'button', 'Show on calendar'));
    const day = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`;
    await eventually(() =>
      expect(new URL(app.path(), 'http://x').searchParams.get('date')).toBe(day),
    );
  });

  it('changes the status through its pill', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${subtask.id}` });
    await eventually(() => expect(app.text()).toContain('Not started'));
    const pill = [...app.container.querySelectorAll('[aria-label="Properties"] button')].find(
      (button) => button.textContent === 'Not started',
    ) as HTMLElement;
    pill.click();
    await eventually(() => expect(document.body.textContent).toContain('Completed'));
    const item = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')].find(
      (element) => element.textContent?.includes('Completed'),
    ) as HTMLElement;
    item.click();
    await eventually(() =>
      expect(main.callsTo('tasks.updateStatus').map((call) => call.input)).toEqual([
        { id: subtask.id, status: TaskStatus.COMPLETED },
      ]),
    );
  });

  it("sets a subtask's status from its row without opening the subtask", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    const row = [...app.container.querySelectorAll('[role="row"]')].find((element) =>
      element.textContent?.includes('Mobile fallback'),
    )!;
    (row.querySelector('[aria-label^="Status"]') as HTMLElement).click();
    let item: HTMLElement | undefined;
    await eventually(() => {
      item = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')].find(
        (element) => element.textContent?.includes('In progress'),
      ) as HTMLElement | undefined;
      expect(item).toBeDefined();
    });
    // the menu is portalled out of the row, but React bubbles its click up to the row
    item!.click();
    await eventually(() =>
      expect(main.callsTo('tasks.updateStatus').map((call) => call.input)).toEqual([
        { id: subtask.id, status: TaskStatus.IN_PROGRESS },
      ]),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(app.path()).toBe(`/app/${WORK}/tasks/${parent.id}`);
  });

  it("shows a subtask's project only where it isn't its parent's", async () => {
    const shared = { id: 'prj_auth' as never, title: 'Auth rework', color: '#123456' };
    const other = { id: 'prj_docs' as never, title: 'Docs site', color: '#654321' };
    const main = mainWith(
      new FakeTasks([
        { ...parent, project: shared },
        { ...subtask, project: shared },
        fakeTask('tsk_s256', 'S256 challenge', { parentTaskId: parent.id, project: other }),
      ]),
    );
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('S256 challenge'));
    const row = (title: string) =>
      [...app.container.querySelectorAll<HTMLElement>('[role="row"]')].find((element) =>
        element.textContent?.includes(title),
      )!;
    // the parent's project is in the rail: a subtask in it doesn't say so again
    expect(row('Mobile fallback').textContent).not.toContain('Auth rework');
    expect(row('S256 challenge').textContent).toContain('Docs site');
  });

  it("draws its subtasks as a tree, in the setting's order, and saves a new order from the menu", async () => {
    const second = fakeTask('tsk_s256', 'S256 challenge', { parentTaskId: parent.id });
    const nested = fakeTask('tsk_retry', 'Retry on a network error', {
      parentTaskId: subtask.id,
    });
    const main = mainWith(
      new FakeTasks([{ ...parent }, { ...subtask }, { ...nested }, { ...second }]),
    );
    main.routes.set('settings.set', (args) => {
      (main.taskSettings as Record<string, unknown>).subtaskSort = args.value;
      return [
        {
          theme: 'system',
          general: main.settings,
          tasks: main.taskSettings,
          calendar: main.calendarSettings,
          devBrainPath: '/brain',
        },
        ['settings'],
      ];
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Retry on a network error'));
    // read in the setting's order (Created, the oldest first), every depth in one read
    expect(main.callsTo('tasks.subtree').at(-1)?.input).toEqual({
      id: parent.id,
      sort: { sortBy: 'createdAt', direction: 'asc' },
    });
    const row = (title: string) =>
      [...app.container.querySelectorAll<HTMLElement>('[role="row"]')].find((element) =>
        element.textContent?.includes(title),
      )!;
    // the task's own subtasks at the left, a subtask's own under it
    expect(row('Mobile fallback').style.getPropertyValue('--depth')).toBe('0');
    expect(row('Retry on a network error').style.getPropertyValue('--depth')).toBe('1');
    // the count is of its own subtasks: two, not three
    expect(app.text()).toContain('0/2');

    click(app.container.querySelector('[aria-label^="Order subtasks"]'));
    let priority: HTMLElement | null = null;
    await eventually(() => {
      priority = byText(document, '[role="menuitemradio"]', 'Priority');
      expect(priority).not.toBeNull();
    });
    click(priority);
    await eventually(() =>
      expect(main.callsTo('settings.set').at(-1)?.input).toEqual({
        path: 'settings.tasks.subtaskSort',
        value: 'priority',
      }),
    );
    // and read again in it, the most urgent first
    await eventually(() =>
      expect(main.callsTo('tasks.subtree').at(-1)?.input).toEqual({
        id: parent.id,
        sort: { sortBy: 'priority', direction: 'desc' },
      }),
    );
    expect(app.container.querySelector('[aria-label^="Order subtasks"]')?.textContent).toContain(
      'Priority',
    );
  });

  it('sets the start and due dates in one picker, saved on Apply', async () => {
    const dated = fakeTask('tsk_dated', 'Dated task', { dueDate: '2026-06-24' as never });
    const main = mainWith(new FakeTasks([dated]));
    const app = startApp(main, { url: `/app/${WORK}/tasks/${dated.id}` });
    const properties = () => app.container.querySelector<HTMLElement>('[aria-label="Properties"]');
    await eventually(() => expect(properties()?.textContent).toContain('Jun 24'));
    click(properties()!.querySelector('[aria-label^="Due date"]'));
    const picker = () => document.querySelector<HTMLElement>('[aria-label="Start and due dates"]');
    await eventually(() => expect(picker()).not.toBeNull());
    // two months side by side, as the page has the room
    expect(picker()!.querySelectorAll('table')).toHaveLength(2);
    // it opens on the end clicked, with the task's dates
    expect(byText(picker()!, 'button[aria-pressed="true"]', 'Due')?.textContent).toContain(
      'Jun 24',
    );
    // nothing is saved until Apply
    click(byText(picker()!, 'button', 'Clear'));
    await eventually(() =>
      expect(main.callsTo('tasks.update').at(-1)?.input).toEqual({ id: dated.id, dueDate: null }),
    );
    await eventually(() => expect(picker()).toBeNull());
  });

  it("opens a subtask's menu on a right-click of its row", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const selector = `[data-key-scope="list"] [data-task-id="${subtask.id}"]`;
    await eventually(() => expect(app.container.querySelector(selector)).not.toBeNull());
    const row = app.container.querySelector(selector)!;
    rightClick(row);
    const favorite = await menuItem('Favorite');
    // the trigger is the row itself
    expect(document.querySelector('[data-popup-open]')).toBe(row);
    click(favorite);
    await eventually(() =>
      expect(main.callsTo('tasks.setFavorite').map((call) => call.input)).toEqual([
        { id: subtask.id, favorite: true },
      ]),
    );
  });

  it("shows a synced task's fields read-only, with its provider's labels", async () => {
    const synced = fakeTask('tsk_eng124', 'Synced from Linear', {
      status: TaskStatus.IN_PROGRESS,
      external: {
        provider: Provider.LINEAR,
        state: LinkState.SYNCED,
        key: 'ENG-124',
        url: 'https://linear.app/x/issue/ENG-124',
        statusLabel: 'In Review',
        priorityLabel: 'Urgent',
        lastSyncedAt: new Date(),
      },
    });
    const main = mainWith(new FakeTasks([synced]));
    const app = startApp(main, { url: `/app/${WORK}/tasks/${synced.id}` });
    await eventually(() => expect(app.text()).toContain('In Review'));
    expect(app.text()).toContain('ENG-124');
    const properties = app.container.querySelector('[aria-label="Properties"]')!;
    // the provider's values aren't pickers: the only button in the rail's Properties list is
    // "+ Add", offering what is DevBrain's own: the time scheduled for it, its link, a task note
    expect([...properties.querySelectorAll('dd button')].map((b) => b.textContent)).toEqual([
      'Add',
    ]);
    click(properties.querySelector('[aria-label="Add property"]'));
    await menuItem('Schedule time');
    expect(
      [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ).toEqual(['Schedule time', 'Event or note', 'Task note']);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const rail = app.container.querySelector('[aria-label="Task details"]')!;
    // its source's card: the issue, opening it in Linear, its status there and when it last
    // synced, then Open in Linear and Detach
    const linear = rail.querySelector<HTMLElement>('[aria-label="Synced from Linear"]')!;
    expect(linear.querySelector('h2')?.textContent).toBe('Synced from Linear');
    expect(linear.textContent).toContain('In Review · ');
    expect(byText(linear, 'button', 'Open in Linear')).not.toBeNull();
    expect(byText(linear, 'button', 'Detach')).not.toBeNull();
    click(byText(linear, 'button', 'ENG-124'));
    await eventually(() =>
      expect(main.callsTo('workspace.openUrl').at(-1)?.input).toEqual({
        url: 'https://linear.app/x/issue/ENG-124',
      }),
    );
    // a synced task's title is shown only: the heading, named by its text, with no field in it
    const title = app.container.querySelector('[data-testid="task-page"] h1')!;
    expect(title.getAttribute('contenteditable')).toBe('false');
    expect(title.querySelector('[role="textbox"]')).toBeNull();
    expect(title.hasAttribute('aria-label')).toBe(false);
  });

  it("shows what a synced task's provider leaves unset as none, read-only, not as Low", async () => {
    const synced = fakeTask('tsk_mit69', 'Re-run codegen', {
      priority: TaskPriority.NONE,
      external: {
        provider: Provider.LINEAR,
        state: LinkState.SYNCED,
        key: 'MIT-69',
        url: 'https://linear.app/x/issue/MIT-69',
        statusLabel: 'Backlog',
        priorityLabel: 'No priority',
        lastSyncedAt: new Date(),
      },
    });
    const app = startApp(mainWith(new FakeTasks([synced])), {
      url: `/app/${WORK}/tasks/${synced.id}`,
    });
    // an unset priority, dates and project keep their rows as words, as a local task's offers do,
    // never as Low, and nothing in them is a button: DevBrain can't set them
    await eventually(() => expect(app.text()).toContain('Backlog'));
    const properties = app.container.querySelector('[aria-label="Properties"]')!;
    expect(properties.querySelector('[aria-label="Low priority"]')).toBeNull();
    expect(properties.textContent).not.toContain('Low');
    expect(properties.textContent).toContain('No priority');
    expect(properties.textContent).toContain('No dates');
    const project = app.container.querySelector('[aria-label="Project"]')!;
    expect(project.textContent).toContain('No project');
    for (const value of ['No priority', 'No dates', 'No project']) {
      const field = [...app.container.querySelectorAll('dd')].find((dd) =>
        dd.textContent?.includes(value),
      )!;
      expect(field.querySelector('button')).toBeNull();
    }
    // its description too, which Linear leaves empty
    expect(app.text()).toContain('No description');
    expect(app.container.querySelector('[role="textbox"][aria-label="Description"]')).toBeNull();
  });

  it("shows what a synced task's provider leaves unset as none in its sheet's pills too", async () => {
    const synced = fakeTask('tsk_mit13', 'Synced, empty', {
      priority: TaskPriority.NONE,
      description: null,
      external: {
        provider: Provider.LINEAR,
        state: LinkState.SYNCED,
        key: 'MIT-13',
        url: 'https://linear.app/x/issue/MIT-13',
        statusLabel: 'Canceled',
        priorityLabel: 'No priority',
        lastSyncedAt: new Date(),
      },
    });
    const app = startApp(mainWith(new FakeTasks([synced])), {
      url: `/app/${WORK}/tasks?view=board&sheet=${synced.id}`,
    });
    const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
    await eventually(() => expect(sheet()?.textContent).toContain('MIT-13'));
    // among its pills, as the narrow page draws them: pills that do nothing (spans), the dates as one
    for (const value of ['No priority', 'No dates', 'No project']) {
      const word = byText(sheet()!, 'span[data-slot="badge"]', value);
      expect(word).not.toBeNull();
      expect(word!.closest('button')).toBeNull();
    }
    expect(sheet()!.textContent).toContain('No description');
    expect(app.path()).toContain(`sheet=${synced.id}`);
  });

  it("shows the provider's description again at once when a task is reattached after an edit", async () => {
    const external = (state: LinkState) => ({
      provider: Provider.LINEAR,
      state,
      key: 'MIT-1',
      url: 'https://linear.app/x/issue/MIT-1',
      statusLabel: null,
      priorityLabel: null,
      lastSyncedAt: new Date(),
    });
    const detached = fakeTask('tsk_mine', 'Detached task', {
      description: 'From Linear',
      external: external(LinkState.DETACHED),
    });
    const tasks = new FakeTasks([detached]);
    const main = mainWith(tasks);
    // a copy each time, as IPC sends one: never the stored row, which the edits change in place
    main.routes.set('tasks.get', (args) => [
      structuredClone(tasks.tasks.find((t) => t.id === args.id)),
      [],
    ]);
    // reattaching puts Linear's description back: the very text the page opened with
    main.routes.set('tasks.reattach', () => [
      tasks.patch(detached.id, {
        description: 'From Linear',
        external: external(LinkState.SYNCED),
      }),
      ['task'],
    ]);
    const app = startApp(main, { url: `/app/${WORK}/tasks/${detached.id}` });
    const description = () =>
      app.container.querySelector<HTMLElement>('[role="textbox"][aria-label="Description"]');
    await eventually(() => expect(description()?.textContent).toBe('From Linear'));

    (description() as unknown as { editor: Editor }).editor
      .chain()
      .focus('end')
      .insertContent(' edited')
      .run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(main.callsTo('tasks.update')).toHaveLength(1));

    click(document.querySelector('[aria-label="More actions"]'));
    click(await menuItem('Reattach to Linear'));
    // asked first: reattaching replaces the edits made here, and says which
    const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
    await eventually(() => expect(dialog()?.textContent).toContain('Reattach to Linear?'));
    expect(dialog()!.textContent).toContain(
      "Its title, description, status, priority, dates and project are replaced with Linear's",
    );
    expect(main.callsTo('tasks.reattach')).toHaveLength(0);
    click(byText(dialog()!, 'button', 'Reattach'));
    await eventually(() => expect(main.callsTo('tasks.reattach')).toHaveLength(1));
    await eventually(() => expect(description()?.textContent).toBe('From Linear'));
  });

  it("shows a synced task's description once a sync gives it one", async () => {
    const synced = fakeTask('tsk_synced', 'From Linear', {
      description: null,
      external: {
        provider: Provider.LINEAR,
        state: LinkState.SYNCED,
        key: 'MIT-2',
        url: 'https://linear.app/x/issue/MIT-2',
        statusLabel: null,
        priorityLabel: null,
        lastSyncedAt: new Date(),
      },
    });
    const tasks = new FakeTasks([synced]);
    const main = mainWith(tasks);
    main.routes.set('tasks.get', (args) => [
      structuredClone(tasks.tasks.find((t) => t.id === args.id)),
      [],
    ]);
    const app = startApp(main, { url: `/app/${WORK}/tasks/${synced.id}` });
    const description = () =>
      app.container.querySelector<HTMLElement>('[role="textbox"][aria-label="Description"]');
    await eventually(() => expect(app.text()).toContain('From Linear'));
    // none yet: said, with no editor
    expect(description()).toBeNull();
    expect(app.text()).toContain('No description');

    tasks.patch(synced.id, { description: 'Written in Linear' });
    main.push('db.changes', { entities: ['task'] });
    await eventually(() => expect(description()?.textContent).toBe('Written in Linear'));
  });

  it('shows a description rewritten from outside while the page was closed', async () => {
    const tasks = store();
    const main = mainWith(tasks);
    // a copy each time, as IPC sends one: never the stored row, which the edits change in place
    main.routes.set('tasks.get', (args) => [
      structuredClone(tasks.tasks.find((t) => t.id === args.id)),
      [],
    ]);
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const description = () =>
      app.container.querySelector<HTMLElement>('[role="textbox"][aria-label="Description"]');
    await eventually(() => expect(description()?.textContent).toBe('Replace the implicit flow.'));

    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: WORK } });
    await eventually(() => expect(description()).toBeNull());
    // a sync rewrites it meanwhile
    tasks.patch(parent.id, { description: 'Use PKCE everywhere.' });
    main.push('db.changes', { entities: ['task'] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await app.router.navigate({
      to: '/app/$workspaceId/tasks/$taskId',
      params: { workspaceId: WORK, taskId: parent.id },
    });
    await eventually(() => expect(description()?.textContent).toBe('Use PKCE everywhere.'));
  });

  it("keeps what was typed when a save's refetch answers while a later save is on its way", async () => {
    const tasks = store();
    const main = mainWith(tasks);
    // a copy each time, as IPC sends one, of the task as it was when the read came in; held back
    // while `held` is set
    let held: Promise<void> | null = null;
    main.routes.set('tasks.get', async (args) => {
      const read = structuredClone(tasks.tasks.find((t) => t.id === args.id));
      if (held) await held;
      return [read, []];
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const description = () =>
      app.container.querySelector<HTMLElement>('[role="textbox"][aria-label="Description"]');
    await eventually(() => expect(description()?.textContent).toBe('Replace the implicit flow.'));
    const editor = (description() as unknown as { editor: Editor }).editor;

    // the first save's refetch reads "… one", and is held
    let answer!: () => void;
    held = new Promise<void>((resolve) => (answer = resolve));
    const reads = main.callsTo('tasks.get').length;
    editor.chain().focus('end').insertContent(' one').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(main.callsTo('tasks.get').length).toBeGreaterThan(reads));

    // a second save is on its way when the first one's refetch answers
    const release = main.hold('tasks.update');
    editor.chain().focus('end').insertContent(' two').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(main.callsTo('tasks.update')).toHaveLength(2));
    held = null;
    answer();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Replace the implicit flow. one two');

    release();
    await eventually(() =>
      expect(tasks.tasks.find((t) => t.id === parent.id)?.description).toBe(
        'Replace the implicit flow. one two',
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Replace the implicit flow. one two');
  });

  // the task page on `parent`, its reads answered with a copy, as IPC sends one
  async function descriptionPage() {
    const tasks = store();
    const main = mainWith(tasks);
    main.routes.set('tasks.get', (args) => [
      structuredClone(tasks.tasks.find((t) => t.id === args.id)),
      [],
    ]);
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const description = () =>
      app.container.querySelector<HTMLElement>('[role="textbox"][aria-label="Description"]');
    await eventually(() => expect(description()?.textContent).toBe('Replace the implicit flow.'));
    const editor = (description() as unknown as { editor: Editor }).editor;
    const stored = () => tasks.tasks.find((t) => t.id === parent.id)?.description;
    return { tasks, main, app, editor, stored };
  }

  it('keeps the caret where it is when its own save comes back, and reads the task again', async () => {
    const { main, editor, stored } = await descriptionPage();
    const reads = main.callsTo('tasks.get').length;
    editor.chain().focus(8).insertContent('X').run();
    const caret = editor.state.selection.from;
    const document = editor.state.doc;
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(stored()).toBe('ReplaceX the implicit flow.'));
    // the save reports the task, which is read again for everything else it shows
    await eventually(() => expect(main.callsTo('tasks.get').length).toBeGreaterThan(reads));
    await new Promise((resolve) => setTimeout(resolve, 50));
    // nothing was loaded into the editor: the same document, the caret where it was
    expect(editor.state.doc).toBe(document);
    expect(editor.state.selection.from).toBe(caret);
  });

  it('keeps what was typed when a read sent before a save answers after it', async () => {
    const { tasks, main, editor, stored } = await descriptionPage();
    // a change elsewhere has the task read again, and the answer is held back
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    let hold = true;
    main.routes.set('tasks.get', async (args) => {
      const read = structuredClone(tasks.tasks.find((t) => t.id === args.id));
      if (hold) await answered;
      return [read, []];
    });
    const reads = main.callsTo('tasks.get').length;
    main.push('db.changes', { entities: ['task'] });
    await eventually(() => expect(main.callsTo('tasks.get').length).toBeGreaterThan(reads));
    hold = false;

    // the save is still on its way when the read answers
    const release = main.hold('tasks.update');
    editor.chain().focus('end').insertContent(' one').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(main.callsTo('tasks.update')).toHaveLength(1));
    // once the page has drawn the save's text, with the text from before it: the save cancelled it
    await new Promise((resolve) => setTimeout(resolve, 20));
    answer();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Replace the implicit flow. one');
    release();
    await eventually(() => expect(stored()).toBe('Replace the implicit flow. one'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Replace the implicit flow. one');
  });

  it('takes a change from outside while the page is open', async () => {
    const { tasks, main, editor } = await descriptionPage();
    editor.chain().focus('end').insertContent(' one').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(main.callsTo('tasks.update')).toHaveLength(1));

    tasks.patch(parent.id, { description: 'Rewritten elsewhere.' });
    main.push('db.changes', { entities: ['task'] });
    await eventually(() => expect(editor.getMarkdown()).toBe('Rewritten elsewhere.'));
    // and back to the very text the editor saved before
    tasks.patch(parent.id, { description: 'Replace the implicit flow. one' });
    main.push('db.changes', { entities: ['task'] });
    await eventually(() => expect(editor.getMarkdown()).toBe('Replace the implicit flow. one'));
    expect(main.callsTo('tasks.update')).toHaveLength(1);
  });

  it('writes a change still waiting for its save over one from outside', async () => {
    const { tasks, main, editor, stored } = await descriptionPage();
    editor.chain().focus('end').insertContent(' one').run();
    const reads = main.callsTo('tasks.get').length;
    tasks.patch(parent.id, { description: 'Rewritten elsewhere.' });
    main.push('db.changes', { entities: ['task'] });
    await eventually(() => expect(main.callsTo('tasks.get').length).toBeGreaterThan(reads));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Replace the implicit flow. one');
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(stored()).toBe('Replace the implicit flow. one'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Replace the implicit flow. one');
  });

  it('keeps what was typed when its save fails, and saves again on the next edit', async () => {
    const { tasks, main, editor, stored } = await descriptionPage();
    let fail = true;
    main.routes.set('tasks.update', (args) => {
      if (fail) throw FakeMain.error('internal', 'Something went wrong');
      const { id, ...fields } = args;
      return [tasks.patch(id, fields as never), ['task']];
    });
    editor.chain().focus('end').insertContent(' one').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() =>
      expect(document.body.textContent).toContain("Couldn't save the description"),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Replace the implicit flow. one');
    expect(stored()).toBe('Replace the implicit flow.');

    fail = false;
    editor.chain().focus('end').insertContent(' two').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(stored()).toBe('Replace the implicit flow. one two'));
  });

  it('saves nothing for a text typed and undone', async () => {
    const { main, editor } = await descriptionPage();
    editor.chain().focus('end').insertContent(' one').run();
    editor.commands.undo();
    window.dispatchEvent(new Event('blur'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(main.callsTo('tasks.update')).toHaveLength(0);
  });

  it('saves an emptied description as none, and leaves the editor alone', async () => {
    const { main, editor, stored } = await descriptionPage();
    editor.commands.clearContent(true);
    const document = editor.state.doc;
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(stored()).toBeNull());
    expect(main.callsTo('tasks.update')[0].input).toEqual({ id: parent.id, description: null });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.state.doc).toBe(document);
  });

  it('loads the note it links to before it draws, so its pill is there on the first frame', async () => {
    const linked = fakeTask('tsk_linked', 'Write the guide', {
      linkedNoteId: 'nte_guide' as never,
    });
    const main = mainWith(new FakeTasks([linked], [], [fakeNote('nte_guide', 'Guide outline')]));
    const app = startApp(main, { url: `/app/${WORK}/tasks/${linked.id}` });
    // read within the loader's wait (a local read is: nothing is held), so the page draws with it
    const seen = firstFrameHas(app.container, 'task-page', 'Guide outline');
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="task-page"]')).not.toBeNull(),
    );
    expect(seen()).toBe(true);
    expect(main.callsTo('notes.get').length).toBeGreaterThan(0);
  });

  it("still opens when the event it links to can't be read", async () => {
    const linked = fakeTask('tsk_linked', 'Prepare the demo', {
      linkedEventId: 'evt_gone' as never,
    });
    const main = mainWith(new FakeTasks([linked]));
    const app = startApp(main, { url: `/app/${WORK}/tasks/${linked.id}` });
    await eventually(() => expect(app.text()).toContain('Prepare the demo'));
    expect(main.callsTo('events.getInstance').length).toBeGreaterThan(0);
  });

  it('shows its task note as a pill under the title that opens the note in the sheet beside it', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    const pill = () => app.container.querySelector<HTMLElement>('[data-testid="task-note-pill"]');
    await eventually(() => expect(pill()?.textContent).toBe('Task note'));
    // under the title, beside the rail: not one of its properties
    expect(pill()!.closest('[aria-label="Links"]')).not.toBeNull();
    expect(pill()!.closest('[aria-label="Task details"]')).toBeNull();
    const noteSheet = () => document.querySelector<HTMLElement>('[data-testid="note-sheet"]');
    expect(noteSheet()).toBeNull();
    const task = `/app/${WORK}/tasks/${parent.id}`;
    click(pill());
    await eventually(() => expect(app.path()).toBe(`${task}?sheet=nte_pkce`));
    await eventually(() => expect(noteSheet()?.textContent).toContain('PKCE design notes'));
    // still on the task
    expect(app.container.querySelector('[data-testid="task-page"]')).not.toBeNull();
    // Back closes it; × closes it with an entry of its own, so Back shows the note again
    app.router.history.back();
    await eventually(() => expect(app.path()).toBe(task));
    app.router.history.forward();
    const close = () => noteSheet()?.querySelector<HTMLElement>('button[aria-label="Close"]');
    await eventually(() => expect(close()).not.toBeNull());
    const entries = app.router.history.length;
    click(close() ?? null);
    await eventually(() => expect(app.path()).toBe(task));
    expect(app.router.history.length).toBe(entries + 1);
    app.router.history.back();
    await eventually(() => expect(app.path()).toBe(`${task}?sheet=nte_pkce`));
    // Esc closes it too
    await eventually(() => expect(noteSheet()).not.toBeNull());
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await eventually(() => expect(app.path()).toBe(task));
  });

  it('opens on a link that names the note in its sheet', async () => {
    const main = mainWith(store());
    startApp(main, { url: `/app/${WORK}/tasks/${parent.id}?sheet=nte_pkce` });
    await eventually(() =>
      expect(document.querySelector('[data-testid="note-sheet"]')?.textContent).toContain(
        'PKCE design notes',
      ),
    );
    // the loader read the note with the task
    expect(main.callsTo('notes.get').map((call) => call.input)).toContainEqual({ id: 'nte_pkce' });
  });

  it('drops a sheet id of a kind it shows no sheet for', async () => {
    const app = startApp(mainWith(store()), {
      url: `/app/${WORK}/tasks/${parent.id}?sheet=${subtask.id}`,
    });
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="task-page"]')).not.toBeNull(),
    );
    expect(app.path()).toBe(`/app/${WORK}/tasks/${parent.id}`);
    expect(document.querySelector('[data-testid="task-sheet"]')).toBeNull();
  });

  it("draws a subtask's parent, its task note and what mentions it in one row under the title", async () => {
    const tasks = new FakeTasks(
      [{ ...parent }, { ...subtask }],
      [],
      [fakeNote('nte_mobile', 'Mobile notes', { linkedTaskId: subtask.id })],
    );
    const main = mainWith(tasks);
    main.mentions.set(subtask.id, [
      {
        source: { type: 'note', id: 'nte_adr' as never, title: 'Architecture ADR #4' },
        updatedAt: new Date(),
      } as never,
    ]);
    const app = startApp(main, { url: `/app/${WORK}/tasks/${subtask.id}` });
    const rows = () => app.container.querySelectorAll<HTMLElement>('[aria-label="Links"]');
    // each pill arrives with its own read (the parent, the note, the mentions), in any order
    await eventually(() =>
      expect([...rows()[0].querySelectorAll('button')].map((pill) => pill.textContent)).toEqual([
        'Subtask ofImplement OAuth2 PKCE flow',
        'Task note',
        '1 mention',
      ]),
    );
    expect(rows()).toHaveLength(1);
    // one row, a child of the title's block: the parent has no line of its own
    expect(rows()[0].parentElement!.querySelector('h1')).not.toBeNull();
    expect(rows()[0].parentElement!.children).toHaveLength(2);
  });

  it("ends a narrow page's links with its task note and what mentions it", async () => {
    const main = mainWith(store());
    main.mentions.set(parent.id, [
      {
        source: { type: 'note', id: 'nte_adr' as never, title: 'Architecture ADR #4' },
        updatedAt: new Date(),
      } as never,
    ]);
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}`, pageSize: 'narrow' });
    const links = () => app.container.querySelector<HTMLElement>('[aria-label="Links"]');
    await eventually(() => expect(links()?.textContent).toContain('1 mention'));
    expect(links()!.querySelector('[data-testid="task-note-pill"]')).not.toBeNull();
    // one links group: the pills under the title are the wide page's
    expect(app.container.querySelectorAll('[aria-label="Links"]')).toHaveLength(1);
    // the pill row is in the title's block, where the wide page's pills are, so the task note's
    // pill stays under the title when a sheet narrows the page
    const block = app.container.querySelector('h1')!.parentElement!;
    expect(block.contains(links())).toBe(true);
    expect(block.querySelector('[data-testid="task-note-pill"]')).not.toBeNull();
  });

  it("has no Task note pill without one, and adds one from the page's menu, opening it", async () => {
    const lone = fakeTask('tsk_lone', 'Lone task');
    const main = mainWith(new FakeTasks([lone]));
    const app = startApp(main, { url: `/app/${WORK}/tasks/${lone.id}` });
    await eventually(() =>
      expect(app.container.querySelector('[aria-label="Properties"]')).not.toBeNull(),
    );
    expect(app.text()).not.toContain('Task note');
    expect(byText(app.container, 'button', 'Add a task note')).toBeNull();
    click(document.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Add task note'));
    // the new note opens beside the task
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/${lone.id}?sheet=nte_new1`));
    expect(main.callsTo('notes.create').map((call) => call.input)).toEqual([
      { title: 'Lone task', linkedTaskId: lone.id, projectId: null },
    ]);
  });

  it("adds a task note from the page's menu, filed under the task's project", async () => {
    const filed = fakeTask('tsk_filed', 'Filed task', {
      projectId: 'prj_filed' as never,
      project: { id: 'prj_filed' as never, title: 'Filed project', color: '#123456' },
    });
    const main = mainWith(new FakeTasks([filed]));
    startApp(main, { url: `/app/${WORK}/tasks/${filed.id}` });
    await eventually(() =>
      expect(document.querySelector('[aria-label="More actions"]')).not.toBeNull(),
    );
    (document.querySelector('[aria-label="More actions"]') as HTMLElement).click();
    click(await menuItem('Add task note'));
    await eventually(() => expect(main.callsTo('notes.create')).toHaveLength(1));
    expect(main.callsTo('notes.create')[0].input).toEqual({
      title: 'Filed task',
      linkedTaskId: filed.id,
      projectId: 'prj_filed',
    });
  });

  it('adds subtasks from the composer ending the list, one after another, with their fields', async () => {
    const lone = fakeTask('tsk_lone', 'Lone task', { dueDate: '2026-06-24' as never });
    const main = mainWith(new FakeTasks([lone]));
    const app = startApp(main, { url: `/app/${WORK}/tasks/${lone.id}` });
    await eventually(() => expect(byText(app.container, 'button', 'Add subtask')).not.toBeNull());
    // the heading carries no "+ Add": the row at the list's foot opens the composer
    const section = [...app.container.querySelectorAll('section')].find(
      (element) => element.querySelector('h2')?.textContent === 'Subtasks',
    );
    expect(section).toBeDefined();
    expect(section?.querySelector('h2')?.parentElement?.querySelector('button')).toBeNull();
    click(byText(app.container, 'button', 'Add subtask'));
    let input: HTMLInputElement | null = null;
    await eventually(() => {
      input = app.container.querySelector<HTMLInputElement>('input[aria-label="Subtask title"]');
      expect(input).not.toBeNull();
    });
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const title of ['First step', 'Second step']) {
      setValue.call(input, title);
      input!.dispatchEvent(new Event('input', { bubbles: true }));
      input!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
    }
    // each takes the composer's priority and due date (its parent's), and it stays open
    await eventually(() =>
      expect(main.callsTo('tasks.createSubtask').map((call) => call.input)).toEqual([
        {
          parentTaskId: lone.id,
          title: 'First step',
          priority: TaskPriority.LOW,
          dueDate: '2026-06-24',
        },
        {
          parentTaskId: lone.id,
          title: 'Second step',
          priority: TaskPriority.LOW,
          dueDate: '2026-06-24',
        },
      ]),
    );
    expect(input!.value).toBe('');
    // a description written in its rich text editor goes with the next one, which then starts empty
    const composer = input!.closest('div')!.parentElement!;
    const editorOf = () =>
      composer.querySelector('[role="textbox"][aria-label="Description"]') as unknown as {
        editor: Editor;
      };
    await eventually(() => expect(editorOf()).not.toBeNull());
    editorOf()
      .editor.chain()
      .focus('end')
      .insertContent('Changes since <strong>1.2</strong>')
      .run();
    setValue.call(input, 'Third step');
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    // ⌘↵ in the description adds it, as ↵ in the title does
    (editorOf() as unknown as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await eventually(() =>
      expect(main.callsTo('tasks.createSubtask').at(-1)?.input).toMatchObject({
        title: 'Third step',
        description: 'Changes since **1.2**',
      }),
    );
    await eventually(() => expect((editorOf() as unknown as HTMLElement).textContent).toBe(''));
    // Esc in the description closes it
    (editorOf() as unknown as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await eventually(() =>
      expect(app.container.querySelector('input[aria-label="Subtask title"]')).toBeNull(),
    );
  });

  it("starts a new subtask without its parent's due date when the setting says so", async () => {
    const lone = fakeTask('tsk_lone', 'Lone task', { dueDate: '2026-06-24' as never });
    const main = mainWith(new FakeTasks([lone]));
    main.taskSettings.subtaskInheritanceRules = { project: true, link: true, dueDate: false };
    const app = startApp(main, { url: `/app/${WORK}/tasks/${lone.id}` });
    await eventually(() => expect(byText(app.container, 'button', 'Add subtask')).not.toBeNull());
    click(byText(app.container, 'button', 'Add subtask'));
    let input: HTMLInputElement | null = null;
    await eventually(() => {
      input = app.container.querySelector<HTMLInputElement>('input[aria-label="Subtask title"]');
      expect(input).not.toBeNull();
    });
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, 'First step');
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    input!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    // no project or link is sent: core gives it the parent's by the same settings
    await eventually(() =>
      expect(main.callsTo('tasks.createSubtask').map((call) => call.input)).toEqual([
        { parentTaskId: lone.id, title: 'First step', priority: TaskPriority.LOW, dueDate: null },
      ]),
    );
  });

  it('opens the subtask composer at once from New task\'s "…", and drops the list when it closes empty', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    main.push('app.command', { command: 'task.new', workspaceId: WORK });
    const dialog = () => document.querySelector('[role="dialog"][aria-label="New task"]')!;
    const list = () => dialog().querySelector('section[aria-label="Subtasks"]');
    const input = () =>
      dialog().querySelector<HTMLInputElement>('input[aria-label="Subtask title"]');
    const press = (key: string) =>
      input()!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    const addSubtasks = async () => {
      click(dialog().querySelector('[aria-label="More fields"]'));
      click(await menuItem('Add subtasks'));
      await eventually(() => expect(input()).not.toBeNull());
    };
    await eventually(() => expect(dialog()).not.toBeNull());

    // the composer itself, with no "+ Add subtask" row to click first
    await addSubtasks();
    press('Escape');
    await eventually(() => expect(list()).toBeNull());
    expect(dialog()).not.toBeNull();

    // with one drafted the list stays, ending in the row that opens the composer again
    await addSubtasks();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input(), 'First step');
    input()!.dispatchEvent(new Event('input', { bubbles: true }));
    press('Enter');
    await eventually(() => expect(list()?.textContent).toContain('First step'));
    press('Escape');
    await eventually(() => expect(input()).toBeNull());
    expect(byText(list()!, 'button', 'Add subtask')).not.toBeNull();
  });

  it("acts in the workspace in New task's description and the composer's, as in the page's", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
    await eventually(() => expect(app.text()).toContain('Mobile fallback'));
    const editorIn = (scope: ParentNode) =>
      (
        scope.querySelector('[role="textbox"][aria-label="Description"]') as unknown as {
          editor: Editor;
        } | null
      )?.editor;
    // a link to a task, under a label it no longer has
    const link = `See [Old title](devbrain://task/${subtask.id})`;

    // New task, a dialog at the window's root
    main.push('app.command', { command: 'task.new', workspaceId: WORK });
    const dialog = () => document.querySelector('[role="dialog"][aria-label="New task"]')!;
    await eventually(() => expect(editorIn(dialog())).toBeDefined());
    const editor = editorIn(dialog())!;
    editor.commands.setContent(link, { contentType: 'markdown' });
    // its pill shows the task as the workspace holds it
    await eventually(() =>
      expect(dialog().querySelector('[data-entity-type="task"]')?.textContent).toBe(
        'Mobile fallback',
      ),
    );
    // "@" searches the workspace; no Turn into task, as the task isn't made yet, and no "/task"
    const host = editor.storage.editorHost.host;
    await host.searchEntities!('mobile', ['task']);
    expect(main.callsTo('search.search').at(-1)?.input).toMatchObject({ query: 'mobile' });
    // a repeating event as two of the meetings search gives it: its next, and the one before
    const series = fakeEvent('evt_1on1', 'Weekly 1:1', new Date(2026, 5, 2, 10), {
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const today = new Date();
    const meetings = [-6, 1, 8].map((days) => {
      const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 10);
      return { originalStart: at, startAt: at };
    });
    main.searchResults = [
      { entityType: 'event', entity: series, title: '', body: '', key: null, rank: -1, meetings },
    ];
    const offered = await host.searchEntities!('weekly', ['event']);
    expect(offered).toMatchObject([
      { id: series.id, ...meetings[1] },
      { id: series.id, ...meetings[0] },
    ]);
    expect(main.callsTo('search.search').at(-1)?.input).toMatchObject({ withMeetings: true });
    expect(host.createTask).toBeUndefined();
    expect(host.openNewTask).toBeUndefined();
    // a click on the pill opens its task's page
    click(dialog().querySelector('[data-entity-type="task"] button')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/${subtask.id}`));
    dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await eventually(() =>
      expect(document.querySelector('[role="dialog"][aria-label="New task"]')).toBeNull(),
    );

    // the composer ending the subtasks
    await eventually(() => expect(byText(app.container, 'button', 'Add subtask')).not.toBeNull());
    click(byText(app.container, 'button', 'Add subtask'));
    const composer = () =>
      app.container.querySelector('input[aria-label="Subtask title"]')!.closest('div')!
        .parentElement!;
    await eventually(() => expect(editorIn(composer())).toBeDefined());
    editorIn(composer())!.commands.setContent(link, { contentType: 'markdown' });
    await eventually(() =>
      expect(composer().querySelector('[data-entity-type="task"]')?.textContent).toBe(
        'Mobile fallback',
      ),
    );
  });

  // the page wide enough for the rail (the harness lays every element out 1,024 wide)
  describe('its rail', () => {
    const rail = (app: { container: HTMLElement }) =>
      app.container.querySelector<HTMLElement>('aside[aria-label="Task details"]');
    const group = (app: { container: HTMLElement }, name: string) =>
      rail(app)?.querySelector<HTMLElement>(`section[aria-label="${name}"]`) ?? null;

    it('gives the status, priority and dates a row, set or not, and leaves the rest to "+ Add", with no pill rows under the title', async () => {
      const bare = fakeTask('tsk_bare', 'Rotate the signing keys', {
        priority: TaskPriority.NONE,
      });
      const app = startApp(mainWith(new FakeTasks([bare])), {
        url: `/app/${WORK}/tasks/${bare.id}`,
      });
      await eventually(() => expect(group(app, 'Properties')).not.toBeNull());
      const names = [...group(app, 'Properties')!.querySelectorAll('dt')].map(
        (dt) => dt.textContent,
      );
      // the names aren't drawn, but each value keeps one for a screen reader; the two dates are
      // one value
      expect(names).toEqual(['Status', 'Priority', 'Dates', 'Add']);
      // the project keeps its section, offering itself; Linked is there once something is
      expect(group(app, 'Project')?.querySelector('h2')?.textContent).toBe('Project');
      expect(group(app, 'Linked')).toBeNull();
      expect(app.container.querySelector('[aria-label="Links"]')).toBeNull();
      const offered = [...group(app, 'Properties')!.querySelectorAll('dd button')].map(
        (button) => button.textContent,
      );
      expect(offered).toEqual(['Not started', 'No priority', 'Add dates', 'Add']);
      // "+ Add" holds everything else that is unset
      click(group(app, 'Properties')!.querySelector('[aria-label="Add property"]'));
      await menuItem('Schedule time');
      expect(
        [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
      ).toEqual(['Schedule time', 'Parent task', 'Event or note', 'Pull request', 'Task note']);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      // the project's offer opens its picker in place
      click(byText(group(app, 'Project')!, 'button', 'Add project'));
      await eventually(() =>
        expect(document.querySelector('[role="dialog"][aria-label="Project"]')).not.toBeNull(),
      );
    });

    it('draws each section under its heading, as plain values with their names hidden, its link under Linked', async () => {
      const linked = fakeTask('tsk_card', 'Write the guide', {
        linkedNoteId: 'nte_guide' as never,
      });
      const main = mainWith(new FakeTasks([linked], [], [fakeNote('nte_guide', 'Guide outline')]));
      const app = startApp(main, { url: `/app/${WORK}/tasks/${linked.id}` });
      await eventually(() => expect(group(app, 'Linked')?.textContent).toContain('Guide outline'));
      const properties = group(app, 'Properties')!;
      const links = group(app, 'Linked')!;
      // each is headed: Properties, Project (offering itself) and Linked
      expect(properties.querySelector('h2')?.textContent).toBe('Properties');
      expect(links.querySelector('h2')?.textContent).toBe('Linked');
      expect(rail(app)!.querySelectorAll('section')).toHaveLength(3);
      expect(properties.textContent).not.toContain('Guide outline');
      // the values with no capsule and no name drawn beside them
      for (const list of rail(app)!.querySelectorAll('dl')) {
        expect(list.getAttribute('data-names')).toBe('hidden');
        expect(list.getAttribute('data-values')).toBe('plain');
      }
      expect([...links.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Note']);
      // unnamed, a value says what it is when pointed at
      expect(
        byText(links, 'button', 'Guide outline')
          ?.closest('dd')
          ?.querySelector(':scope > span[title]')
          ?.getAttribute('title'),
      ).toBe('Note');
    });

    it('draws an overdue due date in its tone', async () => {
      const late = fakeTask('tsk_late', 'Late task', {
        dueDate: addDaysToDateString(todayString(), -2),
      });
      const app = startApp(mainWith(new FakeTasks([late])), {
        url: `/app/${WORK}/tasks/${late.id}`,
      });
      await eventually(() =>
        expect(group(app, 'Properties')?.querySelector('[data-tone="overdue"]')).not.toBeNull(),
      );
    });

    it('opens the linked note from its row in one click, and changes it from the button beside it', async () => {
      const linked = fakeTask('tsk_linked', 'Write the guide', {
        linkedNoteId: 'nte_guide' as never,
      });
      const main = mainWith(new FakeTasks([linked], [], [fakeNote('nte_guide', 'Guide outline')]));
      const app = startApp(main, { url: `/app/${WORK}/tasks/${linked.id}` });
      await eventually(() =>
        expect(byText(group(app, 'Linked') ?? document, 'button', 'Guide outline')).not.toBeNull(),
      );
      // its row names it, so the pill needs no prefix
      expect(byText(group(app, 'Linked')!, 'button', 'Guide outline')?.textContent).not.toContain(
        'Linked to',
      );
      // its row says what it links to
      expect(
        [...group(app, 'Linked')!.querySelectorAll('dt')].map((dt) => dt.textContent),
      ).toContain('Note');
      // the button at the row's end changes it: the picker, with its remove
      click(group(app, 'Linked')!.querySelector('button[aria-label="Change link"]'));
      expect(await menuItem('Remove link')).not.toBeNull();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      // the value itself opens what it names
      await eventually(() =>
        expect(byText(group(app, 'Linked')!, 'button', 'Guide outline')).not.toBeNull(),
      );
      click(byText(group(app, 'Linked')!, 'button', 'Guide outline'));
      await eventually(() =>
        expect(app.path()).toBe(`/app/${WORK}/tasks/${linked.id}?sheet=nte_guide`),
      );
    });

    it("puts a subtask's parent under the title, not in the rail", async () => {
      const app = startApp(mainWith(store()), { url: `/app/${WORK}/tasks/${subtask.id}` });
      await eventually(() => expect(rail(app)).not.toBeNull());
      const page = app.container.querySelector<HTMLElement>('[data-testid="task-page"]')!;
      await eventually(() =>
        expect(byText(page, 'button', 'Implement OAuth2 PKCE flow')?.textContent).toContain(
          'Subtask of',
        ),
      );
      expect(rail(app)!.textContent).not.toContain('Implement OAuth2 PKCE flow');
      click(byText(page, 'button', 'Implement OAuth2 PKCE flow'));
      await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/${parent.id}`));
    });
  });

  // a page too narrow for the rail (a narrow page, under `page-wide`): the properties are pill rows
  // under the title
  describe('its pills', () => {
    const startNarrow = (...[main, options]: Parameters<typeof startApp>) =>
      startApp(main, { ...options, pageSize: 'narrow' });
    const properties = (app: { container: HTMLElement }) =>
      app.container.querySelector<HTMLElement>('[aria-label="Properties"]')!;
    const linksLine = (app: { container: HTMLElement }) =>
      app.container.querySelector<HTMLElement>('[aria-label="Links"]')!;
    const project = { id: 'prj_auth' as never, title: 'Auth Overhaul', color: 'blue' };

    it('shows only what is set, and "+ Add" offers the rest', async () => {
      const bare = fakeTask('tsk_bare', 'Rotate the signing keys', {
        priority: TaskPriority.NONE,
      });
      const app = startNarrow(mainWith(new FakeTasks([bare])), {
        url: `/app/${WORK}/tasks/${bare.id}`,
      });
      await eventually(() => expect(properties(app)?.textContent).toContain('Not started'));
      for (const unset of ['No priority', 'Due date', 'Start date', 'Project']) {
        expect(properties(app).textContent).not.toContain(unset);
      }
      click(app.container.querySelector('[aria-label="Add property"]'));
      for (const item of ['Priority', 'Due date', 'Start date', 'Project', 'Pull request']) {
        expect(await menuItem(item)).not.toBeNull();
      }
    });

    it('opens the picker of a property added from "+ Add"', async () => {
      const bare = fakeTask('tsk_bare', 'Rotate the signing keys');
      const main = mainWith(new FakeTasks([bare]));
      const app = startNarrow(main, { url: `/app/${WORK}/tasks/${bare.id}` });
      await eventually(() => expect(properties(app)).not.toBeNull());
      click(app.container.querySelector('[aria-label="Add property"]'));
      click(await menuItem('Due date'));
      // one picker for both dates, open on the one added
      await eventually(() =>
        expect(document.querySelector('[aria-label="Start and due dates"]')).not.toBeNull(),
      );
      expect(properties(app).textContent).toContain('Due date');
    });

    // the page's "…" menu, its item named `label`
    async function more(label: string) {
      (document.querySelector('[aria-label="More actions"]') as HTMLElement).click();
      return menuItem(label);
    }

    it("opens the project from its pill, and changes it from the page's menu", async () => {
      const task = fakeTask('tsk_auth', 'Ship the token refresh', {
        projectId: project.id,
        project,
      });
      const main = mainWith(new FakeTasks([task], [fakeProject('prj_auth', 'Auth Overhaul')]));
      const app = startNarrow(main, { url: `/app/${WORK}/tasks/${task.id}` });
      await eventually(() =>
        expect(byText(properties(app), 'button', 'Auth Overhaul')).not.toBeNull(),
      );
      // no chevron: the pill is one button that opens the project
      expect(app.container.querySelector('[aria-label="Change project"]')).toBeNull();
      click(await more('Change project…'));
      await eventually(() =>
        expect(document.querySelector('[role="menu"]')?.textContent).toContain('No project'),
      );
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await eventually(() =>
        expect(document.querySelector('[role="menu"]')?.textContent ?? '').not.toContain(
          'No project',
        ),
      );
      click(byText(properties(app), 'button', 'Auth Overhaul'));
      await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/prj_auth`));
    });

    it("changes or removes the link from the page's menu", async () => {
      const linked = fakeTask('tsk_linked', 'Write the guide', {
        linkedNoteId: 'nte_guide' as never,
      });
      const main = mainWith(new FakeTasks([linked], [], [fakeNote('nte_guide', 'Guide outline')]));
      const app = startNarrow(main, { url: `/app/${WORK}/tasks/${linked.id}` });
      await eventually(() =>
        expect(byText(linksLine(app), 'button', 'Guide outline')).not.toBeNull(),
      );
      // it says what it is, as its glyph alone doesn't
      expect(byText(linksLine(app), 'button', 'Guide outline')?.textContent).toContain('Linked to');
      expect(await more('Change link…')).not.toBeNull();
      click(await menuItem('Remove link'));
      await eventually(() =>
        expect(main.callsTo('tasks.updateLinks').at(-1)?.input).toMatchObject({
          id: linked.id,
          linkedNoteId: null,
        }),
      );
    });

    it('opens the linked note from its pill', async () => {
      const linked = fakeTask('tsk_linked', 'Write the guide', {
        linkedNoteId: 'nte_guide' as never,
      });
      const main = mainWith(new FakeTasks([linked], [], [fakeNote('nte_guide', 'Guide outline')]));
      const app = startNarrow(main, { url: `/app/${WORK}/tasks/${linked.id}` });
      await eventually(() =>
        expect(byText(linksLine(app), 'button', 'Guide outline')).not.toBeNull(),
      );
      click(byText(linksLine(app), 'button', 'Guide outline'));
      await eventually(() =>
        expect(app.path()).toBe(`/app/${WORK}/tasks/${linked.id}?sheet=nte_guide`),
      );
    });

    it("changes a subtask's parent, or makes it top-level, from the page's menu", async () => {
      const main = mainWith(store());
      const app = startNarrow(main, { url: `/app/${WORK}/tasks/${subtask.id}` });
      // under the title, as beside the rail: not among the links
      await eventually(() =>
        expect(byText(app.container, 'button', 'Implement OAuth2 PKCE flow')).not.toBeNull(),
      );
      expect(byText(app.container, 'button', 'Implement OAuth2 PKCE flow')?.textContent).toContain(
        'Subtask of',
      );
      expect(app.container.querySelector('[aria-label="Links"]')).toBeNull();
      expect(await more('Change parent task…')).not.toBeNull();
      click(await menuItem('Make top-level task'));
      await eventually(() =>
        expect(main.callsTo('tasks.promote').at(-1)?.input).toEqual({ id: subtask.id }),
      );
    });

    it('opens the parent from its pill', async () => {
      const app = startNarrow(mainWith(store()), { url: `/app/${WORK}/tasks/${subtask.id}` });
      await eventually(() =>
        expect(byText(app.container, 'button', 'Implement OAuth2 PKCE flow')).not.toBeNull(),
      );
      click(byText(app.container, 'button', 'Implement OAuth2 PKCE flow'));
      await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/${parent.id}`));
    });

    it("shows a synced task's own values as words, and its project as a pill that opens it", async () => {
      const synced = fakeTask('tsk_eng7', 'Synced from Linear', {
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.HIGH,
        dueDate: '2026-06-24' as never,
        projectId: project.id,
        project,
        external: {
          provider: Provider.LINEAR,
          state: LinkState.SYNCED,
          key: 'ENG-7',
          url: 'https://linear.app/x/issue/ENG-7',
          statusLabel: 'In Review',
          priorityLabel: 'High',
          lastSyncedAt: new Date(),
        },
      });
      const main = mainWith(new FakeTasks([synced], [fakeProject('prj_auth', 'Auth Overhaul')]));
      const app = startNarrow(main, { url: `/app/${WORK}/tasks/${synced.id}` });
      await eventually(() => expect(properties(app)?.textContent).toContain('In Review'));
      // its provider's: pills, as a local task's, but not buttons
      for (const value of ['In Review', 'High', 'Jun 24']) {
        expect(byText(properties(app), 'button', value)).toBeNull();
        expect(byText(properties(app), 'span[data-slot="badge"]', value)).not.toBeNull();
      }
      // its project opens, with nothing to change it
      expect(app.container.querySelector('[aria-label="Change project"]')).toBeNull();
      click(byText(properties(app), 'button', 'Auth Overhaul'));
      await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/prj_auth`));
    });
  });

  describe('its "…" menu', () => {
    // opens the page's "…" menu and clicks the item whose text starts with `label`
    async function choose(app: ReturnType<typeof startApp>, label: string) {
      await eventually(() => expect(app.text()).toContain('Implement OAuth2 PKCE flow'));
      const more = document.querySelector('[aria-label="More actions"]') as HTMLElement;
      more.click();
      let item: HTMLElement | undefined;
      await eventually(() => {
        item = [...document.querySelectorAll('[role="menuitem"]')].find((element) =>
          element.textContent?.startsWith(label),
        ) as HTMLElement | undefined;
        expect(item).toBeDefined();
      });
      item!.click();
    }

    it('converts the task to a project after a confirmation, then opens the project', async () => {
      const main = mainWith(store());
      const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
      await choose(app, 'Convert to project');
      await eventually(() => expect(document.body.textContent).toContain('Convert to project?'));
      expect(main.callsTo('tasks.convertToProject')).toEqual([]);
      // the primary action, whose key is Enter
      const confirm = [...document.querySelectorAll('button')].find((button) =>
        button.textContent?.startsWith('Convert'),
      )!;
      expect(confirm.getAttribute('aria-keyshortcuts')).toBe('Enter');
      confirm.click();
      await eventually(() => expect(main.callsTo('tasks.convertToProject')).toHaveLength(1));
      await eventually(() => expect(app.path()).toBe(`/app/${WORK}/projects/prj_pkce`));
      expect(main.callsTo('tasks.convertToProject').map((call) => call.input)).toEqual([
        { id: parent.id },
      ]);
    });

    it('duplicates the task and opens the copy', async () => {
      const main = mainWith(store());
      const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
      await choose(app, 'Duplicate');
      await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/tsk_new3`));
      await eventually(() => expect(app.text()).toContain('Copy of Implement OAuth2 PKCE flow'));
      expect(main.callsTo('tasks.duplicate').map((call) => call.input)).toEqual([
        { id: parent.id },
      ]);
    });

    it('moves the task to the trash with ⌘⌫, the key its Move to trash shows', async () => {
      const main = mainWith(store());
      const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
      await eventually(() => expect(app.text()).toContain('Implement OAuth2 PKCE flow'));
      (document.querySelector('[aria-label="More actions"]') as HTMLElement).click();
      await eventually(() =>
        expect(
          [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
            item.textContent?.startsWith('Move to trash'),
          )?.textContent,
        ).toBe('Move to trash⌘⌫'),
      );
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await eventually(() => expect(document.querySelector('[role="menu"]')).toBeNull());
      const event = new KeyboardEvent('keydown', {
        key: 'Backspace',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      await eventually(() =>
        expect([
          ...main.callsTo('archive.archiveTask'),
          ...main.callsTo('archive.archiveTasks'),
        ]).toHaveLength(1),
      );
    });

    it('copies the task as Markdown and says so', async () => {
      const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const main = mainWith(store());
      const app = startApp(main, { url: `/app/${WORK}/tasks/${parent.id}` });
      await choose(app, 'Copy as Markdown');
      await eventually(() =>
        expect(writeText).toHaveBeenCalledWith('# Implement OAuth2 PKCE flow\n'),
      );
      await eventually(() => expect(document.body.textContent).toContain('Copied'));
    });

    it('links a subtask as any task: its link is its own', async () => {
      const app = startApp(mainWith(store()), { url: `/app/${WORK}/tasks/${subtask.id}` });
      await eventually(() => expect(app.text()).toContain('Mobile fallback'));
      // the rail's "+ Add" offers a link
      click(app.container.querySelector('[aria-label="Properties"] [aria-label="Add property"]'));
      await menuItem('Event or note');
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      // and so does the "…" menu
      (document.querySelector('[aria-label="More actions"]') as HTMLElement).click();
      await eventually(() => {
        const item = [...document.querySelectorAll('[role="menuitem"]')].find((element) =>
          element.textContent?.startsWith('Link to…'),
        );
        expect(item).toBeDefined();
        expect(item?.getAttribute('aria-disabled')).not.toBe('true');
      });
    });

    it('links a top-level task from its "…" menu', async () => {
      const app = startApp(mainWith(store()), { url: `/app/${WORK}/tasks/${parent.id}` });
      await choose(app, 'Link to…');
      await eventually(() =>
        expect(document.querySelector('[aria-label="Search events and notes"]')).not.toBeNull(),
      );
    });

    it("shows a synced task's pull request read-only", async () => {
      const synced = fakeTask('tsk_pkce', 'Implement OAuth2 PKCE flow', {
        pullRequestUrl: 'https://github.com/acme/app/pull/42',
        external: {
          provider: Provider.LINEAR,
          state: LinkState.SYNCED,
          key: 'ENG-1',
          url: 'https://linear.app/x/issue/ENG-1',
          statusLabel: 'Todo',
          priorityLabel: 'Low',
          lastSyncedAt: new Date(),
        },
      });
      const main = mainWith(new FakeTasks([synced]));
      const app = startApp(main, { url: `/app/${WORK}/tasks/${synced.id}` });
      await eventually(() => expect(app.text()).toContain('#42'));
      // the pill opens it; there's no chevron to change it
      expect(app.container.querySelector('[aria-label="Change pull request"]')).toBeNull();
      click(byText(app.container, 'button', '#42')!);
      await eventually(() =>
        expect(main.callsTo('workspace.openUrl').at(-1)?.input).toEqual({
          url: 'https://github.com/acme/app/pull/42',
        }),
      );
    });

    it("can't convert a synced task", async () => {
      const synced = fakeTask('tsk_pkce', 'Implement OAuth2 PKCE flow', {
        external: {
          provider: Provider.LINEAR,
          state: LinkState.SYNCED,
          key: 'ENG-1',
          url: 'https://linear.app/x/issue/ENG-1',
          statusLabel: 'Todo',
          priorityLabel: 'Low',
          lastSyncedAt: new Date(),
        },
      });
      const app = startApp(mainWith(new FakeTasks([synced])), {
        url: `/app/${WORK}/tasks/${synced.id}`,
      });
      await eventually(() => expect(app.text()).toContain('Implement OAuth2 PKCE flow'));
      (document.querySelector('[aria-label="More actions"]') as HTMLElement).click();
      await eventually(() => {
        const item = [...document.querySelectorAll('[role="menuitem"]')].find((element) =>
          element.textContent?.startsWith('Convert to project'),
        );
        expect(item?.getAttribute('aria-disabled')).toBe('true');
      });
    });
  });
});
