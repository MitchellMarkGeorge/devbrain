import { afterEach, describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import type { IntegrationId, WorkspaceId } from '@common/ids';
import { AuthType, IntegrationStatus, Provider, TaskStatus } from '@common/types';
import { event, id } from '../fixtures/calendar';
import { FakeMain, workspace } from './fake-main';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, startApp, stopApps } from './harness';
import { addDaysToDateString, todayString } from '@common/dates';

// Home over the fake main: the greeting, the summary and the one section from the workspace's
// data, the capture box creating a task, note or event, and the footer. The app's clock is the
// real one, so the data is placed around now.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

const today = () => DateTime.now().startOf('day');
// the day `days` from today, as a due date is stored
const inDays = (days: number) => addDaysToDateString(todayString(), days);
const minutesFromNow = (minutes: number) => DateTime.now().plus({ minutes }).toJSDate();

function home(store: FakeTasks, setup: (main: FakeMain) => void = () => {}) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, store);
  main.storeProjects = true;
  setup(main);
  const app = startApp(main, { url: `/app/${WORK}/home` });
  return { main, app };
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function enter(input: HTMLInputElement) {
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
}

const taskRow = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="row"][data-task-id]')].find((el) =>
    el.textContent?.includes(title),
  );

function key(target: Element, key: string, options: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  );
}

const field = () => document.querySelector<HTMLInputElement>('input[aria-label^="New "]')!;

const TASKS = () => [
  fakeTask('tsk_late', 'Audit token storage', { dueDate: inDays(-2) }),
  fakeTask('tsk_today', 'Implement PKCE', { dueDate: inDays(0) }),
  fakeTask('tsk_later', 'Write the docs', { dueDate: inDays(3) }),
  fakeTask('tsk_done', 'Ship it', { dueDate: inDays(0), status: TaskStatus.COMPLETED }),
];

describe('Home', () => {
  it('greets without a name, sums up the day and lists the tasks due', async () => {
    const { app } = home(new FakeTasks(TASKS()));
    await eventually(() => expect(app.text()).toContain('Implement PKCE'));
    expect(app.text()).toMatch(/Good (morning|afternoon|evening)/);
    expect(app.text()).toContain('You have 1 task due today, and 1 task is overdue.');
    // the rows are what is due today; the overdue task is counted under them
    expect(app.text()).toContain('Due today');
    expect(app.text()).not.toContain('Audit token storage');
    expect(app.text()).toContain('1 task overdue');
    expect(app.text()).toContain('All tasks');
    expect(app.text()).not.toContain('Write the docs');
    expect(app.text()).not.toContain('Ship it');
  });

  it('counts every overdue task, though it loads only the few it can show', async () => {
    const late = Array.from({ length: 5 }, (_, i) =>
      fakeTask(`tsk_late${i}`, `Late ${i}`, { dueDate: inDays(-1 - i) }),
    );
    const { app, main } = home(
      new FakeTasks([...late, fakeTask('tsk_today', 'Implement PKCE', { dueDate: inDays(0) })]),
    );
    await eventually(() => expect(app.text()).toContain('Implement PKCE'));
    expect(app.text()).toContain('You have 1 task due today, and 5 tasks are overdue.');
    expect(app.text()).toContain('5 tasks overdue');
    // the overdue rows Home reads are a section's worth, and the counts come from tasks.count
    const lists = main.callsTo('tasks.list').map((call) => call.input as { limit?: number });
    expect(lists.every((input) => input.limit !== undefined && input.limit <= 3)).toBe(true);
    expect(main.callsTo('tasks.count').length).toBeGreaterThanOrEqual(2);
  });

  it('selects today’s tasks: the checkbox, ⌘A for them all, Esc to clear, and the bar', async () => {
    const { app, main } = home(
      new FakeTasks([
        ...TASKS(),
        fakeTask('tsk_also', 'Review the release notes', { dueDate: inDays(0) }),
      ]),
    );
    await eventually(() => expect(taskRow('Implement PKCE')).toBeDefined());
    // the checkbox strip, as on the Tasks page
    click(taskRow('Review the release notes')!.querySelector('[aria-label^="Select "]'));
    await eventually(() => expect(app.text()).toContain('1 selected'));
    expect(taskRow('Review the release notes')!.getAttribute('aria-selected')).toBe('true');
    // ⌘A selects every task in the section, while focus is in it
    taskRow('Review the release notes')!.focus();
    key(document.activeElement!, 'a', { metaKey: true });
    await eventually(() => expect(app.text()).toContain('2 selected'));
    // the status keys act on them all, in one call
    key(document.activeElement!, '2');
    await eventually(() => expect(main.callsTo('tasks.updateMany')).toHaveLength(1));
    expect(main.callsTo('tasks.updateMany')[0].input).toMatchObject({
      ids: expect.arrayContaining(['tsk_today', 'tsk_also']),
      patch: { status: TaskStatus.IN_PROGRESS },
    });
    // Esc clears
    key(document.activeElement!, 'Escape');
    await eventually(() => expect(app.text()).not.toMatch(/\d selected/));
  });

  it('shows the meeting coming up, with Join once it is running', async () => {
    const { app } = home(new FakeTasks([fakeTask('tsk_a', 'Someday')]), (main) => {
      main.calendarEvents.push(
        event({
          id: id('evt_sync'),
          title: 'Design sync',
          startAt: minutesFromNow(-10),
          endAt: minutesFromNow(20),
          meetingUrl: 'https://meet.example/sync',
        }),
        event({
          id: id('evt_review'),
          title: 'Design review',
          startAt: minutesFromNow(30),
          endAt: minutesFromNow(60),
          meetingUrl: 'https://meet.example/review',
        }),
      );
    });
    await eventually(() => expect(app.text()).toContain('Design sync is on now.'));
    expect(app.text()).toContain('Meetings');
    expect(app.text()).toContain('Design review');
    // Join on the running meeting only: the next one is more than 5 minutes away
    expect(
      [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Join'),
    ).toHaveLength(1);
  });

  it('shows recent notes when nothing is coming up', async () => {
    const store = new FakeTasks(
      [fakeTask('tsk_a', 'Someday')],
      [],
      [fakeNote('nte_pkce', 'PKCE notes')],
    );
    const { app } = home(store);
    await eventually(() => expect(app.text()).toContain('Recent notes'));
    expect(app.text()).toContain('PKCE notes');
    expect(app.text()).toContain('Your day is clear');
  });

  it('titles the projects section by why it shows: coming due, or changed last', async () => {
    const due = home(
      new FakeTasks([], [fakeProject('prj_launch', 'Launch', { dueDate: inDays(2) })]),
    );
    await eventually(() => expect(due.app.text()).toContain('Projects due soon'));
    expect(due.app.text()).toContain('Launch');
    expect(due.app.text()).not.toContain('Recent projects');
    stopApps();
    const recent = home(new FakeTasks([], [fakeProject('prj_someday', 'Someday')]));
    await eventually(() => expect(recent.app.text()).toContain('Recent projects'));
    expect(recent.app.text()).toContain('Someday');
    expect(recent.app.text()).not.toContain('Projects due soon');
  });

  it('offers no "/ for commands" in the capture box, which has none', async () => {
    const { app } = home(new FakeTasks(TASKS()));
    await eventually(() => expect(field()).not.toBeNull());
    expect(app.text()).not.toContain('for commands');
  });

  it('welcomes a new workspace by its name, with Get started', async () => {
    const { app } = home(new FakeTasks([]), (main) => (main.integrations = []));
    await eventually(() => expect(app.text()).toContain('Welcome to Work'));
    expect(app.text()).toContain('Connect Google Calendar');
    expect(app.text()).toContain('Connect Linear');
    expect(app.text()).toContain('Start a project');
    click(byText(app.container, 'button', 'Create'));
    // Start a project opens the Create project dialog
    await eventually(() =>
      expect(document.querySelector('input[aria-label="Name"]')).not.toBeNull(),
    );
    expect(byText(document.body, 'button', 'Create Project')).not.toBeNull();
  });

  it('offers Reconnect in the footer when an integration needs signing in again', async () => {
    const { app } = home(new FakeTasks(TASKS()), (main) => {
      main.integrations = [
        {
          id: 'int_google' as IntegrationId,
          provider: Provider.GOOGLE_CALENDAR,
          authType: AuthType.OAUTH,
          accountLabel: 'me@example.com',
          status: IntegrationStatus.NEEDS_REAUTH,
          sources: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
    });
    await eventually(() => expect(app.text()).toContain('Google Calendar paused'));
    click(byText(app.container, 'button', 'Reconnect'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/integrations`));
  });

  it('creates a task from the capture box, with the date it names', async () => {
    const { main, app } = home(new FakeTasks(TASKS()));
    await eventually(() => expect(app.text()).toContain('Implement PKCE'));
    type(field(), 'Write the plan tomorrow');
    // the date picker shows what the text named; nothing is marked in the field
    await eventually(() => expect(byText(app.container, 'button', 'Tomorrow')).not.toBeNull());
    expect(document.querySelector('mark')).toBeNull();
    enter(field());
    await eventually(() => expect(main.callsTo('tasks.create')).toHaveLength(1));
    expect(main.callsTo('tasks.create')[0].input).toMatchObject({
      title: 'Write the plan',
      dueDate: inDays(1),
    });
    expect(main.callsTo('tasks.create')[0].input).not.toHaveProperty(
      'projectId',
      expect.anything(),
    );
    await eventually(() => expect(field().value).toBe(''));
  });

  it('creates a note and opens it', async () => {
    const { main, app } = home(new FakeTasks(TASKS()));
    await eventually(() => expect(app.text()).toContain('Implement PKCE'));
    click(byText(app.container, 'button', 'Note'));
    await eventually(() => expect(field().getAttribute('aria-label')).toBe('New note'));
    type(field(), 'Sprint ideas');
    enter(field());
    await eventually(() => expect(main.callsTo('notes.create')).toHaveLength(1));
    expect(main.callsTo('notes.create')[0].input).toMatchObject({ title: 'Sprint ideas' });
    await eventually(() => expect(app.path()).toMatch(new RegExp(`^/app/${WORK}/notes/nte_`)));
  });

  it('creates an event at the day and time named', async () => {
    const { main, app } = home(new FakeTasks(TASKS()));
    await eventually(() => expect(app.text()).toContain('Implement PKCE'));
    click(byText(app.container, 'button', 'Event'));
    await eventually(() => expect(field().getAttribute('aria-label')).toBe('New event'));
    type(field(), 'Design sync tomorrow at 3pm');
    enter(field());
    await eventually(() => expect(main.callsTo('events.create')).toHaveLength(1));
    const start = today().plus({ days: 1, hours: 15 });
    expect(main.callsTo('events.create')[0].input).toMatchObject({
      title: 'Design sync',
      startAt: start.toJSDate(),
      endAt: start.plus({ minutes: 30 }).toJSDate(),
    });
  });
});
