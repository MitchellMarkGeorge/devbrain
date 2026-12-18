import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';
import type { WorkspaceId } from '@common/ids';
import { addDaysToDateString, todayString } from '@common/dates';
import { EventResponse, TaskPriority, TaskStatus } from '@common/types';
import { event } from '../../fixtures/calendar';
import { FakeMain, workspace } from '../../routing/fake-main';
import { fakeTask, FakeTasks } from '../../routing/fake-tasks';
import { byText, click, eventually, startApp, stopApps } from '../../routing/harness';

// The app's sidebar (layouts/workspace/AppSidebar) over the fake main: the figures at its pages'
// end, from their queries. The app's clock is the real one, so the data is placed around now.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

// the day `days` from today, as a due date is stored
const inDays = (days: number) => addDaysToDateString(todayString(), days);

// a list param as the URL holds it
const list = (...values: string[]) => encodeURIComponent(JSON.stringify(values));

const nav = () => document.querySelector('nav[aria-label="Main"]')!;
const page = (label: string) => byText(nav(), 'a', label);
/** the figure at a page's end, or null while it carries none */
const figure = (label: string) => {
  // the icon, the label, then the figure
  const parts = page(label)?.children;
  return parts && parts.length === 3 ? parts[2] : null;
};

function start(tasks: FakeTasks, url = `/app/${WORK}/home`) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, tasks);
  const app = startApp(main, { url });
  return { main, app };
}

describe("the sidebar's figures", () => {
  it('counts the tasks in focus at Focus’s end, keeping the link named Focus', async () => {
    start(
      new FakeTasks([
        fakeTask('tsk_now', 'Fix the build', {
          status: TaskStatus.IN_PROGRESS,
          dueDate: inDays(1),
        }),
        fakeTask('tsk_today', 'Write the guide', { dueDate: inDays(0) }),
        fakeTask('tsk_late', 'Reply to the questionnaire', { dueDate: inDays(-2) }),
        // not in focus: done, after the period, or with no date
        fakeTask('tsk_done', 'Draft the outline', {
          dueDate: inDays(0),
          status: TaskStatus.COMPLETED,
          completedAt: new Date(),
        }),
        fakeTask('tsk_later', 'Book the venue', { dueDate: inDays(30) }),
        fakeTask('tsk_undated', 'Renew the domain'),
      ]),
    );
    await eventually(() => expect(figure('Focus')?.textContent).toBe('3'));
    // the figure is hidden from a screen reader, which reads it as the link's description
    expect(page('Focus')!.getAttribute('aria-description')).toBe('3 tasks in focus');
    // Tasks carries none: it would repeat the page's own count
    expect(page('Tasks')!.textContent).toBe('Tasks');
  });

  it('follows its query: a task added to focus, or completed, changes the figure', async () => {
    const tasks = new FakeTasks([fakeTask('tsk_today', 'Write the guide', { dueDate: inDays(0) })]);
    const { main } = start(tasks);
    await eventually(() => expect(figure('Focus')?.textContent).toBe('1'));
    tasks.create({ title: 'Fix the build', dueDate: inDays(2) });
    main.push('db.changes', { entities: ['task'] });
    await eventually(() => expect(figure('Focus')?.textContent).toBe('2'));
    expect(page('Focus')!.getAttribute('aria-description')).toBe('2 tasks in focus');
    tasks.patch('tsk_today', { status: TaskStatus.COMPLETED, completedAt: new Date() });
    tasks.patch(tasks.tasks[1].id, { status: TaskStatus.COMPLETED, completedAt: new Date() });
    main.push('db.changes', { entities: ['task'] });
    // none in focus: no figure, and no description
    await eventually(() => expect(figure('Focus')).toBeNull());
    expect(page('Focus')!.textContent).toBe('Focus');
    expect(page('Focus')!.hasAttribute('aria-description')).toBe(false);
  });

  it('reads "99+" past 99', async () => {
    start(
      new FakeTasks(
        Array.from({ length: 120 }, (_, i) =>
          fakeTask(`tsk_${i}`, `Task ${i}`, { dueDate: inDays(0) }),
        ),
      ),
    );
    await eventually(() => expect(figure('Focus')?.textContent).toBe('99+'));
    expect(page('Focus')!.getAttribute('aria-description')).toBe('120 tasks in focus');
  });

  it('counts Focus in its period, whatever its filters, and as it was left once on another page', async () => {
    const { app } = start(
      new FakeTasks([
        fakeTask('tsk_soon', 'Write the guide', { dueDate: inDays(2) }),
        fakeTask('tsk_high', 'Fix the build', { dueDate: inDays(1), priority: TaskPriority.HIGH }),
        // in the next 14 days, not the next 7
        fakeTask('tsk_later', 'Book the venue', { dueDate: inDays(10) }),
      ]),
    );
    await eventually(() => expect(figure('Focus')?.textContent).toBe('2'));
    click(page('Focus')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/focus`));
    void app.router.history.push(`/app/${WORK}/focus?period=14days`);
    await eventually(() => expect(figure('Focus')?.textContent).toBe('3'));
    void app.router.history.push(`/app/${WORK}/focus?period=14days&priority=${list('high')}`);
    // a filter narrows what the page shows, not how many are in focus
    await eventually(() =>
      expect(app.router.state.resolvedLocation?.searchStr).toContain('priority'),
    );
    expect(figure('Focus')?.textContent).toBe('3');
    // another page keeps the figure as Focus was left
    click(page('Tasks')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    expect(figure('Focus')?.textContent).toBe('3');
  });
});

// ---------------------------------------------------------------------------------------------
// Calendar's figure and the meeting card, on a fake clock: today from 9:40 AM

const at = (hour: number, minute = 0) =>
  DateTime.now().set({ hour, minute, second: 0, millisecond: 0 }).toJSDate();
const MINUTE = 60_000;

const sidebar = () => document.querySelector('nav[aria-label="Main"]')!;
const join = () => byText(sidebar(), 'button', 'Join');

function meeting(id: string, title: string, start: Date, minutes: number, extra = {}) {
  return event({
    id: id as never,
    title,
    startAt: start,
    endAt: new Date(start.getTime() + minutes * MINUTE),
    ...extra,
  });
}

function onDay(events: ReturnType<typeof event>[]) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, new FakeTasks([]));
  main.calendarEvents.push(...events);
  const app = startApp(main, { url: `/app/${WORK}/home` });
  return { main, app };
}

describe("the sidebar's next meeting", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: at(9, 40), shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  it('shows the next meeting’s time at Calendar’s end, and the card from 15 minutes before it', async () => {
    const { main } = onDay([
      meeting('evt_standup', 'Daily standup', at(10), 15, {
        meetingUrl: 'https://meet.example.com/abc',
      }),
      meeting('evt_review', 'Design review', at(14, 30), 30),
    ]);
    await eventually(() => expect(figure('Calendar')?.textContent).toBe('10:00 AM'));
    expect(page('Calendar')!.getAttribute('aria-description')).toBe('Next meeting at 10:00 AM');
    // 20 minutes before: no card yet
    expect(join()).toBeNull();
    // 15 minutes before, the card rises: its title, when (amber), and Join
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    await eventually(() => expect(join()).not.toBeNull());
    expect(sidebar().textContent).toContain('Daily standup');
    expect(sidebar().textContent).toContain('in 15m · 10:00 AM');
    // Join opens the link through main
    click(join()!);
    await eventually(() =>
      expect(main.callsTo('workspace.openUrl')[0]?.input).toEqual({
        url: 'https://meet.example.com/abc',
      }),
    );
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await eventually(() => expect(sidebar().textContent).toContain('in 5m · 10:00 AM'));
    // it goes when the meeting starts; Calendar moves to the next one
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    await eventually(() => expect(join()).toBeNull());
    expect(sidebar().textContent).not.toContain('Daily standup');
    expect(figure('Calendar')?.textContent).toBe('2:30 PM');
    // a meeting with no link has no card
    await vi.advanceTimersByTimeAsync(4 * 60 * MINUTE + 20 * MINUTE);
    await eventually(() => expect(figure('Calendar')?.textContent).toBe('2:30 PM'));
    expect(join()).toBeNull();
    // once the day's meetings have started, Calendar carries no figure
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await eventually(() => expect(figure('Calendar')).toBeNull());
  });

  it('opens the meeting in the calendar’s sheet from the card', async () => {
    const { app } = onDay([
      meeting('evt_standup', 'Daily standup', at(9, 50), 15, {
        meetingUrl: 'https://meet.example.com/abc',
      }),
    ]);
    await eventually(() => expect(byText(sidebar(), 'button', 'Daily standup')).not.toBeNull());
    click(byText(sidebar(), 'button', 'Daily standup')!);
    await eventually(() => expect(app.path()).toContain(`/app/${WORK}/calendar`));
    expect(app.path()).toContain('sheet=evt_standup');
  });

  it('follows its query: a meeting added today shows', async () => {
    const { main } = onDay([]);
    await eventually(() => expect(page('Calendar')).not.toBeNull());
    expect(figure('Calendar')).toBeNull();
    main.calendarEvents.push(meeting('evt_new', 'Pairing', at(11, 15), 30));
    main.push('db.changes', { entities: ['event'] });
    await eventually(() => expect(figure('Calendar')?.textContent).toBe('11:15 AM'));
  });

  it('shows nothing on a quiet day: no figures, no card', async () => {
    onDay([
      // not meetings: all day, declined, or already over
      meeting('evt_allday', 'Offsite', at(0), 24 * 60, { allDay: true }),
      meeting('evt_declined', 'Optional sync', at(11), 30, {
        response: EventResponse.DECLINED,
        meetingUrl: 'https://meet.example.com/x',
      }),
      meeting('evt_over', 'Breakfast', at(8), 30, { meetingUrl: 'https://meet.example.com/y' }),
    ]);
    await eventually(() => expect(page('Calendar')).not.toBeNull());
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(figure('Calendar')).toBeNull();
    expect(figure('Focus')).toBeNull();
    expect(join()).toBeNull();
  });
});
