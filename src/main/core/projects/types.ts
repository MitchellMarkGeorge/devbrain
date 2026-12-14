import type { ProjectId } from '@common/ids';
import type { DateString, ProjectStatus } from '@common/types';
import type { CreateTaskOptions, TaskFilterOptions } from '../tasks/types';

export interface CreateProjectOptions {
  title: string;
  description?: string;
  // days as YYYY-MM-DD (@common/dates). Left out or null: no due date
  startDate?: DateString;
  dueDate?: DateString | null;
  color?: string;
  status?: ProjectStatus;
  // the project's first tasks, created with it in one transaction, in this order
  tasks?: Pick<CreateTaskOptions, 'title' | 'description' | 'priority' | 'dueDate'>[];
}

// A field left out is kept; null clears one the model allows to be empty.
export interface UpdateProjectOptions {
  title?: string;
  description?: string | null;
  startDate?: DateString | null;
  dueDate?: DateString | null;
  color?: string | null;
  status?: ProjectStatus;
}

// export type ProjectSort = 'priority' | 'dueDate' | 'status' | 'createdAt' | 'updatedAt';

export interface ProjectFilterOptions {
  // days as YYYY-MM-DD: due on that day, before it, after it
  dueOn?: DateString;
  dueBefore?: DateString;
  dueAfter?: DateString;
  // the projects with no due date
  noDueDate?: boolean;
  status?: ProjectStatus;
  // every status but completed: the projects a picker offers
  excludeCompleted?: boolean;
  // external: synced from an integration; local: everything else, detached projects included
  origin?: 'local' | 'external';
  // these projects only: a filter's chosen ones, to name them
  ids?: ProjectId[];
  // the projects with a task matching this task filter: the task view's project groups, none of
  // them empty
  withTasks?: TaskFilterOptions;
  // health?: ProjectHealth;
}

export interface ProjectSortOptions {
  // should be able to sort by progress and by project health, both computed fields
  // sortBy: 'dueDate' |  'createdAt' | 'updatedAt' | 'progress' | 'health';
  sortBy: 'dueDate' | 'createdAt' | 'updatedAt' | 'status';
  direction?: 'asc' | 'desc';
}
