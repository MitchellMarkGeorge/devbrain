import { describe, expect, it } from 'vitest';
import type { ProjectId } from '@common/ids';
import { ProjectStatus } from '@common/types';
import {
  hasProjectFilters,
  projectListInput,
  projectSearchSchema,
  projectsSearchSchema,
  projectTasksSearch,
  resolveProjectsSearch,
  isGroupedProjects,
} from '@renderer/features/projects/api/search';

// The projects pages' search params: parsed per field, every bad value dropped on its own, and
// missing ones filled with their defaults at render.

describe('projectsSearchSchema', () => {
  it('reads every param', () => {
    expect(
      projectsSearchSchema.parse({
        view: 'card',
        status: 'on_hold',
        sort: 'updated_at',
        dir: 'asc',
        source: 'external',
      }),
    ).toEqual({
      view: 'card',
      status: 'on_hold',
      sort: 'updated_at',
      dir: 'asc',
      source: 'external',
    });
  });

  it('drops a bad value on its own, keeping the rest', () => {
    expect(projectsSearchSchema.parse({ view: 'board', status: 'all', sort: 7 })).toEqual({
      status: 'all',
    });
  });
});

describe('resolveProjectsSearch', () => {
  it('fills the defaults: list, Active, by due date soonest first', () => {
    expect(resolveProjectsSearch({})).toEqual({
      view: 'list',
      status: 'active',
      sort: 'due_date',
      dir: 'asc',
      source: undefined,
      due: undefined,
      groupBy: 'status',
    });
  });

  it('groups only All’s list, unless Group by is None', () => {
    expect(isGroupedProjects(resolveProjectsSearch({ status: 'all' }))).toBe(true);
    expect(isGroupedProjects(resolveProjectsSearch({ status: 'all', group_by: 'none' }))).toBe(
      false,
    );
    expect(isGroupedProjects(resolveProjectsSearch({ status: 'all', view: 'card' }))).toBe(false);
    expect(isGroupedProjects(resolveProjectsSearch({}))).toBe(false);
  });

  it('gives each sort its own natural order', () => {
    expect(resolveProjectsSearch({ sort: 'updated_at' }).dir).toBe('desc');
    expect(resolveProjectsSearch({ sort: 'updated_at', dir: 'asc' }).dir).toBe('asc');
  });

  it('counts only a source or due date in the URL as a filter, not the view', () => {
    expect(hasProjectFilters({ view: 'card', sort: 'status' })).toBe(false);
    expect(hasProjectFilters({ status: 'all' })).toBe(false);
    expect(hasProjectFilters({ source: 'local' })).toBe(true);
    expect(hasProjectFilters({ due: 'overdue' })).toBe(true);
  });
});

// the day the Due filter is on, part way through it
const TODAY = new Date(2026, 5, 22, 15, 30);

describe('projectListInput', () => {
  it('maps Due to the days it covers, today among them', () => {
    const due = (value: 'overdue' | 'week' | 'month' | 'none') =>
      projectListInput(resolveProjectsSearch({ status: 'all', due: value }), TODAY).filter;
    // days, compared strictly: before today, and not completed
    expect(due('overdue')).toEqual({ dueBefore: '2026-06-22', excludeCompleted: true });
    expect(due('week')).toEqual({ dueAfter: '2026-06-21', dueBefore: '2026-06-29' });
    expect(due('month')).toEqual({ dueAfter: '2026-06-21', dueBefore: '2026-07-22' });
    expect(due('none')).toEqual({ noDueDate: true });
  });

  it('maps the status filter and the sort to what projects.list takes', () => {
    expect(projectListInput(resolveProjectsSearch({}), TODAY)).toEqual({
      filter: { status: ProjectStatus.ACTIVE },
      sort: { sortBy: 'dueDate', direction: 'asc' },
      limit: 100,
    });
    expect(
      projectListInput(
        resolveProjectsSearch({ status: 'all', source: 'local', sort: 'status' }),
        TODAY,
      ),
    ).toEqual({
      filter: { origin: 'local' },
      sort: { sortBy: 'status', direction: 'asc' },
      limit: 100,
    });
  });
});

describe('the project page’s params', () => {
  const id = 'prj_1' as ProjectId;

  it('reads the tab and the Tasks tab’s params, without a project of its own', () => {
    expect(
      projectSearchSchema.parse({ tab: 'tasks', view: 'board', project: 'prj_2', status: 'open' }),
    ).toEqual({ tab: 'tasks', view: 'board', status: 'open' });
    expect(projectSearchSchema.parse({ tab: 'settings' })).toEqual({});
  });

  it('fixes the Tasks tab’s project, and groups by status instead of project', () => {
    expect(projectTasksSearch({ tab: 'tasks', view: 'group' }, id)).toEqual({
      view: 'group',
      status: 'all',
      group_by: 'status',
      project: [id],
    });
    // every task by default, as the tab has no views; the URL's status still holds
    expect(projectTasksSearch({ status: 'open' }, id).status).toBe('open');
    expect(projectTasksSearch({ group_by: 'project' }, id).group_by).toBe('status');
    expect(projectTasksSearch({ group_by: 'priority' }, id).group_by).toBe('priority');
    // Focus has a page of its own: the tab doesn't group by it
    expect(projectSearchSchema.parse({ tab: 'tasks', group_by: 'focus' })).toEqual({
      tab: 'tasks',
    });
  });
});
