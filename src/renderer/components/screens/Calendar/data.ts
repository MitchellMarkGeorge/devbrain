import { TaskStatus } from '@common/types';
import type { CalendarEvent } from '../../types';

/** The Figma file's calendar: the week of Monday 22 June 2026, "now" at 8:46 AM. */
export const NOW = new Date(2026, 5, 22, 8, 46);
export const WEEK = Array.from({ length: 7 }, (_, i) => new Date(2026, 5, 22 + i));

const at = (day: number, h: number, m = 0) => new Date(2026, 5, day, h, m);

export const WEEK_EVENTS: CalendarEvent[] = [
  {
    id: 'aws',
    title: 'AWS Incubator Course',
    start: new Date(2026, 5, 22),
    end: new Date(2026, 5, 25),
    allDay: true,
    color: 'amber',
  },
  { id: 'sprint', title: 'Sprint Planning', start: at(22, 9), end: at(22, 10), color: 'green' },
  ...[22, 23, 24, 25, 26].map(
    (d): CalendarEvent => ({
      id: `standup-${d}`,
      title: 'Daily Standup',
      start: at(d, 9, 30),
      end: at(d, 9, 45),
      color: 'green',
    }),
  ),
  {
    id: '1on1',
    title: 'Mitchell / Jesse 1:1',
    start: at(22, 10, 30),
    end: at(22, 11),
    color: 'green',
  },
  { id: 'design', title: 'Design Review', start: at(22, 13), end: at(22, 14), color: 'blue' },
  { id: 'retro', title: 'Retrospective', start: at(22, 16), end: at(22, 17), color: 'amber' },
  {
    id: 'auth-review',
    title: 'Auth Overhaul Design Review',
    start: at(23, 14),
    end: at(23, 15, 30),
    color: 'blue',
  },
  { id: 'ml', title: 'ML Platform Review', start: at(25, 13), end: at(25, 14), color: 'pink' },
  {
    id: 'allhands',
    title: 'Engineering All-hands',
    start: at(26, 11),
    end: at(26, 12),
    color: 'indigo',
    meeting: true,
  },
];

/** Focus time, a tentative event and a day out of office, added to the same week */
export const WEEK_EVENTS_MORE: CalendarEvent[] = [
  ...WEEK_EVENTS,
  {
    id: 'ooo',
    title: 'Out of office',
    start: new Date(2026, 5, 26),
    end: new Date(2026, 5, 27),
    allDay: true,
    kind: 'out-of-office',
  },
  { id: 'focus', title: 'Focus time', start: at(24, 10), end: at(24, 12), kind: 'focus' },
  {
    id: 'hiring',
    title: 'Hiring sync',
    start: at(25, 15),
    end: at(25, 16),
    color: 'amber',
    tentative: true,
  },
];

/** June 2026 for the month view: the same meetings, recurring */
export const MONTH_EVENTS: CalendarEvent[] = (() => {
  const out: CalendarEvent[] = [];
  for (let d = 1; d <= 30; d++) {
    const day = new Date(2026, 5, d).getDay();
    if (day === 0 || day === 6) continue;
    const add = (
      id: string,
      title: string,
      h: number,
      m: number,
      mins: number,
      color: CalendarEvent['color'],
    ) =>
      out.push({
        id: `${id}-${d}`,
        title,
        start: at(d, h, m),
        end: new Date(at(d, h, m).getTime() + mins * 60000),
        color,
      });
    if (day === 1 && (d === 8 || d === 22)) add('sprint', 'Sprint Planning', 9, 0, 60, 'green');
    add('standup', 'Daily Standup', 9, 30, 15, 'green');
    if (day === 1) {
      add('1on1', 'Mitchell / Jesse 1:1', 10, 30, 30, 'green');
      add('design', 'Design Review', 13, 0, 60, 'blue');
    }
    if (day === 1 && (d === 8 || d === 22)) add('retro', 'Retrospective', 16, 0, 60, 'amber');
    if (day === 4 && (d === 11 || d === 25)) add('ml', 'ML Platform Review', 13, 0, 60, 'pink');
    if (day === 5 && (d === 12 || d === 26))
      add('allhands', 'Engineering All-hands', 11, 0, 60, 'indigo');
    if (d === 23) add('auth-review', 'Auth Overhaul Design Review', 14, 0, 90, 'blue');
  }
  out.push(WEEK_EVENTS[0]);
  return out;
})();

// a task on its due day: an all-day item with no calendar colour
const due = (id: string, title: string, day: number, status: TaskStatus): CalendarEvent => ({
  id,
  title,
  start: new Date(2026, 5, day),
  end: new Date(2026, 5, day + 1),
  allDay: true,
  kind: 'task',
  status,
});

/** The tasks due in June, each drawn on its due day */
export const TASKS_DUE: CalendarEvent[] = [
  due('t-rate', 'Add rate limiting to /token', 18, TaskStatus.COMPLETED),
  due('t-flaky', 'Fix flaky session test', 19, TaskStatus.COMPLETED),
  due('t-pkce', 'Write PKCE migration guide', 22, TaskStatus.NOT_STARTED),
  due('t-rfc', 'Review token rotation RFC', 22, TaskStatus.COMPLETED),
  due('t-refresh', 'Refresh token rotation', 23, TaskStatus.IN_PROGRESS),
  due('t-audit', 'Audit OAuth scopes', 25, TaskStatus.NOT_STARTED),
  due('t-jwt', 'Remove legacy JWT middleware', 25, TaskStatus.CANCELLED),
  due('t-runbook', 'Update on-call runbook', 26, TaskStatus.NOT_STARTED),
  due('t-ship', 'Ship auth overhaul to staging', 30, TaskStatus.NOT_STARTED),
];

// time blocked to work on a task: a block on the grid with the task's status, no calendar colour
const block = (
  id: string,
  title: string,
  day: number,
  [fromHour, fromMinute]: [number, number],
  [toHour, toMinute]: [number, number],
  status: TaskStatus,
): CalendarEvent => ({
  id,
  title,
  start: at(day, fromHour, fromMinute),
  end: at(day, toHour, toMinute),
  kind: 'task',
  status,
});

/**
 * The time scheduled for the week's tasks: time put in the calendar to work on a task, apart from
 * when it is due. A task can have several (Refresh token rotation on Tuesday and Wednesday), on
 * any day. In a view with its time, a task is left off the day it is due (`TASKS_DUE_UNSCHEDULED`).
 */
export const SCHEDULED_TIME: CalendarEvent[] = [
  block('b-rfc', 'Review token rotation RFC', 22, [8, 0], [8, 30], TaskStatus.COMPLETED),
  block('b-pkce', 'Write PKCE migration guide', 22, [14, 0], [15, 30], TaskStatus.NOT_STARTED),
  block('b-refresh-1', 'Refresh token rotation', 23, [10, 0], [12, 0], TaskStatus.IN_PROGRESS),
  block('b-refresh-2', 'Refresh token rotation', 24, [10, 0], [11, 30], TaskStatus.IN_PROGRESS),
  block('b-audit', 'Audit OAuth scopes', 25, [15, 0], [16, 0], TaskStatus.NOT_STARTED),
  // scheduled the day before it is due: time to work on it is not when it is due
  block('b-runbook', 'Update on-call runbook', 25, [11, 0], [11, 30], TaskStatus.NOT_STARTED),
];

/** The tasks due with no time scheduled: what the all-day row holds beside `SCHEDULED_TIME`. */
export const TASKS_DUE_UNSCHEDULED: CalendarEvent[] = TASKS_DUE.filter(
  (task) => !SCHEDULED_TIME.some((block) => block.title === task.title),
);
