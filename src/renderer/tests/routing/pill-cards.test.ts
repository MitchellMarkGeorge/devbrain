import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectId, TaskId, WorkspaceId } from '@common/ids';
import { LinkState, Provider, TaskStatus } from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { eventually, startApp, stopApps } from './harness';

// The hover cards of the pills in a task row: pointing at a pill loads its item and, after the
// delay, opens its card below it with what the row does not show.

const WORK = 'wsp_work' as WorkspaceId;
const LAUNCH = fakeProject('prj_launch', 'Launch');

afterEach(() => stopApps());

function tasksPage(search = '', extra: Record<string, object> = {}) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  const project = { id: LAUNCH.id as ProjectId, title: LAUNCH.title, color: LAUNCH.color };
  const tasks = [
    fakeTask('tsk_plan', 'Plan the launch', { projectId: LAUNCH.id, project, ...extra.tsk_plan }),
    fakeTask('tsk_ship', 'Ship it', {
      projectId: LAUNCH.id,
      project,
      status: TaskStatus.COMPLETED,
    }),
    fakeTask('tsk_parent', 'Refactor core services', {
      subtaskProgress: { completed: 1, total: 2 },
    }),
    fakeTask('tsk_sub_a', 'Move the scheduler', {
      parentTaskId: 'tsk_parent' as TaskId,
      status: TaskStatus.COMPLETED,
    }),
    fakeTask('tsk_sub_b', 'Drop the old callbacks', { parentTaskId: 'tsk_parent' as TaskId }),
    fakeTask('tsk_fix', 'Fix the token refresh race', {
      external: {
        provider: Provider.LINEAR,
        state: LinkState.SYNCED,
        key: 'ENG-124',
        url: 'https://linear.app/devbrain/issue/ENG-124',
        statusLabel: 'In Review',
        priorityLabel: null,
        lastSyncedAt: new Date(),
      },
    }),
  ];
  main.taskStores.set(WORK, new FakeTasks(tasks, [LAUNCH]));
  const app = startApp(main, { url: `/app/${WORK}/tasks${search}` });
  return { main, app };
}

const pill = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="row"] [data-pills] > * > *')].find(
    (el) => el.textContent === text,
  );
// a pill anywhere on the page: a row's or a board card's
const anyPill = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="badge"]')].find(
    (el) => el.textContent === text,
  );
const card = (title: string) => document.querySelector<HTMLElement>(`[aria-label="${title}"]`);

function point(element: HTMLElement) {
  element.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
  element.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
  element.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
  element.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
}

describe('a pill’s hover card', () => {
  it('opens on a project pill with its tasks done', async () => {
    const { main } = tasksPage();
    await eventually(() => expect(pill('Launch')).toBeDefined());
    point(pill('Launch')!);
    // loaded as the pill is pointed at, before the card opens
    await eventually(() => expect(main.callsTo('projects.get')).not.toHaveLength(0));
    await eventually(() => expect(card('Launch')?.textContent).toContain('1 of 2 tasks done'));
    // the card names it: no browser tooltip of the pill's label over it
    expect(pill('Launch')!.hasAttribute('title')).toBe(false);
  });

  it('shows a synced task’s state at its provider from the row', async () => {
    tasksPage();
    await eventually(() => expect(pill('ENG-124')).toBeDefined());
    point(pill('ENG-124')!);
    const title = 'Fix the token refresh race, ENG-124';
    await eventually(() => expect(card(title)?.textContent).toContain('In Review in Linear'));
    expect(card(title)?.textContent).toContain('Open in Linear');
  });

  it('lists a task’s scheduled times on its row’s scheduled pill, the ones to come first', async () => {
    const day = (days: number, hour: number) => {
      const date = new Date(Date.now() + days * 86_400_000);
      date.setHours(hour, 0, 0, 0);
      return date;
    };
    const block = (id: string, startAt: Date, hours: number) => ({
      id: id as never,
      taskId: 'tsk_plan' as TaskId,
      startAt,
      endAt: new Date(startAt.getTime() + hours * 3_600_000),
      task: { id: 'tsk_plan' as TaskId, title: 'Plan the launch', status: TaskStatus.NOT_STARTED },
      createdAt: startAt,
      updatedAt: startAt,
    });
    const next = block('tbk_next', day(2, 10), 2);
    const { main } = tasksPage('', {
      tsk_plan: { scheduled: { id: next.id, startAt: next.startAt, endAt: next.endAt, more: 1 } },
    });
    main.timeBlocks.push(block('tbk_past', day(-3, 13), 1), block('tbk_later', day(4, 9), 1), next);
    const scheduled = () => document.querySelector<HTMLElement>('[role="row"] [data-scheduled]');
    await eventually(() => expect(scheduled()).not.toBeNull());
    point(scheduled()!);
    const times = () => [...(card('Scheduled time')?.querySelectorAll('li') ?? [])];
    await eventually(() => expect(times()).toHaveLength(3));
    expect(card('Scheduled time')!.textContent).toContain('3 times scheduled');
    expect(card('Scheduled time')!.textContent).toContain('4 hr');
    expect(times().map((li) => li.textContent)).toEqual([
      expect.stringMatching(/10:00 AM – 12:00 PM2 hr$/),
      expect.stringMatching(/9:00 AM – 10:00 AM1 hr$/),
      expect.stringMatching(/1:00 PM – 2:00 PM1 hr$/),
    ]);
    expect(times().map((li) => li.hasAttribute('data-past'))).toEqual([false, false, true]);
    expect(main.callsTo('timeBlocks.listForTask')[0]?.input).toEqual({ taskId: 'tsk_plan' });
  });

  it('lists a task’s subtasks on a board card’s subtask count, open ones first', async () => {
    const { main } = tasksPage('?view=board');
    await eventually(() => expect(anyPill('1/2')).toBeDefined());
    point(anyPill('1/2')!);
    const title = '1 of 2 subtasks done';
    await eventually(() => expect(card(title)?.querySelectorAll('li')).toHaveLength(2));
    const items = [...card(title)!.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['Drop the old callbacks', 'Move the scheduler']);
    expect(main.callsTo('tasks.subtasks')[0]?.input).toMatchObject({ id: 'tsk_parent' });
  });

  it('opens none on the list’s subtask count, which shows and hides the subtasks', async () => {
    const { main } = tasksPage();
    await eventually(() => expect(pill('1/2')).toBeDefined());
    const count = pill('1/2')!;
    expect(count.hasAttribute('data-subtasks-toggle')).toBe(true);
    point(count);
    // longer than the 400 ms a card waits before it opens
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(card('1 of 2 subtasks done')).toBeNull();
    expect(main.callsTo('tasks.subtasks')).toHaveLength(0);
  });
});
