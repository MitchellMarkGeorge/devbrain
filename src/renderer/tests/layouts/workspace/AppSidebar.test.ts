import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { addDaysToDateString, todayString } from '@common/dates';
import { TaskPriority, TaskStatus } from '@common/types';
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

  it('counts Focus as it is filtered, and as it was left once on another page', async () => {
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
    await eventually(() => expect(figure('Focus')?.textContent).toBe('1'));
    // another page keeps the figure as Focus was left
    click(page('Tasks')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    expect(figure('Focus')?.textContent).toBe('1');
  });
});
