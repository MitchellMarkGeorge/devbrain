import { describe, expect, it } from 'vitest';
import type { ProjectId } from '@common/ids';
import { ProjectStatus, type AppSettings } from '@common/types';
import {
  hasProjectFilters,
  projectListInput,
  projectSearchSchema,
  projectsSearchSchema,
  projectTasksSearch,
  resolveProjectsSearch,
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
    });
  });

  it('gives each sort its own natural order', () => {
    expect(resolveProjectsSearch({ sort: 'updated_at' }).dir).toBe('desc');
    expect(resolveProjectsSearch({ sort: 'updated_at', dir: 'asc' }).dir).toBe('asc');
  });

  it('counts only a status or source in the URL as a filter', () => {
    expect(hasProjectFilters({ view: 'card', sort: 'status' })).toBe(false);
    expect(hasProjectFilters({ status: 'all' })).toBe(true);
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
  const withView = (defaultView: 'list' | 'focus') =>
    ({ tasks: { defaultView } }) as Pick<AppSettings, 'tasks'>;
  const LIST = withView('list');
  const FOCUS = withView('focus');

  it('reads the tab and the Tasks tab’s params, without a project of its own', () => {
    expect(
      projectSearchSchema.parse({ tab: 'tasks', view: 'board', project: 'prj_2', status: 'open' }),
    ).toEqual({ tab: 'tasks', view: 'board', status: 'open' });
    expect(projectSearchSchema.parse({ tab: 'settings' })).toEqual({});
  });

  it('fixes the Tasks tab’s project, and groups by status instead of project', () => {
    expect(projectTasksSearch({ tab: 'tasks', view: 'group' }, id, LIST)).toEqual({
      view: 'group',
      group_by: 'status',
      project: [id],
    });
    expect(projectTasksSearch({ group_by: 'project' }, id, LIST).group_by).toBe('status');
    expect(projectTasksSearch({ group_by: 'priority' }, id, LIST).group_by).toBe('priority');
  });

  it('groups the Tasks tab by Focus when that is the default view and the URL names none', () => {
    expect(projectTasksSearch({ tab: 'tasks' }, id, FOCUS).group_by).toBe('focus');
    expect(projectTasksSearch({ tab: 'tasks' }, id, LIST).group_by).toBe('status');
    // a view in the URL: the tab's own grouping, as before
    expect(projectTasksSearch({ view: 'group' }, id, FOCUS).group_by).toBe('status');
    expect(projectTasksSearch({ group_by: 'project' }, id, FOCUS).group_by).toBe('status');
    expect(projectTasksSearch({ group_by: 'due' }, id, FOCUS).group_by).toBe('due');
  });
});
