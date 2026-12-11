import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { CalendarId, EventId } from '@common/ids';
import { addDaysToDateString, toDateString } from '@common/dates';
import { TaskStatus, type Event, type TaskListItem } from '@common/types';
import { ipc, trpc } from '@renderer/ipc';
import type { DayRange } from '../lib/range';

// The calendar page's reads, as React Query options, so the route's loader, the grid and "To
// schedule" share one cache entry per range, which the query invalidator keeps fresh.

/**
 * One calendar's events over a range: what the grid reads for each visible calendar
 * (`useCalendarItems`). Never stale by time, but invalidated, and so fetched again while the grid
 * shows it, when core reports an `event` or `calendar` change.
 */
export function calendarEventsQuery(calendarId: CalendarId, range: DayRange) {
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
 * itself (`events.get`) loads. It lacks only `calendarColor`, which the sheet's calendar supplies.
 */
export function listedEvent(queryClient: QueryClient, id: EventId): Event | undefined {
  for (const [, events] of queryClient.getQueriesData<Event[]>({
    queryKey: trpc.events.listForCalendar.pathKey(),
  })) {
    const event = events?.find((listed) => listed.id === id);
    if (event) return event;
  }
  return undefined;
}

// core's largest page
const TASKS_DUE_PAGE = 200;

/**
 * Every task due in a range, by due date: what the grid reads when it shows tasks. `tasks.list`
 * page after page as one query (a range with more than a page is rare), as the tasks page's
 * `groupTasksQuery` is: a plain query, so the grid holds it in one `useQueries` with the
 * calendars'. Its key starts with `tasks.list`'s, so a change the task list shows refetches it.
 * Like `calendarEventsQuery`, never stale by time.
 */
export function tasksDueBetweenQuery(range: DayRange) {
  const input = {
    // due dates are days, and both ends exclusive: from the range's first day to the day it ends on
    filter: {
      dueAfter: addDaysToDateString(toDateString(range.start), -1),
      dueBefore: toDateString(range.end),
    },
    sort: { sortBy: 'dueDate' as const, direction: 'asc' as const },
    limit: TASKS_DUE_PAGE,
  };
  return queryOptions({
    queryKey: [...trpc.tasks.list.queryKey(input), { pages: 'all' }],
    queryFn: async (): Promise<TaskListItem[]> => {
      const tasks: TaskListItem[] = [];
      let cursor: string | null = null;
      do {
        const page = await ipc.tasks.list.query({ ...input, cursor });
        tasks.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor !== null);
      return tasks;
    },
    staleTime: Infinity,
  });
}

/**
 * The time scheduled for tasks over a range: what the week and day grids draw on the time grid
 * when they show tasks. Like `calendarEventsQuery`, never stale by time: invalidated, and so
 * fetched again while the grid shows it, when core reports a `timeBlock` or `task` change.
 */
export function timeBlocksBetweenQuery(range: DayRange) {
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
export function dueToScheduleQuery(from: Date, dueBefore: Date) {
  return trpc.tasks.list.queryOptions({
    filter: { excludeClosed: true, dueBefore: toDateString(dueBefore), notScheduledFrom: from },
    sort: { sortBy: 'dueDate', direction: 'asc' },
    limit: TO_SCHEDULE_LIMIT,
  });
}

/** The tasks in progress with no time scheduled from `from` on, the last changed first. */
export function inProgressToScheduleQuery(from: Date) {
  return trpc.tasks.list.queryOptions({
    filter: { status: TaskStatus.IN_PROGRESS, notScheduledFrom: from },
    sort: { sortBy: 'updatedAt', direction: 'desc' },
    limit: TO_SCHEDULE_LIMIT,
  });
}
