import { z } from 'zod';
import { isId, type WorkspaceId } from '../ids';
import { settablePrioritySchema } from './tasks';

// 'system' follows the operating system's light or dark appearance
export const themeSettingSchema = z.enum(['system', 'light', 'dark']);

export const reminderLeadSchema = z.enum(['5m', '10m', '15m', '30m']);

/** A reminder lead (`settings.reminders.before`) in minutes: '15m' is 15. */
export function reminderLeadMinutes(lead: z.infer<typeof reminderLeadSchema>): number {
  return Number.parseInt(lead, 10);
}

export const appSettingsSchema = z.object({
  theme: themeSettingSchema,
  devBrainPath: z.string(),
  general: z.object({
    defaultLandingPage: z.enum(['home', 'tasks', 'notes', 'projects', 'calendar']),
    launchOnStartup: z.boolean(),
    openToLastPage: z.boolean(),
    confirmBeforeDeleting: z.boolean(),
    confirmBeforeArchiving: z.boolean(),
    timeFormat: z.enum(['12', '24']),
    // looks for a newer DevBrain when it opens and every few hours, and downloads it; off, it
    // only looks when asked to (Settings › General's "Check for updates")
    automaticUpdates: z.boolean(),
  }),
  tasks: z.object({
    defaultSort: z.enum(['priority', 'dueDate', 'status']),
    defaultPriority: settablePrioritySchema,
    // 'none': new tasks have no due date
    defaultDueDate: z.enum(['today', 'tomorrow', 'nextWeek', 'none']),
    defaultView: z.enum(['list', 'group', 'board']),
    // the days the Focus page covers when it opens: today and the 6 or 13 days after it, or this week, from its
    // first day to its last (calendar.firstDayOfWeek)
    focusPeriod: z.enum(['7days', '14days', 'week']),
    showCompletedTasks: z.boolean(),
    // the board's Completed column folded to a strip (its "…" menu's Fold); open by default
    boardCompletedFolded: z.boolean(),
    // the order of a task's Subtasks, on its page and in its sheet (the section's "Order" menu);
    // each in its natural direction: the oldest first, the most urgent, the soonest due, what
    // is not started first, the latest change
    subtaskSort: z.enum(['createdAt', 'priority', 'dueDate', 'status', 'updatedAt']),
    // what a new subtask takes from its parent when it is made without its own: the parent's
    // project, its linked event or note, its due date. Each is a starting value, the subtask's own
    // from then on. A task made a subtask of another takes the same, where it has none
    subtaskInheritanceRules: z.object({
      project: z.boolean(),
      link: z.boolean(),
      dueDate: z.boolean(),
    }),
  }),
  // no time zone: dates follow the system zone (see shared/dates.ts)
  calendar: z.object({
    defaultEventDuration: z.enum(['15m', '30m', '1h']),
    firstDayOfWeek: z.enum(['monday', 'sunday']),
    defaultView: z.enum(['month', 'week', 'day']),
    // the week and month views show Monday to Friday only
    hideWeekends: z.boolean(),
    // of the tasks, only the time scheduled for them is drawn: none on the day it is due, so the
    // all-day row holds events alone (Settings › Calendar's "Only scheduled tasks")
    onlyScheduledTasks: z.boolean(),
  }),
  // notifications of events and scheduled time about to start, while DevBrain runs
  reminders: z.object({
    enabled: z.boolean(),
    // how long before something starts its first reminder comes; a second comes as it starts
    before: reminderLeadSchema,
  }),
});

// A page in a workspace, as main saves it in that workspace's manifest for "Reopen last page"
// (general.openToLastPage): the path from the window's URL, which names the workspace, with its
// search params, e.g. /app/wsp_…/tasks?view=board. Bounded, as it comes from the page. The renderer
// parses it again before navigating to it.
export const MAX_LAST_PAGE_LENGTH = 2048;
const PAGE_IN_WORKSPACE = /^\/app\/(wsp_[^/?#]+)(?:[/?#]|$)/;
export const lastPageSchema = z
  .string()
  .max(MAX_LAST_PAGE_LENGTH)
  .regex(PAGE_IN_WORKSPACE, 'Not a page in a workspace');

/** The workspace a page in the app belongs to (`/app/wsp_1/tasks` → `wsp_1`), or null. */
export function workspaceIdOfPage(page: string): WorkspaceId | null {
  const id = PAGE_IN_WORKSPACE.exec(page)?.[1];
  return id !== undefined && isId('workspace', id) ? id : null;
}

export const appStateSchema = z.object({
  lastWorkspaceId: z.string().nullable(),
  // whether the user has been through the notification check that follows creating a first
  // workspace (Create workspace's "Get reminders" step), so it is shown once
  notificationsChecked: z.boolean(),
});

export const settingsFileSchema = z.object({
  settings: appSettingsSchema,
  state: appStateSchema,
});

export type ReminderLead = z.infer<typeof reminderLeadSchema>;
export type ThemeSetting = z.infer<typeof themeSettingSchema>;
export type AppSettings = z.infer<typeof appSettingsSchema>;
export type AppState = z.infer<typeof appStateSchema>;
export type SettingsFile = z.infer<typeof settingsFileSchema>;
