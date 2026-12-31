import type { QueryClient } from '@tanstack/react-query';
import type { CalendarId, EventId } from '@common/ids';
import { toDateString } from '@common/dates';
import { TaskStatus, type Event } from '@common/types';
import type { DayRange } from '../lib/range';
import type { WorkspaceApi } from '@renderer/ipc';

// The calendar page's reads, as React Query options, so the route's loader, the grid and "To
// schedule" share one cache entry per range, which the query invalidator keeps fresh.

/**
 * One calendar's events over a range: what the grid reads for each visible calendar
 * (`useCalendarItems`). Never stale by time, but invalidated, and so fetched again while the grid
 * shows it, when core reports an `event` or `calendar` change.
 */
export function calendarEventsQuery(
  { trpc }: WorkspaceApi,
  calendarId: CalendarId,
  range: DayRange,
) {
  return {
    ...trpc.events.listForCalendar.queryOptions({
      start: range.start,
      end: range.end,
      calendarIds: [calendarId],
    }),
    staleTime: Infinity,
  };
}

/**
 * An event as a range read for the grid holds it (a series as its own row, not its
 * occurrences), or undefined when none has it: what the event sheet draws from while the event
 * itself (`events.get`) loads.
 */
export function listedEvent(
  { trpc }: WorkspaceApi,
  queryClient: QueryClient,
  id: EventId,
): Event | undefined {
  // Not from a range that is out of date: a change refetches only the ranges on screen, and one
  // left behind (the week, once the day view is shown) keeps the event as it was before it. A move
  // planned from that row shifts the series from its old start, or by its old rule.
  for (const query of queryClient.getQueryCache().findAll({
    queryKey: trpc.events.listForCalendar.pathKey(),
  })) {
    if (query.state.isInvalidated) continue;
    const event = (query.state.data as Event[] | undefined)?.find((listed) => listed.id === id);
    if (event) return event;
  }
  return undefined;
}

/**
 * Every task due in a range, by due date, unpaged (`tasks.listDueBetween`): what the grid reads
 * when it shows tasks. The range bounds it as a page would, as it does the events and time blocks.
 * Its key starts with `tasks`', so a change to tasks refetches it. Like `calendarEventsQuery`,
 * never stale by time.
 */
export function tasksDueBetweenQuery({ trpc }: WorkspaceApi, range: DayRange) {
  return trpc.tasks.listDueBetween.queryOptions(
    // due dates are days: from the range's first day up to the day it ends on
    { start: toDateString(range.start), end: toDateString(range.end) },
    { staleTime: Infinity },
  );
}

/**
 * The time scheduled for tasks over a range: what the week and day grids draw on the time grid
 * when they show tasks. Like `calendarEventsQuery`, never stale by time: invalidated, and so
 * fetched again while the grid shows it, when core reports a `timeBlock` or `task` change.
 */
export function timeBlocksBetweenQuery({ trpc }: WorkspaceApi, range: DayRange) {
  return {
    ...trpc.timeBlocks.listBetween.queryOptions({ start: range.start, end: range.end }),
    staleTime: Infinity,
  };
}

// the most tasks each of the two reads below asks for: a list to plan from, not the task list
const TO_SCHEDULE_LIMIT = 20;

/**
 * The open tasks due before `dueBefore`, overdue ones among them, that have no time scheduled
 * from `from` on, soonest due first: the first part of "To schedule".
 */
export function dueToScheduleQuery({ trpc }: WorkspaceApi, from: Date, dueBefore: Date) {
  return trpc.tasks.list.queryOptions({
    filter: { excludeClosed: true, dueBefore: toDateString(dueBefore), notScheduledFrom: from },
    sort: { sortBy: 'dueDate', direction: 'asc' },
    limit: TO_SCHEDULE_LIMIT,
  });
}

/** The tasks in progress with no time scheduled from `from` on, the last changed first. */
export function inProgressToScheduleQuery({ trpc }: WorkspaceApi, from: Date) {
  return trpc.tasks.list.queryOptions({
    filter: { status: TaskStatus.IN_PROGRESS, notScheduledFrom: from },
    sort: { sortBy: 'updatedAt', direction: 'desc' },
    limit: TO_SCHEDULE_LIMIT,
  });
}
