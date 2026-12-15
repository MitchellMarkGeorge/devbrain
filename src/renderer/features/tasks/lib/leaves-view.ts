import type { ProjectId } from '@common/ids';
import { TaskStatus } from '@common/types';
import { PRIORITY_OF, statusesOf, type ResolvedTasksSearch } from '../api/search';
import type { TaskPatch } from '../api/queries';

const CLOSED = new Set<TaskStatus>([TaskStatus.COMPLETED, TaskStatus.CANCELLED]);

/**
 * Whether a change takes a task out of the view it was changed in, so the row is gone from where
 * the user was looking (and the change says so in a toast with Undo; a row that stays shows the
 * change itself). Judged from the view's filters: a status the view doesn't hold (a completed task
 * on Open or Upcoming, one reopened on Completed, any outside the Status filter; on Focus, closing
 * one folds it into Completed), a priority outside the Priority filter, and a project outside the
 * Project filter or other than the one a project's Tasks tab is fixed to. A due date's change is
 * left out: whether the row stays depends on the day and the view's dates.
 */
export function leavesView(
  resolved: ResolvedTasksSearch,
  patch: TaskPatch,
  fixedProject?: ProjectId,
): boolean {
  if (patch.status !== undefined) {
    const status = patch.status;
    if (resolved.scope === 'focus') {
      if (CLOSED.has(status)) return true;
    } else if (resolved.statuses.length > 0) {
      if (!statusesOf(resolved).includes(status)) return true;
    } else if (resolved.status === 'open' || resolved.status === 'upcoming') {
      if (CLOSED.has(status)) return true;
    } else if (resolved.status === 'completed') {
      if (status !== TaskStatus.COMPLETED) return true;
    }
  }
  if (patch.priority !== undefined && resolved.priority.length > 0) {
    if (!resolved.priority.some((filter) => PRIORITY_OF[filter] === patch.priority)) return true;
  }
  if (patch.projectId !== undefined) {
    const project = patch.projectId;
    if (fixedProject !== undefined && project !== fixedProject) return true;
    if (resolved.project.length > 0) {
      const held = resolved.project.some((filter) =>
        filter === 'none' ? project === null : filter === project,
      );
      if (!held) return true;
    }
  }
  return false;
}
