import { describe, expect, it } from 'vitest';
import type { ProjectId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import { leavesView } from '@renderer/features/tasks/lib/leaves-view';
import type { ResolvedTasksSearch } from '@renderer/features/tasks/api/search';

// Whether a change takes a task out of the view it was made in: then it says so, with Undo.

const view = (over: Partial<ResolvedTasksSearch> = {}) =>
  ({
    view: 'list',
    groupBy: 'project',
    sort: 'due_date',
    dir: 'asc',
    status: 'open',
    statuses: [],
    priority: [],
    project: [],
    due: undefined,
    source: undefined,
    scheduled: undefined,
    focusPeriod: { period: 'week', firstDayOfWeek: 1 },
    sheet: undefined,
    ...over,
  }) as ResolvedTasksSearch;

const BILLING = 'prj_billing' as ProjectId;

describe('leavesView', () => {
  it('a task closed out of Open or Upcoming, or reopened on Completed', () => {
    expect(leavesView(view(), { status: TaskStatus.COMPLETED })).toBe(true);
    expect(leavesView(view({ status: 'upcoming' }), { status: TaskStatus.CANCELLED })).toBe(true);
    expect(leavesView(view(), { status: TaskStatus.IN_PROGRESS })).toBe(false);
    expect(leavesView(view({ status: 'completed' }), { status: TaskStatus.NOT_STARTED })).toBe(
      true,
    );
    expect(leavesView(view({ status: 'all' }), { status: TaskStatus.COMPLETED })).toBe(false);
  });

  it('on Focus, a closed task folds into Completed', () => {
    expect(
      leavesView(view({ scope: 'focus', status: 'all' }), { status: TaskStatus.COMPLETED }),
    ).toBe(true);
  });

  it('a status, priority or project outside the filters', () => {
    expect(
      leavesView(view({ statuses: ['in_progress'] }), { status: TaskStatus.NOT_STARTED }),
    ).toBe(true);
    expect(leavesView(view({ priority: ['high'] }), { priority: TaskPriority.LOW })).toBe(true);
    expect(leavesView(view({ priority: ['high'] }), { priority: TaskPriority.HIGH })).toBe(false);
    expect(leavesView(view({ project: [BILLING] }), { projectId: null })).toBe(true);
    expect(leavesView(view({ project: ['none'] }), { projectId: null })).toBe(false);
  });

  it("a project other than the one a project's Tasks tab is fixed to", () => {
    expect(leavesView(view({ status: 'all' }), { projectId: null }, BILLING)).toBe(true);
    expect(leavesView(view({ status: 'all' }), { projectId: BILLING }, BILLING)).toBe(false);
  });

  it('never a due date: whether it stays depends on the day', () => {
    expect(leavesView(view(), { dueDate: null })).toBe(false);
  });
});
