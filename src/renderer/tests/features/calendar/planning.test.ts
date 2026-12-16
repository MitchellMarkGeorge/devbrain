import { describe, expect, it } from 'vitest';
import {
  dueBeforeToSchedule,
  tasksToSchedule,
  toScheduleGroups,
} from '@renderer/features/calendar/lib/planning';
import { fakeTask } from '../../routing/fake-tasks';
import { parseDateString } from '@common/dates';
import { TaskPriority } from '@common/types';

// What the calendar's "To schedule" lists to plan from: the tasks waiting for time.

const TODAY = new Date(2026, 5, 22);
const at = (day: number, hour = 0, minute = 0) => new Date(2026, 5, day, hour, minute);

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

  it('are grouped by when they are due, each with its due date as its row shows it', () => {
    const due = (id: string, day: string | null) =>
      fakeTask(id, id, { dueDate: day ? parseDateString(day) : null });
    const groups = toScheduleGroups(
      [
        due('tsk_late', '2026-06-18'),
        due('tsk_today', '2026-06-22'),
        due('tsk_thu', '2026-06-25'),
        due('tsk_sun', '2026-06-28'),
        due('tsk_next', '2026-07-02'),
        due('tsk_none', null),
      ],
      // due today is not overdue, however late in the day
      at(22, 15),
    );
    expect(
      groups.map((group) => [group.title, group.tasks.map(({ task, due }) => [task.id, due])]),
    ).toEqual([
      ['Overdue', [['tsk_late', 'Jun 18']]],
      ['Today', [['tsk_today', 'Today']]],
      [
        'This week',
        [
          ['tsk_thu', 'Thu'],
          ['tsk_sun', 'Sun'],
        ],
      ],
      ['Later', [['tsk_next', 'Jul 2']]],
      ['No date', [['tsk_none', '']]],
    ]);
    // an empty group is left out
    expect(toScheduleGroups([due('tsk_none', null)], TODAY).map((group) => group.title)).toEqual([
      'No date',
    ]);
  });

  it('group by project, by title then No project, and by priority, each soonest due first', () => {
    const project = (id: string, title: string) => ({ id: id as never, title, color: null });
    const tasks = [
      fakeTask('tsk_a', 'A', { dueDate: '2026-06-25' as never, project: project('prj_z', 'Zeta') }),
      fakeTask('tsk_b', 'B', { priority: TaskPriority.HIGH }),
      fakeTask('tsk_c', 'C', {
        dueDate: '2026-06-20' as never,
        project: project('prj_a', 'Auth'),
        priority: TaskPriority.HIGH,
      }),
      fakeTask('tsk_d', 'D', { dueDate: '2026-06-23' as never, project: project('prj_z', 'Zeta') }),
      fakeTask('tsk_e', 'E', { priority: TaskPriority.NONE }),
    ];
    const ids = (groups: ReturnType<typeof toScheduleGroups>) =>
      groups.map((group) => [group.title, group.tasks.map((row) => row.task.id)]);
    expect(ids(toScheduleGroups(tasks, TODAY, 'project'))).toEqual([
      ['Auth', ['tsk_c']],
      ['Zeta', ['tsk_d', 'tsk_a']],
      ['No project', ['tsk_b', 'tsk_e']],
    ]);
    expect(ids(toScheduleGroups(tasks, TODAY, 'priority'))).toEqual([
      ['High', ['tsk_c', 'tsk_b']],
      ['Low', ['tsk_d', 'tsk_a']],
      ['No priority', ['tsk_e']],
    ]);
    // each row keeps its due date and its tone, however grouped: overdue in red, today's
    const rows = toScheduleGroups(
      [...tasks, fakeTask('tsk_f', 'F', { dueDate: '2026-06-22' as never })],
      TODAY,
      'priority',
    ).flatMap((group) => group.tasks);
    expect(rows.find((row) => row.task.id === 'tsk_c')).toMatchObject({
      due: 'Jun 20',
      tone: 'overdue',
    });
    expect(rows.find((row) => row.task.id === 'tsk_f')).toMatchObject({
      due: 'Today',
      tone: 'today',
    });
    expect(rows.find((row) => row.task.id === 'tsk_d')).toMatchObject({ due: 'Tue' });
  });
});
