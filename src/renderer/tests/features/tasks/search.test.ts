import { describe, expect, it } from 'vitest';
import { toDateString } from '@common/dates';
import { TaskPriority, TaskStatus, type Project } from '@common/types';
import {
  focusPeriodEnd,
  focusPeriodLabel,
  focusPeriodSince,
  focusPeriodStart,
  periodLabel,
  focusSearchSchema,
  focusTasksSearch,
  hasFilters,
  onlyProjectOf,
  resolveTasksSearch,
  statusesOf,
  type FocusPeriod,
  type TasksSettings,
  taskFilterOf,
  taskListInput,
  taskSortOf,
  tasksPageSearchSchema,
  tasksSearchSchema,
} from '@renderer/features/tasks/api/search';
import { groupDefs } from '@renderer/features/tasks/lib/groups';
import { defaultDueDate } from '@renderer/shared/lib/task-defaults';

// The tasks page's search params: parsed per field, every bad value dropped on its own, and
// missing ones filled from the settings at render.

const SETTINGS: TasksSettings = {
  calendar: { firstDayOfWeek: 'monday' },
  tasks: {
    defaultSort: 'dueDate',
    defaultPriority: TaskPriority.MEDIUM,
    defaultDueDate: 'tomorrow',
    defaultView: 'board',
    focusPeriod: '7days',
    showCompletedTasks: false,
    boardCompletedFolded: false,
    subtaskSort: 'createdAt',
    subtaskInheritanceRules: { project: true, link: true, dueDate: true },
  },
};
const TODAY = new Date(2026, 5, 22);

describe('tasksSearchSchema', () => {
  it('reads every param', () => {
    expect(
      tasksSearchSchema.parse({
        view: 'group',
        group_by: 'due',
        sort: 'updated_at',
        dir: 'asc',
        status: 'upcoming',
        statuses: ['in_progress', 'cancelled'],
        priority: ['high', 'medium'],
        project: ['prj_1', 'none'],
        due: 'week',
        source: 'external',
        scheduled: 'yes',
        sheet: 'tsk_1',
      }),
    ).toEqual({
      view: 'group',
      group_by: 'due',
      sort: 'updated_at',
      dir: 'asc',
      status: 'upcoming',
      statuses: ['in_progress', 'cancelled'],
      priority: ['high', 'medium'],
      project: ['prj_1', 'none'],
      due: 'week',
      source: 'external',
      scheduled: 'yes',
      sheet: 'tsk_1',
    });
  });

  it('reads a filter’s one value, as older links have it, as a list of one', () => {
    expect(tasksSearchSchema.parse({ priority: 'high', project: 'prj_1' })).toEqual({
      priority: ['high'],
      project: ['prj_1'],
    });
  });

  it('drops a bad value from a list, and the filter when none is left', () => {
    expect(
      tasksSearchSchema.parse({ priority: ['urgent', 'low', 'low'], project: ['tsk_1'] }),
    ).toEqual({ priority: ['low'] });
    expect(tasksSearchSchema.parse({ priority: [] }).priority).toBeUndefined();
  });

  it('keeps due and source to one value', () => {
    expect(tasksSearchSchema.parse({ due: ['today', 'week'], source: ['local'] })).toEqual({});
  });

  it('drops a bad value, keeping the rest', () => {
    expect(
      tasksSearchSchema.parse({
        view: 'kanban',
        sort: 'dueDate',
        status: 'open',
        project: 'tsk_not_a_project',
        sheet: 'prj_not_a_task',
        priority: 3,
      }),
    ).toEqual({ status: 'open' });
    expect(tasksSearchSchema.parse({ project: 'none' })).toEqual({ project: ['none'] });
  });

  it('drops a status that is no longer a view (a link from before the views)', () => {
    expect(tasksSearchSchema.parse({ status: 'in_progress' })).toEqual({});
  });

  it('writes nothing for a missing param', () => {
    expect(tasksSearchSchema.parse({})).toEqual({});
  });
});

describe('resolveTasksSearch', () => {
  it('reads the sheet on the board alone', () => {
    const sheet = 'tsk_1' as never;
    expect(resolveTasksSearch({ view: 'board', sheet }, SETTINGS).sheet).toBe('tsk_1');
    expect(resolveTasksSearch({ view: 'list', sheet }, SETTINGS).sheet).toBeUndefined();
    expect(resolveTasksSearch({ view: 'group', sheet }, SETTINGS).sheet).toBeUndefined();
  });

  it('fills a missing param from the settings', () => {
    const resolved = resolveTasksSearch({}, SETTINGS);
    expect(resolved).toMatchObject({
      view: 'board',
      groupBy: 'project',
      sort: 'due_date',
      dir: 'asc',
      status: 'open',
    });
    expect(
      resolveTasksSearch(
        {},
        { ...SETTINGS, tasks: { ...SETTINGS.tasks, showCompletedTasks: true } },
      ).status,
    ).toBe('all');
  });

  it('keeps what the URL says', () => {
    expect(resolveTasksSearch({ view: 'list', sort: 'priority' }, SETTINGS)).toMatchObject({
      view: 'list',
      sort: 'priority',
      dir: 'desc',
    });
  });
});

describe('the filter tasks.list gets', () => {
  const filterOf = (search: Parameters<typeof resolveTasksSearch>[0]) =>
    taskFilterOf(resolveTasksSearch(search, SETTINGS), TODAY);

  it('maps each param to core’s field', () => {
    expect(filterOf({})).toEqual({ excludeClosed: true });
    expect(filterOf({ status: 'all' })).toEqual({});
    expect(
      filterOf({
        status: 'completed',
        priority: ['low'],
        project: ['prj_1' as never],
        source: 'local',
      }),
    ).toEqual({
      status: TaskStatus.COMPLETED,
      priority: [TaskPriority.LOW],
      projectId: ['prj_1'],
      origin: 'local',
    });
    expect(filterOf({ project: ['none'] }).projectId).toEqual([null]);
    expect(filterOf({ scheduled: 'yes' }).scheduled).toBe(true);
    expect(filterOf({ scheduled: 'no' }).scheduled).toBe(false);
    expect(filterOf({ priority: ['none'] }).priority).toEqual([TaskPriority.NONE]);
  });

  it('shows Upcoming as core’s upcoming filter, on today', () => {
    expect(filterOf({ status: 'upcoming' })).toEqual({
      upcoming: { today: '2026-06-22' },
    });
    // the Due filter narrows it: core keeps both bounds
    expect(filterOf({ status: 'upcoming', due: 'week' })).toMatchObject({
      upcoming: { today: '2026-06-22' },
      dueAfter: '2026-06-21',
    });
  });

  it('narrows the view to the Status filter’s statuses', () => {
    expect(filterOf({ statuses: ['in_progress'] })).toEqual({
      status: [TaskStatus.IN_PROGRESS],
    });
    // a closed status is not in the Open view: nothing is
    expect(filterOf({ statuses: ['completed'] }).status).toEqual([]);
    expect(filterOf({ status: 'all', statuses: ['cancelled', 'not_started'] }).status).toEqual([
      TaskStatus.NOT_STARTED,
      TaskStatus.CANCELLED,
    ]);
    expect(filterOf({ status: 'upcoming', statuses: ['in_progress'] })).toMatchObject({
      upcoming: { today: '2026-06-22' },
      status: [TaskStatus.IN_PROGRESS],
    });
  });

  it('sends several values of a filter as a list, "no project" among them as null', () => {
    expect(
      filterOf({ priority: ['high', 'medium'], project: ['prj_1' as never, 'none'] }),
    ).toMatchObject({
      priority: [TaskPriority.HIGH, TaskPriority.MEDIUM],
      projectId: ['prj_1', null],
    });
  });

  it('files a new task in the project the page is filtered to, when it is just one', () => {
    const only = (project: string[]) =>
      onlyProjectOf(resolveTasksSearch({ project: project as never }, SETTINGS));
    expect(only(['prj_1'])).toBe('prj_1');
    expect(only(['prj_1', 'prj_2'])).toBeUndefined();
    expect(only(['none'])).toBeUndefined();
    expect(only([])).toBeUndefined();
  });

  it('maps a due bucket to dates around today', () => {
    // days, compared strictly: the week is today and the six after it
    expect(filterOf({ due: 'today' }).dueOn).toEqual('2026-06-22');
    expect(filterOf({ due: 'overdue' })).toMatchObject({
      dueBefore: '2026-06-22',
      excludeClosed: true,
    });
    expect(filterOf({ status: 'all', due: 'week' })).toMatchObject({
      dueAfter: '2026-06-21',
      dueBefore: '2026-06-29',
    });
    expect(filterOf({ due: 'none' }).noDueDate).toBe(true);
  });

  it('lists subtasks in the list views, and sorts as asked', () => {
    const resolved = resolveTasksSearch({ sort: 'created_at', dir: 'asc' }, SETTINGS);
    expect(taskListInput(resolved, TODAY).filter).not.toHaveProperty('excludeSubtasks');
    expect(taskSortOf(resolved)).toEqual({ sortBy: 'createdAt', direction: 'asc' });
  });

  it('says whether a filter narrows the list', () => {
    expect(hasFilters({ view: 'list', sort: 'priority' })).toBe(false);
    expect(hasFilters({ priority: ['high'] })).toBe(true);
    expect(hasFilters({ statuses: ['in_progress'] })).toBe(true);
    // the view is not a filter
    expect(hasFilters({ status: 'completed' })).toBe(false);
  });
});

describe('the group view’s groups', () => {
  const resolved = (search: Parameters<typeof resolveTasksSearch>[0]) =>
    resolveTasksSearch({ view: 'group', ...search }, SETTINGS);

  it('groups by the statuses the view and the Status filter let through', () => {
    expect(statusesOf(resolved({}))).toEqual([TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS]);
    expect(statusesOf(resolved({ status: 'upcoming' }))).toEqual([
      TaskStatus.NOT_STARTED,
      TaskStatus.IN_PROGRESS,
    ]);
    expect(statusesOf(resolved({ status: 'all' }))).toHaveLength(3);
    expect(statusesOf(resolved({ status: 'completed' }))).toEqual([TaskStatus.COMPLETED]);
    expect(statusesOf(resolved({ status: 'all', statuses: ['cancelled'] }))).toEqual([
      TaskStatus.CANCELLED,
    ]);
    expect(statusesOf(resolved({ statuses: ['in_progress'] }))).toEqual([TaskStatus.IN_PROGRESS]);
  });

  it('groups by project, then the tasks in none', () => {
    const projects = [
      { id: 'prj_a', title: 'Auth', color: '#2b7fff' },
      { id: 'prj_b', title: 'API', color: null },
    ] as Project[];
    const defs = groupDefs(resolved({ group_by: 'project' }), TODAY, projects);
    expect(defs.map((def) => def.label)).toEqual(['Auth', 'API', 'No project']);
    expect(defs[0]).toMatchObject({
      filter: { projectId: 'prj_a' },
      defaults: { projectId: 'prj_a' },
    });
    expect(defs[2].filter).toEqual({ projectId: null });
    expect(
      groupDefs(
        resolved({ group_by: 'project', project: ['prj_b' as never] }),
        TODAY,
        projects,
      ).map((def) => def.label),
    ).toEqual(['API']);
  });

  it("groups by Focus into its four groups, each core's to fill", () => {
    const defs = groupDefs(resolved({ group_by: 'focus' }), TODAY, []);
    expect(defs.map((def) => def.label)).toEqual(['In progress', 'To do', 'Overdue', 'Completed']);
    expect(defs.map((def) => def.filter)).toEqual(
      (['inProgress', 'todo', 'overdue', 'completed'] as const).map((bucket) => ({
        // the next 7 days: today and the six after
        focus: {
          bucket,
          today: '2026-06-22',
          from: '2026-06-22',
          until: '2026-06-28',
        },
        // Completed holds closed tasks, whatever the page's filter leaves out
        ...(bucket === 'completed' ? { excludeClosed: undefined } : {}),
      })),
    );
    expect(defs.map((def) => def.defaults)).toEqual([
      { status: TaskStatus.IN_PROGRESS },
      {},
      {},
      {},
    ]);
    // on the Focus page a task added under a heading is due today, so it is in the period
    const focused = resolveTasksSearch(focusTasksSearch({}), SETTINGS, 'focus');
    expect(groupDefs(focused, TODAY, []).map((def) => def.defaults)).toEqual([
      { status: TaskStatus.IN_PROGRESS, dueDate: TODAY },
      { dueDate: TODAY },
      { dueDate: TODAY },
      { dueDate: TODAY },
    ]);
    // no task is added as late or as done; Overdue says the days it reaches back over
    expect(defs.map((def) => def.noAdd)).toEqual([false, false, true, true]);
    expect(defs.map((def) => def.subtitle)).toEqual([
      undefined,
      undefined,
      'Jun 15 – 21',
      undefined,
    ]);
    // Completed is collapsed until it is opened
    expect(defs.map((def) => def.startsCollapsed)).toEqual([false, false, false, true]);
  });

  it('narrows the Focus page to the period’s set, whatever arranges it', () => {
    const focused = resolveTasksSearch(focusTasksSearch({ priority: ['high'] }), SETTINGS, 'focus');
    // the period decides which tasks, completed ones among them: no status narrows it
    expect(taskFilterOf(focused, TODAY).excludeClosed).toBeUndefined();
    expect(taskFilterOf(focused, TODAY).status).toBeUndefined();
    expect(taskFilterOf(focused, TODAY)).toMatchObject({
      priority: [TaskPriority.HIGH],
      focus: { today: '2026-06-22', from: '2026-06-22', until: '2026-06-28' },
    });
    // no group: the whole set
    expect(taskFilterOf(focused, TODAY).focus?.bucket).toBeUndefined();
    // a status in the URL is not the page's: it has no status filter
    expect(
      resolveTasksSearch({ ...focusTasksSearch({}), status: 'open' }, SETTINGS, 'focus').status,
    ).toBe('all');
    // the tasks page has no scope
    expect(taskFilterOf(resolved({}), TODAY).focus).toBeUndefined();
  });

  it('dates a task added under another grouping of the Focus page, so it shows there', () => {
    const byPriority = resolveTasksSearch(
      focusTasksSearch({ group_by: 'priority' }),
      SETTINGS,
      'focus',
    );
    // a status group keeps the page's filter: Overdue is of open tasks in every grouping
    const overdue = resolved({ status: 'all', due: 'overdue', group_by: 'status' });
    for (const def of groupDefs(overdue, TODAY, [])) {
      expect(taskListInput(overdue, TODAY, def.filter).filter?.excludeClosed).toBe(true);
    }
    expect(groupDefs(byPriority, TODAY, [])[0].defaults).toEqual({
      priority: TaskPriority.HIGH,
      dueDate: TODAY,
    });
    // on the tasks page a group fills in only its own field
    expect(groupDefs(resolved({ group_by: 'priority' }), TODAY, [])[0].defaults).toEqual({
      priority: TaskPriority.HIGH,
    });
  });

  it('ends the Focus period on the day the setting says', () => {
    const end = (period: FocusPeriod['period'], today: Date, firstDayOfWeek = 'monday' as const) =>
      toDateString(focusPeriodEnd(today, { period, firstDayOfWeek }));
    // TODAY is a Monday
    expect(end('7days', TODAY)).toBe('2026-06-28');
    expect(end('14days', TODAY)).toBe('2026-07-05');
    expect(end('week', TODAY)).toBe('2026-06-28');
    // midweek, this week still ends on Sunday; on Sunday it ends today
    expect(end('week', new Date(2026, 5, 25))).toBe('2026-06-28');
    expect(end('week', new Date(2026, 5, 28))).toBe('2026-06-28');
    // a week that starts on Sunday ends on Saturday
    expect(
      toDateString(
        focusPeriodEnd(new Date(2026, 5, 25), { period: 'week', firstDayOfWeek: 'sunday' }),
      ),
    ).toBe('2026-06-27');
    expect(
      toDateString(
        focusPeriodEnd(new Date(2026, 5, 28), { period: 'week', firstDayOfWeek: 'sunday' }),
      ),
    ).toBe('2026-07-04');
  });

  it('starts the Focus period today, or on the first day of its week', () => {
    const from = (period: FocusPeriod['period'], today: Date, firstDayOfWeek = 'monday' as const) =>
      toDateString(focusPeriodStart(today, { period, firstDayOfWeek }));
    expect(from('7days', new Date(2026, 5, 25))).toBe('2026-06-25');
    expect(from('14days', new Date(2026, 5, 25))).toBe('2026-06-25');
    expect(from('week', new Date(2026, 5, 25))).toBe('2026-06-22');
    expect(from('week', TODAY)).toBe('2026-06-22');
    expect(
      toDateString(
        focusPeriodStart(new Date(2026, 5, 25), { period: 'week', firstDayOfWeek: 'sunday' }),
      ),
    ).toBe('2026-06-21');
  });

  it('reaches back over the period before for what is overdue', () => {
    const since = (
      period: FocusPeriod['period'],
      today: Date,
      firstDayOfWeek = 'monday' as const,
    ) => toDateString(focusPeriodSince(today, { period, firstDayOfWeek }));
    // TODAY is a Monday
    expect(since('7days', TODAY)).toBe('2026-06-15');
    expect(since('14days', TODAY)).toBe('2026-06-08');
    // last week's first day, wherever in this week today is
    expect(since('week', TODAY)).toBe('2026-06-15');
    expect(since('week', new Date(2026, 5, 25))).toBe('2026-06-15');
    expect(since('week', new Date(2026, 5, 28))).toBe('2026-06-15');
    expect(
      toDateString(
        focusPeriodSince(new Date(2026, 5, 25), { period: 'week', firstDayOfWeek: 'sunday' }),
      ),
    ).toBe('2026-06-14');
  });

  it('says a period by its days', () => {
    expect(periodLabel(new Date(2026, 5, 22), new Date(2026, 5, 28))).toBe('Jun 22 – 28');
    expect(periodLabel(new Date(2026, 5, 22), new Date(2026, 6, 5))).toBe('Jun 22 – Jul 5');
    expect(periodLabel(new Date(2026, 5, 28), new Date(2026, 5, 28))).toBe('Jun 28');
  });

  it('says the Focus period by its days, the whole week when it is this week', () => {
    const label = (
      period: FocusPeriod['period'],
      today: Date,
      firstDayOfWeek = 'monday' as const,
    ) => focusPeriodLabel(today, { period, firstDayOfWeek });
    // a Thursday
    const thursday = new Date(2026, 5, 25);
    expect(label('7days', thursday)).toBe('Jun 25 – Jul 1');
    expect(label('14days', thursday)).toBe('Jun 25 – Jul 8');
    // this week from its first day, wherever in it today is
    expect(label('week', thursday)).toBe('Jun 22 – 28');
    expect(label('week', new Date(2026, 5, 22))).toBe('Jun 22 – 28');
    expect(label('week', new Date(2026, 5, 28))).toBe('Jun 22 – 28');
    expect(focusPeriodLabel(thursday, { period: 'week', firstDayOfWeek: 'sunday' })).toBe(
      'Jun 21 – 27',
    );
  });

  it('keeps the Focus grouping off the tasks page', () => {
    expect(tasksPageSearchSchema.parse({ view: 'group', group_by: 'focus' })).toEqual({
      view: 'group',
    });
    expect(tasksPageSearchSchema.parse({ group_by: 'due' })).toEqual({ group_by: 'due' });
  });

  it('gives the Focus page a grouped list, by Focus unless it says how, or the board', () => {
    // no flat list and no status: the period decides which tasks it holds
    expect(
      focusSearchSchema.parse({ view: 'list', status: 'all', group_by: 'due', sort: 'due_date' }),
    ).toEqual({ group_by: 'due', sort: 'due_date' });
    expect(focusSearchSchema.parse({ group_by: 'focus' })).toEqual({});
    // its period is the setting's unless the URL says; the tasks page has none
    expect(resolveTasksSearch(focusTasksSearch({}), SETTINGS).focusPeriod.period).toBe('7days');
    expect(
      resolveTasksSearch(focusTasksSearch({ period: '14days' }), SETTINGS).focusPeriod.period,
    ).toBe('14days');
    expect(tasksPageSearchSchema.parse({ period: '14days' })).toEqual({});
    expect(focusSearchSchema.parse({ view: 'board' })).toEqual({ view: 'board' });
    // Group by: None is the flat list, kept in `group_by` (its `view` is the board's alone)
    expect(focusSearchSchema.parse({ group_by: 'none' })).toEqual({ group_by: 'none' });
    expect(focusTasksSearch({ group_by: 'none' })).toMatchObject({
      view: 'list',
      group_by: undefined,
    });
    expect(focusTasksSearch({ group_by: 'none', view: 'board' }).view).toBe('board');
    expect(tasksPageSearchSchema.parse({ group_by: 'none' })).toEqual({});
    expect(resolveTasksSearch(focusTasksSearch({ view: 'board' }), SETTINGS).view).toBe('board');
    expect(
      resolveTasksSearch(focusTasksSearch({ priority: ['high'] }), SETTINGS, 'focus'),
    ).toMatchObject({
      view: 'group',
      groupBy: 'focus',
      status: 'all',
      priority: ['high'],
    });
    expect(resolveTasksSearch(focusTasksSearch({ group_by: 'project' }), SETTINGS).groupBy).toBe(
      'project',
    );
  });

  it('groups by due date into buckets', () => {
    const labels = (status: 'open' | 'all') =>
      groupDefs(resolved({ group_by: 'due', status }), TODAY, []).map((def) => def.label);
    expect(labels('open')).toEqual(['Overdue', 'Today', 'This week', 'Later', 'No due date']);
    // with closed tasks shown, Earlier holds those that were due before today: Overdue is open
    // tasks only, so every task is in a group
    expect(labels('all')).toEqual([
      'Overdue',
      'Today',
      'This week',
      'Later',
      'Earlier',
      'No due date',
    ]);
    const defs = groupDefs(resolved({ group_by: 'due', status: 'all' }), TODAY, []);
    const earlier = defs.find((def) => def.label === 'Earlier')!;
    expect(earlier.filter).toEqual({ dueBefore: '2026-06-22', onlyClosed: true });
    expect(earlier.noAdd).toBe(true);
    expect(defs.find((def) => def.label === 'Overdue')!.filter).toEqual({
      dueBefore: '2026-06-22',
      excludeClosed: true,
    });
    // the Focus page holds completed tasks, so it has the group too
    const focused = resolveTasksSearch(focusTasksSearch({ group_by: 'due' }), SETTINGS, 'focus');
    expect(groupDefs(focused, TODAY, []).map((def) => def.label)).toContain('Earlier');
  });

  it('groups by priority, highest first, then synced tasks with no priority', () => {
    const defs = groupDefs(resolved({ group_by: 'priority' }), TODAY, []);
    expect(defs.map((def) => def.label)).toEqual(['High', 'Medium', 'Low', 'No priority']);
    const none = defs.find((def) => def.label === 'No priority')!;
    expect(none.filter).toEqual({ priority: TaskPriority.NONE });
    // a task added there is the user's own: it takes the default priority, never NONE
    expect(none.defaults).toEqual({});
    expect(
      groupDefs(resolved({ group_by: 'priority', priority: ['none'] }), TODAY, []).map(
        (def) => def.label,
      ),
    ).toEqual(['No priority']);
    // filtered to several: a group for each, in the groups' own order
    expect(
      groupDefs(resolved({ group_by: 'priority', priority: ['medium', 'high'] }), TODAY, []).map(
        (def) => def.label,
      ),
    ).toEqual(['High', 'Medium']);
  });
});

describe('defaultDueDate', () => {
  it('reads the setting from today', () => {
    expect(defaultDueDate('today', TODAY)).toEqual(TODAY);
    expect(defaultDueDate('tomorrow', TODAY)).toEqual(new Date(2026, 5, 23));
    // 22 Jun 2026 is a Monday: next week is a week on
    expect(defaultDueDate('nextWeek', TODAY)).toEqual(new Date(2026, 5, 29));
    expect(defaultDueDate(undefined, TODAY)).toBeNull();
  });

  it('gives no due date for "none"', () => {
    expect(defaultDueDate('none', TODAY)).toBeNull();
  });
});
