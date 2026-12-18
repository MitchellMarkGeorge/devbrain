import { addDaysToDateString, toDateString } from '@common/dates';
import { type DateString, type SettablePriority, TaskPriority } from '@common/types';

// What a subtask made without its own takes from its parent (AppSettings.tasks.subtaskInheritanceRules):
// the parent's project, its linked event or note, its due date.
export interface SubtaskInheritanceRules {
  project: boolean;
  link: boolean;
  dueDate: boolean;
}

// the task settings a task made without them takes (AppSettings.tasks): what an import fills
// missing values from, and what a new subtask takes from its parent
export interface TaskDefaults {
  // 'none': no due date
  defaultDueDate: 'today' | 'tomorrow' | 'nextWeek' | 'none';
  defaultPriority: SettablePriority;
  subtaskInheritanceRules: SubtaskInheritanceRules;
}

export const FALLBACK_TASK_DEFAULTS: TaskDefaults = {
  defaultDueDate: 'today',
  defaultPriority: TaskPriority.LOW,
  subtaskInheritanceRules: { project: true, link: true, dueDate: true },
};

type DueDay = Exclude<TaskDefaults['defaultDueDate'], 'none'>;

const DAYS_AHEAD: Record<DueDay, number> = {
  today: 0,
  tomorrow: 1,
  nextWeek: 7,
};

// The day the defaultDueDate setting names, counted from `now`'s local day, as YYYY-MM-DD as a
// task's due date is stored. "nextWeek" is a week from today.
export function resolveDefaultDueDate(setting: DueDay, now: Date = new Date()): DateString {
  return addDaysToDateString(toDateString(now), DAYS_AHEAD[setting]);
}
