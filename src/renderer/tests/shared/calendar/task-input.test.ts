import { describe, expect, it } from 'vitest';
import { LinkState, TaskStatus } from '@common/types';
import { toTaskInput, toTaskInputs } from '@renderer/shared/lib/calendar';
import { fakeTask } from '../../routing/fake-tasks';
import { parseDateString } from '@common/dates';

// A task due on a day as FullCalendar input (docs/calendar/fullcalendar-adapter.md, "Tasks").

describe('toTaskInput', () => {
  it('puts the task on the day it is due, all-day, with its status', () => {
    const dueDate = parseDateString('2026-06-22');
    const task = { ...fakeTask('tsk_guide', 'Write the guide'), dueDate };
    expect(toTaskInput({ ...task, status: TaskStatus.IN_PROGRESS })).toEqual({
      id: 'tsk_guide',
      title: 'Write the guide',
      allDay: true,
      start: parseDateString('2026-06-22'),
      durationEditable: false,
      extendedProps: { kind: 'task', status: TaskStatus.IN_PROGRESS, dropOn: 'both' },
    });
  });

  it('lets a synced task go only onto the hours: its due date is its provider’s', () => {
    const external = { provider: 'linear', state: LinkState.SYNCED } as never;
    const task = fakeTask('tsk_synced', 'Synced', {
      dueDate: parseDateString('2026-06-22'),
      external,
    });
    expect(toTaskInput({ ...task, dueDate: task.dueDate! }).extendedProps).toMatchObject({
      dropOn: 'times',
    });
  });
});

describe('toTaskInputs', () => {
  it('leaves out a task with no due date', () => {
    const inputs = toTaskInputs([
      fakeTask('tsk_dated', 'Dated', { dueDate: parseDateString('2026-06-24') }),
      fakeTask('tsk_undated', 'Undated'),
    ]);
    expect(inputs.map((input) => input.id)).toEqual(['tsk_dated']);
  });
});
