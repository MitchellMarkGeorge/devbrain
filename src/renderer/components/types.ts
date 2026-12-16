import { hexColorSchema } from '@common/color';
import { toDateString } from '@common/dates';
import {
  type DateString,
  LinkState,
  ProjectHealth,
  ProjectStatus,
  Provider as CoreProvider,
  type SettablePriority,
  TaskPriority,
  TaskStatus,
  type ExternalRef,
} from '@common/types';

/**
 * DevBrain's domain values as the components draw them, and the tokens each maps to. Statuses and
 * priorities are core's own enums (`@common/types`); this file adds their names and colours, so a
 * task row, a board card and a pill agree on them.
 */

/** The six colours users pick for workspaces, projects and calendars. */
export type Swatch = 'red' | 'amber' | 'green' | 'blue' | 'indigo' | 'pink';

/** The provider whose logo a synced item shows: a task's (Linear, GitHub) or an event's. */
export type Provider = 'linear' | 'github' | 'google-calendar';

export const SWATCHES: readonly Swatch[] = ['red', 'amber', 'green', 'blue', 'indigo', 'pink'];

export const PROVIDER_LABELS: Record<Provider, string> = {
  linear: 'Linear',
  github: 'GitHub',
  'google-calendar': 'Google Calendar',
};

/**
 * A service an account connects: what the Integrations page lists. Tasks come from `Provider`s
 * (Linear, GitHub); events come from Google Calendar.
 */
export type IntegrationProvider = 'linear' | 'google-calendar' | 'github';

export const INTEGRATION_PROVIDER_LABELS: Record<IntegrationProvider, string> = {
  linear: 'Linear',
  'google-calendar': 'Google Calendar',
  github: 'GitHub',
};

/**
 * An event as the calendar stories and screens describe it (`calendarEventInput` makes it
 * CalendarView's FullCalendar input). Times are local `Date`s;
 * an all-day event runs from the start of its first day to the start of the day after its last
 * (`end` is exclusive), as Google Calendar sends them.
 */
export interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay?: boolean;
  /** the calendar's colour */
  color?: Swatch;
  /**
   * `event` (default), a `task` scheduled on the grid (its status icon), `focus` time (neutral,
   * dashed) or `out-of-office` (a neutral all-day chip)
   */
  kind?: 'event' | 'task' | 'focus' | 'out-of-office';
  /** a scheduled task's status */
  status?: TaskStatus;
  /** you answered "maybe" */
  tentative?: boolean;
  /** the event has a meeting link */
  meeting?: boolean;
}

/** A swatch at full strength (icons, bars, dots): `swatchVar('blue')` → `var(--swatch-blue)` */
export function swatchVar(swatch: Swatch): string {
  return `var(--swatch-${swatch})`;
}

/** A swatch's 900 step, the ground of a workspace tile: `var(--swatch-blue-tile)` */
export function swatchTileVar(swatch: Swatch): string {
  return `var(--swatch-${swatch}-tile)`;
}

export function isSwatch(value: string): value is Swatch {
  return (SWATCHES as readonly string[]).includes(value);
}

/**
 * A colour prop of a generic part (Badge, ColourBar, SwatchDot) that takes a swatch name or any CSS
 * colour: `'blue'` → `var(--swatch-blue)`, `'var(--status-overdue)'` as it is. Entity components
 * pass it what `resolveColor` gave, never a colour from core as it came.
 */
export function cssColor(color: Swatch | string | null | undefined): string | undefined {
  if (color == null) return undefined;
  return isSwatch(color) ? swatchVar(color) : color;
}

/**
 * A user's colour (what `cssColor` or `resolveColor` gave) as a glyph draws it: a project's folder,
 * a callout's icon. As it is in dark; darker in light (`entity-glyph-amount`), so green and amber
 * keep the 3:1 a glyph needs on white. Every coloured glyph takes its colour through this.
 */
export function glyphColor(color: string | undefined): string | undefined {
  return color && `color-mix(in oklab, ${color} var(--entity-glyph-amount), black)`;
}

/**
 * An entity's colour as a component draws it: a swatch name becomes its token, a `#rrggbb` string (a
 * project's or calendar's colour from core) is checked with `hexColorSchema` and used as it is,
 * and anything else, null included, gives `fallback` (undefined by default), so a provider's free
 * colour string never reaches a style.
 */
export function resolveColor(
  color: Swatch | string | null | undefined,
  fallback?: Swatch,
): string | undefined {
  if (color != null) {
    if (isSwatch(color)) return swatchVar(color);
    if (hexColorSchema.safeParse(color).success) return color;
  }
  return fallback && swatchVar(fallback);
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  [TaskStatus.NOT_STARTED]: 'Not started',
  [TaskStatus.IN_PROGRESS]: 'In progress',
  [TaskStatus.COMPLETED]: 'Completed',
  [TaskStatus.CANCELLED]: 'Cancelled',
};

/** A task's subtasks done, in words: "3 of 4 subtasks done". */
export function subtasksDoneLabel(progress: { completed: number; total: number }): string {
  return `${progress.completed} of ${progress.total} subtasks done`;
}

/** The statuses that close a task: never overdue, and drawn without a priority. */
export function isClosed(status: TaskStatus): boolean {
  return status === TaskStatus.COMPLETED || status === TaskStatus.CANCELLED;
}

/** Whether a date falls on `now`'s day. */
export function isToday(date: Date, now: Date): boolean {
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

/**
 * How a due date (a day, as YYYY-MM-DD) is coloured: `overdue` (`date-overdue`) for an open task
 * due before today, `today` (`date-today`) for an open task due today, else none. A closed task's
 * date is never coloured.
 */
export function dueTone(
  status: TaskStatus,
  dueDate: DateString | null | undefined,
  now: Date,
): 'today' | 'overdue' | undefined {
  return dateTone(dueDate, now, isClosed(status));
}

/** `dueTone` for anything with a due date: none once it is `closed` (a completed project). */
export function dateTone(
  dueDate: DateString | null | undefined,
  now: Date,
  closed = false,
): 'today' | 'overdue' | undefined {
  if (dueDate == null || closed) return undefined;
  // days as YYYY-MM-DD compare as text in date order
  const today = toDateString(now);
  if (dueDate < today) return 'overdue';
  return dueDate === today ? 'today' : undefined;
}

const STATUS_SLUGS: Record<TaskStatus, string> = {
  [TaskStatus.NOT_STARTED]: 'not-started',
  [TaskStatus.IN_PROGRESS]: 'in-progress',
  [TaskStatus.COMPLETED]: 'completed',
  [TaskStatus.CANCELLED]: 'cancelled',
};

/** A status's token name: `statusSlug(TaskStatus.IN_PROGRESS)` → `in-progress` */
export function statusSlug(status: TaskStatus): string {
  return STATUS_SLUGS[status];
}

/** A task status's colour token: `statusVar(TaskStatus.IN_PROGRESS)` → `var(--status-in-progress)` */
export function statusVar(status: TaskStatus): string {
  return `var(--status-${statusSlug(status)})`;
}

/**
 * The priorities in menu order, highest first: the ones a user sets. `TaskPriority.NONE` only comes
 * from a provider, so no menu offers it.
 */
export const PRIORITIES: readonly SettablePriority[] = [
  TaskPriority.HIGH,
  TaskPriority.MEDIUM,
  TaskPriority.LOW,
];

/** What a list's date column says for something with no due date (it fits the 60px column) */
export const NO_DATE_LABEL = 'No date';

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  [TaskPriority.HIGH]: 'High',
  [TaskPriority.MEDIUM]: 'Medium',
  [TaskPriority.LOW]: 'Low',
  // a synced task whose provider has none, or none DevBrain can read (Linear's wording)
  [TaskPriority.NONE]: 'No priority',
};

export const HEALTH_LABELS: Record<ProjectHealth, string> = {
  [ProjectHealth.ON_TRACK]: 'On track',
  [ProjectHealth.AT_RISK]: 'At risk',
  [ProjectHealth.OFF_TRACK]: 'Off track',
  [ProjectHealth.NOT_STARTED]: 'Not started',
  [ProjectHealth.COMPLETED]: 'Completed',
};

/** A project's statuses in menu order. */
export const PROJECT_STATUSES: readonly ProjectStatus[] = [
  ProjectStatus.NOT_STARTED,
  ProjectStatus.ACTIVE,
  ProjectStatus.ON_HOLD,
  ProjectStatus.COMPLETED,
];

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  [ProjectStatus.NOT_STARTED]: 'Not started',
  [ProjectStatus.ACTIVE]: 'Active',
  [ProjectStatus.ON_HOLD]: 'On hold',
  [ProjectStatus.COMPLETED]: 'Completed',
};

/**
 * A synced entity: its provider owns its fields (status, priority, dates, project, title), so its
 * status icon opens no menu. A detached task is a local copy and is not synced.
 */
export function isSynced(entity: { external?: Pick<ExternalRef, 'state'> | null }): boolean {
  return entity.external?.state === LinkState.SYNCED;
}

/**
 * A detached entity: the user's own copy of a provider's item, which still remembers where it came
 * from. Its `SourcePill` fades the mark and dashes the outline.
 */
export function isDetached(entity: { external?: Pick<ExternalRef, 'state'> | null }): boolean {
  return entity.external?.state === LinkState.DETACHED;
}

/** The logo a synced item's key shows, from its link; undefined for a provider with no logo. */
export function providerOf(external: Pick<ExternalRef, 'provider'>): Provider | undefined {
  if (external.provider === CoreProvider.LINEAR) return 'linear';
  if (external.provider === CoreProvider.GOOGLE_CALENDAR) return 'google-calendar';
  return undefined;
}

/** Done of total as a whole percent: 0 with no tasks. */
export function percentOf(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}
