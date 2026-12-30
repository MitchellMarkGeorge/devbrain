import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId, type NoteId } from '@common/ids';
import {
  createProject,
  deleteProject,
  getProject,
  getProjectStats,
  getProjectsByIds,
  listProjects,
  updateProject,
  updateProjectStatus,
} from '../../projects';
import type { Change } from '../../scope';
import { listMentions } from '../../mentions';
import { search } from '../../search';
import { createSubtask, createTask, getTask, listTasks } from '../../tasks';
import type { TaskFilterOptions } from '../../tasks/types';
import { ArchiveService, type ArchiveChange } from '../../archive/service';
import { NoteService } from '../../notes/service';
import { type DateString, ProjectStatus, TaskPriority, TaskStatus } from '@common/types';
import { AlreadyArchivedError, NotArchivedError, NotFoundError } from '../../shared/errors';
import { createDb, MIGRATIONS_PATH, testScope } from '../utils';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { runMigrations } from '@main/db/migrate';
import { InvalidCursorError } from '../../shared/pagination';
import { tasks as tasksSchema } from '@main/db/schema/tasks';
import { notes as notesSchema } from '@main/db/schema/notes';
import { projects as projectsSchema } from '@main/db/schema/projects';
import { eq, sql } from 'drizzle-orm';
import { toDateString } from '@common/dates';

const TOMORROW = new Date(Date.now() + 86_400_000);
const TOMORROW_DAY = toDateString(TOMORROW);
const YESTERDAY = new Date(Date.now() - 86_400_000);
const YESTERDAY_DAY = toDateString(YESTERDAY);
const NEXT_WEEK = new Date(Date.now() + 7 * 86_400_000);
const NEXT_WEEK_DAY = toDateString(NEXT_WEEK);

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;
let archive: ArchiveService;
let notesService: NoteService;
let workspacePath: string;

beforeEach(async () => {
  db = createDb();
  scope = testScope(db);
  archive = new ArchiveService(db);
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-projects-service-'));
  notesService = new NoteService(db, workspacePath);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('projects — createProject', () => {
  it('creates a project and returns it with an assigned id', async () => {
    const project = createProject(scope, { title: 'My Project', dueDate: TOMORROW_DAY });
    expect(project.id).toBeTruthy();
    expect(project.title).toBe('My Project');
  });

  it('defaults status to NOT_STARTED', async () => {
    const project = createProject(scope, { title: 'New', dueDate: TOMORROW_DAY });
    expect(project.status).toBe(ProjectStatus.NOT_STARTED);
  });

  it('accepts an explicit status override', async () => {
    const project = createProject(scope, {
      title: 'Active',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.ACTIVE,
    });
    expect(project.status).toBe(ProjectStatus.ACTIVE);
  });

  it('sets completedAt when created with COMPLETED status', async () => {
    const before = new Date();
    const project = createProject(scope, {
      title: 'Done from the start',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.COMPLETED,
    });
    const after = new Date();
    expect(project.completedAt).not.toBeNull();
    expect(project.completedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(project.completedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('leaves completedAt null for non-COMPLETED statuses', async () => {
    const notStarted = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const active = createProject(scope, {
      title: 'B',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.ACTIVE,
    });
    const onHold = createProject(scope, {
      title: 'C',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.ON_HOLD,
    });
    expect(notStarted.completedAt).toBeNull();
    expect(active.completedAt).toBeNull();
    expect(onHold.completedAt).toBeNull();
  });

  it('stores the provided description', async () => {
    const project = createProject(scope, {
      title: 'With desc',
      dueDate: TOMORROW_DAY,
      description: 'A great project',
    });
    expect(project.description).toBe('A great project');
  });

  it('sets description to null when not provided', async () => {
    const project = createProject(scope, { title: 'No desc', dueDate: TOMORROW_DAY });
    expect(project.description).toBeNull();
  });

  it('stores the provided startDate', async () => {
    const project = createProject(scope, {
      title: 'With start',
      dueDate: TOMORROW_DAY,
      startDate: YESTERDAY_DAY,
    });
    expect(project.startDate).not.toBeNull();
    expect(project.startDate).toBe(YESTERDAY_DAY);
  });

  it('sets startDate to null when not provided', async () => {
    const project = createProject(scope, { title: 'No start', dueDate: TOMORROW_DAY });
    expect(project.startDate).toBeNull();
  });

  it('stores the provided color', async () => {
    const project = createProject(scope, {
      title: 'Colorful',
      dueDate: TOMORROW_DAY,
      color: '#ff0000',
    });
    expect(project.color).toBe('#ff0000');
  });

  it('stores the provided dueDate', async () => {
    const project = createProject(scope, { title: 'Due soon', dueDate: NEXT_WEEK_DAY });
    expect(project.dueDate).toBe(NEXT_WEEK_DAY);
  });
});

describe('projects — getProject', () => {
  it('returns the project for a valid id', async () => {
    const created = createProject(scope, { title: 'Find me', dueDate: TOMORROW_DAY });
    const found = getProject(db, created.id);
    expect(found.id).toBe(created.id);
    expect(found.title).toBe('Find me');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => getProject(db, generateId('project'))).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an archived project', async () => {
    const project = createProject(scope, { title: 'Will be archived', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    expect(() => getProject(db, project.id)).toThrow(NotFoundError);
  });
});

describe('projects — getProjectsByIds', () => {
  it('returns all projects matching the provided ids', async () => {
    const a = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const b = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });
    createProject(scope, { title: 'C', dueDate: TOMORROW_DAY }); // not requested
    const result = getProjectsByIds(db, [a.id, b.id]);
    expect(result).toHaveLength(2);
    const ids = result.map((p) => p.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it('returns an empty array when none of the ids match', async () => {
    const result = getProjectsByIds(db, [generateId('project'), generateId('project')]);
    expect(result).toHaveLength(0);
  });

  it('excludes archived projects even when their id is requested', async () => {
    const project = createProject(scope, { title: 'Archived', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    const result = getProjectsByIds(db, [project.id]);
    expect(result).toHaveLength(0);
  });
});

describe('projects — updateProject', () => {
  it('updates the title', async () => {
    const project = createProject(scope, { title: 'Old title', dueDate: TOMORROW_DAY });
    const updated = updateProject(scope, project.id, { title: 'New title' });
    expect(updated.title).toBe('New title');
  });

  it('updates the description', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const updated = updateProject(scope, project.id, { description: 'Added description' });
    expect(updated.description).toBe('Added description');
  });

  it('updates the dueDate', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const updated = updateProject(scope, project.id, { dueDate: NEXT_WEEK_DAY });
    expect(updated.dueDate).toBe(NEXT_WEEK_DAY);
  });

  it('updates the startDate', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const updated = updateProject(scope, project.id, { startDate: YESTERDAY_DAY });
    expect(updated.startDate).toBe(YESTERDAY_DAY);
  });

  it('updates the color', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const updated = updateProject(scope, project.id, { color: '#00ff00' });
    expect(updated.color).toBe('#00ff00');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => updateProject(scope, generateId('project'), { title: 'Ghost' })).toThrow(
      NotFoundError,
    );
  });

  it('persists only the fields that were passed', async () => {
    const project = createProject(scope, {
      title: 'Original',
      dueDate: TOMORROW_DAY,
      description: 'Original desc',
    });
    const updated = updateProject(scope, project.id, { title: 'Changed' });
    expect(updated.description).toBe('Original desc');
    expect(updated.dueDate).toBe(TOMORROW_DAY);
  });
});

describe('projects — updateProjectStatus', () => {
  it('throws NotFoundError for an unknown id', async () => {
    expect(() =>
      updateProjectStatus(scope, generateId('project'), ProjectStatus.COMPLETED),
    ).toThrow(NotFoundError);
  });

  it('updates the project status', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const updated = updateProjectStatus(scope, project.id, ProjectStatus.ACTIVE);
    expect(updated.status).toBe(ProjectStatus.ACTIVE);
  });

  it('sets completedAt when transitioning to COMPLETED', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const before = new Date();
    const updated = updateProjectStatus(scope, project.id, ProjectStatus.COMPLETED);
    const after = new Date();
    expect(updated.completedAt).not.toBeNull();
    expect(updated.completedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(updated.completedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('keeps the time a project was completed when it is set to COMPLETED again', () => {
    const project = createProject(scope, { title: 'Project' });
    const first = updateProjectStatus(scope, project.id, ProjectStatus.COMPLETED);
    const longAgo = new Date('2026-01-05T10:00:00.000Z');
    db.update(projectsSchema)
      .set({ completedAt: longAgo })
      .where(eq(projectsSchema.id, first.id))
      .run();

    expect(updateProjectStatus(scope, project.id, ProjectStatus.COMPLETED).completedAt).toEqual(
      longAgo,
    );
  });

  it('clears completedAt when transitioning away from COMPLETED', async () => {
    const project = createProject(scope, {
      title: 'Project',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.COMPLETED,
    });
    expect(project.completedAt).not.toBeNull();
    const updated = updateProjectStatus(scope, project.id, ProjectStatus.ACTIVE);
    expect(updated.completedAt).toBeNull();
  });

  it('completedAt stays null when transitioning between non-COMPLETED statuses', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const updated = updateProjectStatus(scope, project.id, ProjectStatus.ON_HOLD);
    expect(updated.completedAt).toBeNull();
  });

  it('transitioning through all non-COMPLETED statuses leaves completedAt null', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    updateProjectStatus(scope, project.id, ProjectStatus.ACTIVE);
    const onHold = updateProjectStatus(scope, project.id, ProjectStatus.ON_HOLD);
    expect(onHold.completedAt).toBeNull();
  });
});

describe('projects — listProjects', () => {
  it('returns all non-archived projects by default', async () => {
    const a = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const b = createProject(scope, {
      title: 'B',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.ACTIVE,
    });
    const archived = createProject(scope, { title: 'Archived', dueDate: TOMORROW_DAY });
    archive.archiveProject(archived.id);

    const result = listProjects(db).items;
    const ids = result.map((p) => p.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
    expect(ids).not.toContain(archived.id);
  });

  it('filter.status returns only projects with that status', async () => {
    createProject(scope, { title: 'Not started', dueDate: TOMORROW_DAY });
    const active = createProject(scope, {
      title: 'Active',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.ACTIVE,
    });
    const result = listProjects(db, { status: ProjectStatus.ACTIVE }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(active.id);
  });

  it('filter.withTasks returns only projects with a task matching that task filter', () => {
    const open = createProject(scope, { title: 'Open work', dueDate: TOMORROW_DAY });
    const done = createProject(scope, { title: 'Done work', dueDate: TOMORROW_DAY });
    createProject(scope, { title: 'Empty', dueDate: TOMORROW_DAY });
    createTask(scope, { title: 'Open', projectId: open.id, status: TaskStatus.IN_PROGRESS });
    createTask(scope, { title: 'Done', projectId: done.id, status: TaskStatus.COMPLETED });
    const trashed = createTask(scope, { title: 'Trashed', projectId: done.id });
    archive.archiveTask(trashed.id);
    createTask(scope, { title: 'No project' });

    const titles = (withTasks: TaskFilterOptions) =>
      listProjects(db, { withTasks })
        .items.map((p) => p.title)
        .sort();
    expect(titles({})).toEqual(['Done work', 'Open work']);
    expect(titles({ excludeClosed: true })).toEqual(['Open work']);
    expect(titles({ status: TaskStatus.COMPLETED })).toEqual(['Done work']);
    expect(titles({ projectId: [open.id] })).toEqual(['Open work']);
    expect(titles({ projectId: open.id })).toEqual(['Open work']);
  });

  it('filter.dueBefore returns projects due strictly before the date', async () => {
    const early = createProject(scope, { title: 'Early', dueDate: YESTERDAY_DAY });
    createProject(scope, { title: 'Late', dueDate: NEXT_WEEK_DAY });
    const result = listProjects(db, { dueBefore: TOMORROW_DAY }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(early.id);
  });

  it('filter.dueAfter returns projects due strictly after the date', async () => {
    const late = createProject(scope, { title: 'Late', dueDate: NEXT_WEEK_DAY });
    createProject(scope, { title: 'Early', dueDate: YESTERDAY_DAY });
    const result = listProjects(db, { dueAfter: TOMORROW_DAY }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(late.id);
  });

  it('filter.noDueDate returns only the projects with no due date', async () => {
    const undated = createProject(scope, { title: 'Undated' });
    createProject(scope, { title: 'Dated', dueDate: NEXT_WEEK_DAY });
    const result = listProjects(db, { noDueDate: true }).items;
    expect(result.map((p) => p.id)).toEqual([undated.id]);
  });

  it('filter.dueOn returns projects due on that calendar day', async () => {
    const today = toDateString(new Date());
    const onDay = createProject(scope, { title: 'Today', dueDate: today });
    createProject(scope, { title: 'Yesterday', dueDate: YESTERDAY_DAY });
    const result = listProjects(db, { dueOn: today }).items;
    const ids = result.map((p) => p.id);
    expect(ids).toContain(onDay.id);
  });

  it('filter.dueOn does not include projects from the adjacent days', async () => {
    const today = toDateString(new Date());
    createProject(scope, { title: 'Yesterday', dueDate: YESTERDAY_DAY });
    createProject(scope, { title: 'Tomorrow', dueDate: TOMORROW_DAY });
    const result = listProjects(db, { dueOn: today }).items;
    expect(result).toHaveLength(0);
  });

  it('sort=dueDate orders by dueDate descending by default', async () => {
    const early = createProject(scope, { title: 'Early', dueDate: YESTERDAY_DAY });
    const late = createProject(scope, { title: 'Late', dueDate: NEXT_WEEK_DAY });
    const result = listProjects(db, {}, { sortBy: 'dueDate' }).items;
    expect(result[0].id).toBe(late.id);
    expect(result[result.length - 1].id).toBe(early.id);
  });

  it('sort=status orders by status descending by default', async () => {
    const completed = createProject(scope, {
      title: 'Completed',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.COMPLETED,
    });
    const active = createProject(scope, {
      title: 'Active',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.ACTIVE,
    });
    const notStarted = createProject(scope, {
      title: 'Not started',
      dueDate: TOMORROW_DAY,
    });
    const result = listProjects(db, {}, { sortBy: 'status' }).items;
    expect(result[0].id).toBe(completed.id);
    expect(result[1].id).toBe(active.id);
    expect(result[2].id).toBe(notStarted.id);
  });

  it('sort=updatedAt orders by updatedAt descending', async () => {
    const a = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const b = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });
    // inserts take updatedAt from SQLite's unixepoch() (whole seconds) and updates from new Date()
    // (ms), so an update landing on the same second's .000 ties with B; move the clock ahead to break it
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 });
    try {
      updateProject(scope, a.id, { title: 'A updated' });
    } finally {
      vi.useRealTimers();
    }
    const result = listProjects(db, {}, { sortBy: 'updatedAt' }).items;
    const ids = result.map((p) => p.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
  });

  it('direction=asc reverses the sort order', async () => {
    const early = createProject(scope, { title: 'Early', dueDate: YESTERDAY_DAY });
    const late = createProject(scope, { title: 'Late', dueDate: NEXT_WEEK_DAY });
    const result = listProjects(db, {}, { sortBy: 'dueDate', direction: 'asc' }).items;
    expect(result[0].id).toBe(early.id);
    expect(result[result.length - 1].id).toBe(late.id);
  });

  it('excludes archived projects regardless of filter', async () => {
    const project = createProject(scope, {
      title: 'Will archive',
      dueDate: TOMORROW_DAY,
      status: ProjectStatus.ACTIVE,
    });
    archive.archiveProject(project.id);
    const result = listProjects(db, { status: ProjectStatus.ACTIVE }).items;
    expect(result.map((p) => p.id)).not.toContain(project.id);
  });

  it('combines filter and sort correctly', async () => {
    const earlyActive = createProject(scope, {
      title: 'Early active',
      dueDate: YESTERDAY_DAY,
      status: ProjectStatus.ACTIVE,
    });
    const lateActive = createProject(scope, {
      title: 'Late active',
      dueDate: NEXT_WEEK_DAY,
      status: ProjectStatus.ACTIVE,
    });
    createProject(scope, { title: 'Not started', dueDate: TOMORROW_DAY });

    const result = listProjects(
      db,
      { status: ProjectStatus.ACTIVE },
      { sortBy: 'dueDate', direction: 'asc' },
    ).items;
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(earlyActive.id);
    expect(result[1].id).toBe(lateActive.id);
  });
});

describe('projects — getProjectStats', () => {
  it('throws NotFoundError for an unknown project id', async () => {
    expect(() => getProjectStats(db, generateId('project'))).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an archived project', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    expect(() => getProjectStats(db, project.id)).toThrow(NotFoundError);
  });

  it('counts tasks grouped by status', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    createTask(scope, {
      title: 'Task 1',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
      status: TaskStatus.NOT_STARTED,
    });
    createTask(scope, {
      title: 'Task 2',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'Task 3',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
      status: TaskStatus.COMPLETED,
    });

    const stats = getProjectStats(db, project.id);
    expect(stats.numOfNotStarted).toBe(1);
    expect(stats.numOfInProgress).toBe(1);
    expect(stats.numOfCompleted).toBe(1);
  });

  it('counts overdue tasks (non-completed tasks past their due date)', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    createTask(scope, {
      title: 'Overdue not started',
      dueDate: YESTERDAY_DAY,
      projectId: project.id,
      status: TaskStatus.NOT_STARTED,
    });
    createTask(scope, {
      title: 'Overdue in progress',
      dueDate: YESTERDAY_DAY,
      projectId: project.id,
      status: TaskStatus.IN_PROGRESS,
    });
    // completed past due date should NOT be counted as overdue
    createTask(scope, {
      title: 'Completed past due',
      dueDate: YESTERDAY_DAY,
      projectId: project.id,
      status: TaskStatus.COMPLETED,
    });
    // future due date should NOT be counted as overdue
    createTask(scope, {
      title: 'Future task',
      dueDate: NEXT_WEEK_DAY,
      projectId: project.id,
      status: TaskStatus.NOT_STARTED,
    });

    const stats = getProjectStats(db, project.id);
    expect(stats.numOfOverdue).toBe(2);
  });

  it('does not count a task due today as overdue, as the tasks list does not', () => {
    const project = createProject(scope, { title: 'Project' });
    const today = toDateString(new Date());
    createTask(scope, { title: 'Due today', dueDate: today, projectId: project.id });
    createTask(scope, { title: 'Due yesterday', dueDate: YESTERDAY_DAY, projectId: project.id });

    expect(getProjectStats(db, project.id).numOfOverdue).toBe(1);
    expect(listProjects(db).items[0].stats.numOfOverdue).toBe(1);
    // the same task the tasks list's Overdue filter finds
    const overdue = listTasks(db, {
      projectId: project.id,
      dueBefore: today,
      excludeClosed: true,
    });
    expect(overdue.items.map((task) => task.title)).toEqual(['Due yesterday']);
  });

  it('does not count tasks from other projects', async () => {
    const projectA = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const projectB = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });

    createTask(scope, {
      title: 'Task for B',
      dueDate: TOMORROW_DAY,
      projectId: projectB.id,
      status: TaskStatus.IN_PROGRESS,
    });

    const stats = getProjectStats(db, projectA.id);
    expect(stats.numOfInProgress).toBe(0);
    expect(stats.totalTasks).toBe(0);
  });

  it('excludes archived tasks from all counts', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const task = createTask(scope, {
      title: 'Will be archived',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveTask(task.id);

    const stats = getProjectStats(db, project.id);
    expect(stats.numOfInProgress).toBe(0);
    expect(stats.totalTasks).toBe(0);
  });

  it('totalTasks reflects the count of non-archived tasks in the project', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    createTask(scope, {
      title: 'Task 1',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    createTask(scope, { title: 'Task 2', dueDate: TOMORROW_DAY, projectId: project.id });
    const t3 = createTask(scope, {
      title: 'Task 3',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    archive.archiveTask(t3.id);
    // unrelated task
    createTask(scope, { title: 'Unrelated', dueDate: TOMORROW_DAY });

    const stats = getProjectStats(db, project.id);
    expect(stats.totalTasks).toBe(2);
  });

  it('counts cancelled tasks separately and leaves them out of totalTasks and overdue', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const create = (title: string, status: TaskStatus) =>
      createTask(scope, { title, dueDate: YESTERDAY_DAY, projectId: project.id, status });
    create('Not started', TaskStatus.NOT_STARTED);
    create('In progress', TaskStatus.IN_PROGRESS);
    create('Completed 1', TaskStatus.COMPLETED);
    create('Completed 2', TaskStatus.COMPLETED);
    create('Cancelled 1', TaskStatus.CANCELLED);
    create('Cancelled 2', TaskStatus.CANCELLED);
    create('Cancelled 3', TaskStatus.CANCELLED);

    const stats = getProjectStats(db, project.id);
    expect(stats).toEqual({
      numOfNotStarted: 1,
      numOfInProgress: 1,
      numOfCompleted: 2,
      numOfCancelled: 3,
      // only the open tasks past their due date
      numOfOverdue: 2,
      totalTasks: 4,
    });
  });
});

describe('ArchiveService — archiveProject', () => {
  it('sets archivedAt to a recent timestamp', async () => {
    const project = createProject(scope, { title: 'To archive', dueDate: TOMORROW_DAY });
    const before = new Date();
    const archived = archive.archiveProject(project.id);
    const after = new Date();
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.archivedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(archived.archivedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('returns the updated project row', async () => {
    const project = createProject(scope, { title: 'Archivable', dueDate: TOMORROW_DAY });
    const result = archive.archiveProject(project.id);
    expect(result.id).toBe(project.id);
    expect(result.title).toBe('Archivable');
  });

  it('archived project is no longer returned by getProject', async () => {
    const project = createProject(scope, { title: 'Gone', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    expect(() => getProject(db, project.id)).toThrow(NotFoundError);
  });

  it('archived project is excluded from listProjects', async () => {
    const project = createProject(scope, { title: 'Gone', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    const result = listProjects(db).items;
    expect(result.map((p) => p.id)).not.toContain(project.id);
  });

  it('archives all tasks belonging to the project', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const t1 = createTask(scope, {
      title: 'Task 1',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const t2 = createTask(scope, {
      title: 'Task 2',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    archive.archiveProject(project.id);
    expect(() => getTask(db, t1.id)).toThrow(NotFoundError);
    expect(() => getTask(db, t2.id)).toThrow(NotFoundError);
  });

  it('archives subtasks of tasks belonging to the project', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    archive.archiveProject(project.id);
    expect(() => getTask(db, sub.id)).toThrow(NotFoundError);
  });

  it('does not archive tasks belonging to a different project', async () => {
    const projectA = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const projectB = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const taskInB = createTask(scope, {
      title: 'Task in B',
      dueDate: TOMORROW_DAY,
      projectId: projectB.id,
    });
    archive.archiveProject(projectA.id);
    expect(getTask(db, taskInB.id)).toMatchObject({ id: taskInB.id });
  });

  it('leaves tasks and notes already in the trash with the time they were trashed', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const task = createTask(scope, {
      title: 'Pre-archived',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const note = await notesService.createNote({ projectId: project.id });
    archive.archiveTask(task.id);
    archive.archiveNote(note.id);
    const { tasks: tasksTable } = await import('@main/db/schema/tasks');
    const { notes: notesTable } = await import('@main/db/schema/notes');
    const { eq: drizzleEq } = await import('drizzle-orm');
    const taskTrashedAt = () =>
      db.select().from(tasksTable).where(drizzleEq(tasksTable.id, task.id)).get()!.archivedAt;
    const noteTrashedAt = () =>
      db.select().from(notesTable).where(drizzleEq(notesTable.id, note.id)).get()!.archivedAt;
    const before = { task: taskTrashedAt(), note: noteTrashedAt() };
    const changes: ArchiveChange[] = [];
    archive.onChange((change) => changes.push(change));

    await new Promise((resolve) => setTimeout(resolve, 5));
    archive.archiveProject(project.id);

    expect(taskTrashedAt()).toEqual(before.task);
    expect(noteTrashedAt()).toEqual(before.note);
    expect(changes).toEqual([
      { type: 'archived', projectIds: [project.id], taskIds: [], noteIds: [] },
    ]);
  });

  it('archives notes directly owned by the project', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const note = await notesService.createNote({ projectId: project.id });
    archive.archiveProject(project.id);
    expect(() => notesService.getById(note.id)).toThrow(NotFoundError);
  });

  it("archives notes linked to the project's tasks", async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const taskNote = await notesService.createNote({ linkedTaskId: task.id });
    archive.archiveProject(project.id);
    expect(() => notesService.getById(taskNote.id)).toThrow(NotFoundError);
  });

  it("archives notes linked to a subtask of one of the project's tasks", async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const subNote = await notesService.createNote({ linkedTaskId: sub.id });
    archive.archiveProject(project.id);
    expect(() => notesService.getById(subNote.id)).toThrow(NotFoundError);
  });

  it('does not archive notes belonging to a different project', async () => {
    const projectA = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const projectB = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const noteInB = await notesService.createNote({ projectId: projectB.id });
    archive.archiveProject(projectA.id);
    expect(notesService.getById(noteInB.id)).toMatchObject({ id: noteInB.id });
  });

  it('does not archive notes linked to a task in a different project', async () => {
    const projectA = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const projectB = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const taskInB = createTask(scope, {
      title: 'Task in B',
      dueDate: TOMORROW_DAY,
      projectId: projectB.id,
    });
    const noteInB = await notesService.createNote({ linkedTaskId: taskInB.id });
    archive.archiveProject(projectA.id);
    expect(notesService.getById(noteInB.id)).toMatchObject({ id: noteInB.id });
  });

  it('does not archive unrelated notes (no project, no linked task)', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const unrelated = await notesService.createNote({ title: 'Unrelated' });
    archive.archiveProject(project.id);
    expect(notesService.getById(unrelated.id)).toMatchObject({ id: unrelated.id });
  });

  it('throws NotFoundError for an unknown project id', async () => {
    expect(() => archive.archiveProject(generateId('project'))).toThrow(NotFoundError);
  });

  it('throws AlreadyArchivedError when the project is already archived', async () => {
    const project = createProject(scope, { title: 'Archive me once', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    expect(() => archive.archiveProject(project.id)).toThrow(AlreadyArchivedError);
  });
});

describe('ArchiveService — restoreProject', () => {
  it('clears archivedAt on the project', async () => {
    const project = createProject(scope, { title: 'Restore me', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    const restored = archive.restoreProject(project.id);
    expect(restored.archivedAt).toBeNull();
  });

  it('returns the updated project row', async () => {
    const project = createProject(scope, { title: 'Restore me', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    const result = archive.restoreProject(project.id);
    expect(result.id).toBe(project.id);
    expect(result.title).toBe('Restore me');
  });

  it('restored project is visible via getProject', async () => {
    const project = createProject(scope, { title: 'Restored', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);
    const found = getProject(db, project.id);
    expect(found.id).toBe(project.id);
  });

  it('restored project appears in listProjects', async () => {
    const project = createProject(scope, { title: 'Restored', dueDate: TOMORROW_DAY });
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);
    const result = listProjects(db).items;
    expect(result.map((p) => p.id)).toContain(project.id);
  });

  it('restores all tasks that were archived with the project', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const t1 = createTask(scope, {
      title: 'Task 1',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const t2 = createTask(scope, {
      title: 'Task 2',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);
    expect(getTask(db, t1.id)).toMatchObject({ id: t1.id });
    expect(getTask(db, t2.id)).toMatchObject({ id: t2.id });
  });

  it('restored tasks appear in listTasks', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);
    const result = listTasks(db, { status: TaskStatus.IN_PROGRESS }).items;
    expect(result.map((t) => t.id)).toContain(task.id);
  });

  it('leaves a task trashed on its own before the project in the trash', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const independentlyArchived = createTask(scope, {
      title: 'Archived independently',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const projectTask = createTask(scope, {
      title: 'Archived with project',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });

    // archive one task independently, a minute before archiving the project
    archive.archiveTask(independentlyArchived.id);
    db.update(tasksSchema)
      .set({ archivedAt: new Date(Date.now() - 60_000) })
      .where(eq(tasksSchema.id, independentlyArchived.id))
      .run();
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);

    expect(getTask(db, projectTask.id).archivedAt).toBeNull();
    // only what went to the trash with the project comes back
    expect(
      getTask(db, independentlyArchived.id, { includeArchived: true }).archivedAt,
    ).not.toBeNull();
  });

  it('leaves a note trashed on its own before the project in the trash', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const earlier = await notesService.createNote({ projectId: project.id });
    const withProject = await notesService.createNote({ projectId: project.id });
    archive.archiveNote(earlier.id);
    db.update(notesSchema)
      .set({ archivedAt: new Date(Date.now() - 60_000) })
      .where(eq(notesSchema.id, earlier.id))
      .run();
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);
    expect(notesService.getById(withProject.id).archivedAt).toBeNull();
    expect(notesService.getById(earlier.id, { includeArchived: true }).archivedAt).not.toBeNull();
  });

  it('restoring a project does not affect tasks from other projects', async () => {
    const projectA = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const projectB = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const taskInB = createTask(scope, {
      title: 'Task in B',
      dueDate: TOMORROW_DAY,
      projectId: projectB.id,
    });
    archive.archiveProject(projectA.id);
    archive.restoreProject(projectA.id);
    // taskInB was never archived, should still be visible
    expect(getTask(db, taskInB.id)).toMatchObject({ id: taskInB.id });
  });

  it('restores notes directly owned by the project', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const note = await notesService.createNote({ projectId: project.id });
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);
    expect(notesService.getById(note.id)).toMatchObject({ id: note.id });
  });

  it("restores notes linked to the project's tasks", async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const taskNote = await notesService.createNote({ linkedTaskId: task.id });
    archive.archiveProject(project.id);
    archive.restoreProject(project.id);
    expect(notesService.getById(taskNote.id)).toMatchObject({ id: taskNote.id });
  });

  it('does not restore notes belonging to a different project', async () => {
    const projectA = createProject(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const projectB = createProject(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const noteInB = await notesService.createNote({ projectId: projectB.id });
    archive.archiveNote(noteInB.id);
    archive.archiveProject(projectA.id);
    archive.restoreProject(projectA.id);
    // noteInB was archived independently, restoring project A shouldn't touch it
    expect(() => notesService.getById(noteInB.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an unknown project id', async () => {
    expect(() => archive.restoreProject(generateId('project'))).toThrow(NotFoundError);
  });

  it('throws NotArchivedError when the project is not archived', async () => {
    const project = createProject(scope, { title: 'Never archived', dueDate: TOMORROW_DAY });
    expect(() => archive.restoreProject(project.id)).toThrow(NotArchivedError);
  });
});

describe('projects — cursor pagination', () => {
  async function collect(sort: Parameters<typeof listProjects>[2], limit: number) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = listProjects(db, {}, sort, { limit, cursor });
      expect(page.items.length).toBeLessThanOrEqual(limit);
      ids.push(...page.items.map((p) => p.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return ids;
  }

  async function seed(n: number) {
    const created = [];
    for (let i = 0; i < n; i++) {
      created.push(
        createProject(scope, {
          title: `P${i}`,
          dueDate: toDateString(new Date(Date.now() + (i % 3) * 86_400_000)),
          status: ((i % 4) + 1) as ProjectStatus,
        }),
      );
    }
    return created;
  }

  it('returns a null nextCursor when everything fits', async () => {
    await seed(2);
    const page = listProjects(db);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
  });

  it('paginated order matches unpaginated order for every sort and direction', async () => {
    await seed(9);
    for (const sortBy of ['dueDate', 'createdAt', 'updatedAt', 'status'] as const) {
      for (const direction of ['asc', 'desc'] as const) {
        const full = listProjects(db, {}, { sortBy, direction }, { limit: 200 }).items;
        expect(await collect({ sortBy, direction }, 2)).toEqual(full.map((p) => p.id));
      }
    }
  });

  it('does not return archived projects on later pages', async () => {
    const created = await seed(4);
    const first = listProjects(db, {}, { sortBy: 'createdAt' }, { limit: 2 });
    archive.archiveProject(created[0].id);
    const second = listProjects(
      db,
      {},
      { sortBy: 'createdAt' },
      { limit: 2, cursor: first.nextCursor! },
    );
    expect(second.items.map((p) => p.id)).toEqual([created[1].id]);
  });

  it('rejects invalid limit, garbage cursor and mismatched-sort cursor', async () => {
    await seed(3);
    expect(() => listProjects(db, {}, undefined, { limit: 0 })).toThrow(RangeError);
    expect(() => listProjects(db, {}, undefined, { cursor: 'x' })).toThrow(InvalidCursorError);
    const page = listProjects(db, {}, { sortBy: 'createdAt' }, { limit: 1 });
    expect(() => listProjects(db, {}, { sortBy: 'status' }, { cursor: page.nextCursor! })).toThrow(
      InvalidCursorError,
    );
  });
});

describe('projects — undated projects', () => {
  // created without one, as the create dialog allows
  async function undated(title: string) {
    return createProject(scope, { title });
  }

  async function collect(direction: 'asc' | 'desc', limit: number) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = listProjects(db, {}, { sortBy: 'dueDate', direction }, { limit, cursor });
      ids.push(...page.items.map((p) => p.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return ids;
  }

  it('reads back a null dueDate', async () => {
    const project = await undated('No date');
    expect(getProject(db, project.id).dueDate).toBeNull();
  });

  it.each(['asc', 'desc'] as const)(
    'pages %s with undated projects last, without skipping or repeating',
    async (direction) => {
      const all = [];
      for (let i = 0; i < 3; i++) {
        all.push(
          createProject(scope, { title: `D${i}`, dueDate: i ? TOMORROW_DAY : NEXT_WEEK_DAY }),
        );
        all.push(await undated(`U${i}`));
      }
      const sign = direction === 'asc' ? 1 : -1;
      const byId = (a: { id: string }, b: { id: string }) => sign * (a.id < b.id ? -1 : 1);
      const expected = [
        ...all
          .filter((p) => p.dueDate !== null)
          .sort((a, b) => sign * a.dueDate!.localeCompare(b.dueDate!) || byId(a, b)),
        ...all.filter((p) => p.dueDate === null).sort(byId),
      ].map((p) => p.id);

      for (const limit of [1, 2, 4]) {
        expect(await collect(direction, limit)).toEqual(expected);
      }
    },
  );

  it('excludes undated projects from dueBefore, dueAfter and dueOn', async () => {
    const before = createProject(scope, { title: 'Yesterday', dueDate: YESTERDAY_DAY });
    const after = createProject(scope, { title: 'Next week', dueDate: NEXT_WEEK_DAY });
    const on = createProject(scope, { title: 'Tomorrow', dueDate: TOMORROW_DAY });
    await undated('No date');

    const ids = async (filter: Parameters<typeof listProjects>[1]) =>
      listProjects(db, filter, undefined, { limit: 200 }).items.map((p) => p.id);

    expect(await ids({ dueBefore: toDateString(new Date()) })).toEqual([before.id]);
    expect(await ids({ dueAfter: TOMORROW_DAY })).toEqual([after.id]);
    expect(await ids({ dueOn: TOMORROW_DAY })).toEqual([on.id]);
  });

  it('getProjectStats does not count an undated incomplete task as overdue', async () => {
    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    createTask(scope, { title: 'Overdue', dueDate: YESTERDAY_DAY, projectId: project.id });
    const task = createTask(scope, {
      title: 'Undated',
      dueDate: YESTERDAY_DAY,
      projectId: project.id,
    });
    db.update(tasksSchema).set({ dueDate: null }).where(eq(tasksSchema.id, task.id)).run();

    const stats = getProjectStats(db, project.id);
    expect(stats.numOfOverdue).toBe(1);
    expect(stats.totalTasks).toBe(2);
  });
});

describe('projects — changes', () => {
  it('sends every write with the row as written', async () => {
    const changes: Change[] = [];
    scope.changes.add((change) => changes.push(change));

    const project = createProject(scope, { title: 'Project', dueDate: TOMORROW_DAY });
    updateProject(scope, project.id, { title: 'Renamed' });
    updateProjectStatus(scope, project.id, ProjectStatus.ACTIVE);

    expect(changes).toEqual([
      {
        area: 'project',
        type: 'created',
        project: expect.objectContaining({ id: project.id, title: 'Project' }),
      },
      {
        area: 'project',
        type: 'updated',
        project: expect.objectContaining({ id: project.id, title: 'Renamed' }),
      },
      {
        area: 'project',
        type: 'updated',
        project: expect.objectContaining({ id: project.id, status: ProjectStatus.ACTIVE }),
      },
    ]);
  });

  it('sends nothing for a write that changed no row', async () => {
    const listener = vi.fn();
    scope.changes.add(listener);

    expect(() => updateProject(scope, generateId('project'), { title: 'Missing' })).toThrow(
      NotFoundError,
    );

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('projects — clearing fields', () => {
  it('creates a project without a due date, left out or null', () => {
    expect(createProject(scope, { title: 'Left out' }).dueDate).toBeNull();
    expect(createProject(scope, { title: 'Null', dueDate: null }).dueDate).toBeNull();
  });

  it('clears the nullable fields with null, keeping the ones left out', () => {
    const project = createProject(scope, {
      title: 'Full',
      description: 'About',
      startDate: YESTERDAY_DAY,
      dueDate: NEXT_WEEK_DAY,
      color: '#336699',
    });

    const cleared = updateProject(scope, project.id, {
      description: null,
      startDate: null,
      dueDate: null,
      color: null,
    });

    expect(cleared).toMatchObject({
      title: 'Full',
      description: null,
      startDate: null,
      dueDate: null,
      color: null,
    });
    expect(getProject(db, project.id).dueDate).toBeNull();
  });

  it('lists a cleared project last by due date, and out of due filters', () => {
    const cleared = createProject(scope, { title: 'Cleared', dueDate: YESTERDAY_DAY });
    const dated = createProject(scope, { title: 'Dated', dueDate: TOMORROW_DAY });
    updateProject(scope, cleared.id, { dueDate: null });

    for (const direction of ['asc', 'desc'] as const) {
      const ids = listProjects(db, {}, { sortBy: 'dueDate', direction }).items.map((p) => p.id);
      expect(ids).toEqual([dated.id, cleared.id]);
    }
    expect(listProjects(db, { dueBefore: NEXT_WEEK_DAY }).items.map((p) => p.id)).toEqual([
      dated.id,
    ]);
  });
});

describe('projects — createProject with tasks', () => {
  it('creates the project and its first tasks in order, filed under it', () => {
    const project = createProject(scope, {
      title: 'Launch',
      tasks: [{ title: 'Plan' }, { title: 'Build' }, { title: 'Ship' }],
    });

    const created = listTasks(db, { projectId: project.id }, { sortBy: 'createdAt' }).items;
    expect(created.map((task) => task.title).sort()).toEqual(['Build', 'Plan', 'Ship']);
    for (const task of created) {
      expect(task).toMatchObject({
        projectId: project.id,
        status: TaskStatus.NOT_STARTED,
        parentTaskId: null,
        external: null,
      });
    }
    expect(getProjectStats(db, project.id).totalTasks).toBe(3);
  });

  it('sends the project, then each task in order, as the transaction writes them', () => {
    const sent: { type: string; title: string; inTransaction: boolean }[] = [];
    const sqlite = (db as unknown as { $client: { inTransaction: boolean } }).$client;
    scope.changes.add((change) => {
      if (change.area !== 'project' || change.type !== 'created') return;
      sent.push({
        type: 'project',
        title: change.project.title,
        inTransaction: sqlite.inTransaction,
      });
    });
    scope.changes.add((change) => {
      if (change.area !== 'task' || change.type !== 'created') return;
      sent.push({ type: 'task', title: change.task.title, inTransaction: sqlite.inTransaction });
    });

    createProject(scope, { title: 'Launch', tasks: [{ title: 'Plan' }, { title: 'Build' }] });

    expect(sent).toEqual([
      { type: 'project', title: 'Launch', inTransaction: true },
      { type: 'task', title: 'Plan', inTransaction: true },
      { type: 'task', title: 'Build', inTransaction: true },
    ]);
  });

  it("keeps each first task's description, priority and due date", () => {
    const project = createProject(scope, {
      title: 'Launch',
      tasks: [
        {
          title: 'Plan',
          description: 'The scope, then the dates',
          priority: TaskPriority.HIGH,
          dueDate: '2026-06-24' as DateString,
        },
        { title: 'Build', dueDate: null },
      ],
    });
    const created = listTasks(db, { projectId: project.id }, { sortBy: 'createdAt' }).items;
    const byTitle = new Map(created.map((task) => [task.title, task]));
    expect(byTitle.get('Plan')).toMatchObject({
      description: 'The scope, then the dates',
      priority: TaskPriority.HIGH,
      dueDate: '2026-06-24',
    });
    expect(byTitle.get('Build')).toMatchObject({ priority: TaskPriority.LOW, dueDate: null });
  });

  it('creates neither the project nor any task when a task fails', () => {
    const listener = vi.fn();
    scope.changes.add(listener);
    // the project goes in, then the insert of its tasks fails
    db.run(sql`
      create trigger fail_build before insert on tasks when new.title = 'Build'
      begin select raise(abort, 'disk full'); end
    `);

    expect(() =>
      createProject(scope, { title: 'Launch', tasks: [{ title: 'Plan' }, { title: 'Build' }] }),
    ).toThrow('disk full');

    expect(listProjects(db).items).toEqual([]);
    expect(listTasks(db).items).toEqual([]);
    // the project's change was sent as its row was written, before the task that failed: one from a
    // write rolled back only costs a refetch
    expect(listener.mock.calls.map(([change]) => [change.area, change.type])).toEqual([
      ['project', 'created'],
    ]);
  });

  it('creates no task for an empty list', () => {
    const project = createProject(scope, { title: 'Empty', tasks: [] });
    expect(listTasks(db, { projectId: project.id }).items).toEqual([]);
  });
});

describe('projects — listProjects stats', () => {
  it('returns each project with the counts of its active tasks', () => {
    const busy = createProject(scope, { title: 'Busy' });
    const empty = createProject(scope, { title: 'Empty' });
    const other = createProject(scope, { title: 'Other' });
    const add = (
      projectId: typeof busy.id,
      status: TaskStatus,
      dueDate: DateString | null = null,
    ) => createTask(scope, { title: 'T', projectId, status, dueDate });
    add(busy.id, TaskStatus.NOT_STARTED, YESTERDAY_DAY);
    add(busy.id, TaskStatus.IN_PROGRESS);
    add(busy.id, TaskStatus.COMPLETED, YESTERDAY_DAY);
    add(busy.id, TaskStatus.CANCELLED);
    archive.archiveTask(add(busy.id, TaskStatus.COMPLETED).id);
    add(other.id, TaskStatus.COMPLETED);

    const byId = new Map(listProjects(db).items.map((p) => [p.id, p.stats]));

    expect(byId.get(busy.id)).toEqual({
      numOfNotStarted: 1,
      numOfInProgress: 1,
      numOfCompleted: 1,
      numOfCancelled: 1,
      numOfOverdue: 1,
      totalTasks: 3,
    });
    expect(byId.get(empty.id)).toEqual({
      numOfNotStarted: 0,
      numOfInProgress: 0,
      numOfCompleted: 0,
      numOfCancelled: 0,
      numOfOverdue: 0,
      totalTasks: 0,
    });
    expect(byId.get(other.id)).toMatchObject({ numOfCompleted: 1, totalTasks: 1 });
    // the same counts as the project's own stats
    expect(byId.get(busy.id)).toEqual(getProjectStats(db, busy.id));
  });

  it('reads a page in the same number of queries whatever its length', () => {
    // a database that counts the queries run on it
    const sqlite = new Database(':memory:');
    let queries = 0;
    const counted = drizzle({
      client: sqlite,
      casing: 'snake_case',
      logger: { logQuery: () => (queries += 1) },
    });
    runMigrations(sqlite, counted, MIGRATIONS_PATH);
    const countedScope = testScope(counted);
    for (let i = 0; i < 10; i++) {
      createProject(countedScope, { title: `P${i}`, tasks: [{ title: 'A' }, { title: 'B' }] });
    }
    const queriesFor = (limit: number) => {
      const before = queries;
      const page = listProjects(counted, {}, undefined, { limit });
      expect(page.items).toHaveLength(limit);
      expect(page.items.every((p) => p.stats.totalTasks === 2)).toBe(true);
      return queries - before;
    };

    expect(queriesFor(10)).toBe(queriesFor(2));
    sqlite.close();
  });
});

describe('projects — search and mentions', () => {
  const found = (query: string) =>
    search(db, { query, entityType: [] }).map((result) => result.entity.id);
  const mentionedBy = (id: NoteId) => listMentions(db, id).map((mention) => mention.source.id);
  const toNote = (id: NoteId) => `See [it](devbrain://note/${id})`;

  it('follow a project as it is created, changed and deleted', async () => {
    const first = await notesService.createNote({ title: 'First' });
    const second = await notesService.createNote({ title: 'Second' });
    const project = createProject(scope, { title: 'Apricot', description: toNote(first.id) });
    expect(found('Apricot')).toEqual([project.id]);
    expect(mentionedBy(first.id)).toEqual([project.id]);

    updateProject(scope, project.id, { title: 'Bilberry', description: toNote(second.id) });
    expect(found('Apricot')).toEqual([]);
    expect(found('Bilberry')).toEqual([project.id]);
    expect(mentionedBy(first.id)).toEqual([]);
    expect(mentionedBy(second.id)).toEqual([project.id]);

    archive.archiveProject(project.id);
    deleteProject(scope, project.id);
    expect(found('Bilberry')).toEqual([]);
    expect(mentionedBy(second.id)).toEqual([]);
  });

  it('are written with the rows in the transaction of a caller, and undone with it', () => {
    const options = { title: 'Apricot', tasks: [{ title: 'Apricot stone' }] };
    expect(() =>
      db.transaction((tx) => {
        createProject({ ...scope, db: tx }, options);
        expect(found('Apricot')).toHaveLength(2);
        throw new Error('the caller failed');
      }),
    ).toThrow('the caller failed');
    expect(found('Apricot')).toEqual([]);
    expect(listProjects(db).items).toEqual([]);

    db.transaction((tx) => createProject({ ...scope, db: tx }, options));
    expect(found('Apricot')).toHaveLength(2);
  });

  it('leave the project as it was when they cannot be written, and send nothing', () => {
    const project = createProject(scope, { title: 'Apricot' });
    const trashed = createProject(scope, { title: 'Trashed' });
    archive.archiveProject(trashed.id);
    db.run(sql`drop table search_index`);
    const listener = vi.fn();
    scope.changes.add(listener);

    expect(() => createProject(scope, { title: 'Cherry' })).toThrow();
    expect(() => updateProject(scope, project.id, { title: 'Bilberry' })).toThrow();
    expect(() => updateProjectStatus(scope, project.id, ProjectStatus.ACTIVE)).toThrow();
    expect(() => deleteProject(scope, trashed.id)).toThrow();

    expect(listProjects(db).items).toMatchObject([
      { id: project.id, title: 'Apricot', status: ProjectStatus.NOT_STARTED },
    ]);
    expect(getProject(db, trashed.id, { includeArchived: true }).title).toBe('Trashed');
    expect(listener).not.toHaveBeenCalled();
  });
});
