import { describe, expect, it } from 'vitest';
import type { TaskId, TimeBlockId } from '@common/ids';
import { TaskStatus, type TimeBlock } from '@common/types';
import {
  dueBeforeToSchedule,
  dueDetail,
  scheduledDay,
  scheduledTasks,
  tasksToSchedule,
} from '@renderer/features/calendar/lib/planning';
import { fakeTask } from '../../routing/fake-tasks';
import { parseDateString } from '@common/dates';

// What the calendar's panel lists to plan from: the tasks waiting for time, and the ones with some.

const TODAY = new Date(2026, 5, 22);
const at = (day: number, hour = 0, minute = 0) => new Date(2026, 5, day, hour, minute);

function block(id: string, taskId: string, start: Date, end: Date): TimeBlock {
  return {
    id: id as TimeBlockId,
    taskId: taskId as TaskId,
    startAt: start,
    endAt: end,
    task: { id: taskId as TaskId, title: taskId, status: TaskStatus.NOT_STARTED },
    createdAt: TODAY,
    updatedAt: TODAY,
  };
}

describe('the tasks to schedule', () => {
  it('are due within a week of today, or by the end of the days shown when that is later', () => {
    expect(dueBeforeToSchedule(at(22, 10), { start: at(22), end: at(29) })).toEqual(at(29));
    // a day view: still a week ahead
    expect(dueBeforeToSchedule(TODAY, { start: at(22), end: at(23) })).toEqual(at(29));
    // next week: what is due in it too
    expect(dueBeforeToSchedule(TODAY, { start: at(29), end: at(36) })).toEqual(at(36));
  });

  it('list the ones due first, then those in progress that are not among them', () => {
    const due = [fakeTask('tsk_a', 'A'), fakeTask('tsk_b', 'B')];
    const inProgress = [fakeTask('tsk_b', 'B'), fakeTask('tsk_c', 'C')];
    expect(tasksToSchedule(due, inProgress).map((task) => task.id)).toEqual([
      'tsk_a',
      'tsk_b',
      'tsk_c',
    ]);
  });

  it('say what each is waiting on', () => {
    expect(dueDetail(null, TODAY)).toEqual({ text: 'No due date', overdue: false });
    expect(dueDetail(parseDateString('2026-06-19'), TODAY)).toEqual({
      text: 'Was due Fri, Jun 19',
      overdue: true,
    });
    // due today is not overdue, however late in the day
    expect(dueDetail(parseDateString('2026-06-22'), at(22, 15))).toEqual({
      text: 'Due today',
      overdue: false,
    });
    expect(dueDetail(parseDateString('2026-06-23'), TODAY)).toEqual({
      text: 'Due tomorrow',
      overdue: false,
    });
    expect(dueDetail(parseDateString('2026-06-30'), TODAY)).toEqual({
      text: 'Due Tue, Jun 30',
      overdue: false,
    });
  });
});

describe('the tasks scheduled on the days shown', () => {
  it('are listed once each, with the stretch running or coming soonest, in that order', () => {
    const now = at(22, 11);
    const listed = scheduledTasks(
      [
        block('tbk_1', 'tsk_a', at(22, 8), at(22, 9)),
        block('tbk_2', 'tsk_a', at(24, 10), at(24, 11)),
        block('tbk_3', 'tsk_b', at(22, 10, 30), at(22, 12)),
        // its only stretch has passed: listed with it still
        block('tbk_4', 'tsk_c', at(22, 9), at(22, 10)),
      ],
      now,
    );
    expect(listed.map((item) => [item.task.id, item.next.id, item.more])).toEqual([
      ['tsk_c', 'tbk_4', 0],
      ['tsk_b', 'tbk_3', 0],
      ['tsk_a', 'tbk_2', 1],
    ]);
  });

  it('name a stretch’s day beside today', () => {
    expect(scheduledDay(at(22, 14), TODAY)).toBe('Today');
    expect(scheduledDay(at(23, 9), TODAY)).toBe('Tomorrow');
    expect(scheduledDay(at(25, 9), TODAY)).toBe('Thu');
    expect(scheduledDay(at(19, 9), TODAY)).toBe('Fri');
    expect(scheduledDay(at(30, 9), TODAY)).toBe('Tue, Jun 30');
  });
});
