import { DateTime } from 'luxon';
import { addDaysToDateString, toDateString } from '@common/dates';
import { loadPage } from '@renderer/shared/api/loaders';
import type { WorkspaceContext } from '@renderer/app/router';
import { PROJECT_DAYS, SECTION_ROWS } from '../lib/summary';
import type { WorkspaceApi } from '@renderer/ipc';

// Home's reads (implementation plan, Home › "Keeping it current costs no polling"). Each is keyed
// by the day it was asked on, so the date ranges move at midnight and at no other time: between
// midnight and midnight only a change main reports refetches them.

/** The start of today, as the loader and the page key Home's reads. */
export function startOfToday(now: Date = new Date()): Date {
  return DateTime.fromJSDate(now).startOf('day').toJSDate();
}

const dueToday = (today: Date) => ({ dueOn: toDateString(today), excludeClosed: true });
const overdue = (today: Date) => ({ dueBefore: toDateString(today), excludeClosed: true });

/**
 * Today's and tomorrow's events, series once each (expanded where they're shown): Home's meetings,
 * and the sidebar's next meeting and meeting card, which share its cache.
 */
export function meetingsQuery({ trpc }: WorkspaceApi, today: Date) {
  const day = DateTime.fromJSDate(today).startOf('day');
  return trpc.events.listForCalendar.queryOptions({
    start: day.toJSDate(),
    end: day.plus({ days: 2 }).toJSDate(),
  });
}

/** Every read Home's summary is computed from, for the day `today` starts. */
export function homeQueries(api: WorkspaceApi, today: Date) {
  const day = DateTime.fromJSDate(today).startOf('day');
  return {
    // today's and tomorrow's meetings; series come once, expanded on the page
    events: meetingsQuery(api, today),
    // the time scheduled for tasks on the same two days
    blocks: api.trpc.timeBlocks.listBetween.queryOptions({
      start: day.toJSDate(),
      end: day.plus({ days: 2 }).toJSDate(),
    }),
    // the open tasks due today and the overdue ones: the few the section can show of each, and
    // how many there are in all (core compares dueBefore strictly)
    todayTasks: api.trpc.tasks.list.queryOptions({
      filter: dueToday(today),
      sort: { sortBy: 'priority', direction: 'desc' },
      limit: SECTION_ROWS,
    }),
    todayCount: api.trpc.tasks.count.queryOptions({ filter: dueToday(today) }),
    overdueTasks: api.trpc.tasks.list.queryOptions({
      filter: overdue(today),
      sort: { sortBy: 'dueDate', direction: 'asc' },
      limit: SECTION_ROWS,
    }),
    overdueCount: api.trpc.tasks.count.queryOptions({ filter: overdue(today) }),
    // whether there is any task at all ("You don't have any tasks yet")
    anyTask: api.trpc.tasks.list.queryOptions({ limit: 1 }),
    dueProjects: api.trpc.projects.list.queryOptions({
      filter: { dueBefore: addDaysToDateString(toDateString(today), PROJECT_DAYS) },
      sort: { sortBy: 'dueDate', direction: 'asc' },
      limit: 20,
    }),
    recentProjects: api.trpc.projects.list.queryOptions({
      sort: { sortBy: 'updatedAt', direction: 'desc' },
      limit: 10,
    }),
    recentNotes: api.trpc.recents.list.queryOptions({ entityType: 'notes', limit: 3 }),
    integrations: api.trpc.integrations.list.queryOptions(),
  };
}

/**
 * The route's loader (`loadPage`): Home's reads, so the page usually draws whole on its first
 * frame. Slower, Home draws its logomark and its composer at once, over its loading state.
 */
export function loadHome(context: WorkspaceContext): Promise<void> {
  const { queryClient } = context;
  const queries = homeQueries(context, startOfToday());
  return loadPage(
    ...Object.values(queries).map((options) =>
      queryClient.query({
        ...(options as Parameters<typeof queryClient.query>[0]),
        staleTime: 'static',
      }),
    ),
    queryClient.query({ ...context.trpc.calendars.list.queryOptions(), staleTime: 'static' }),
  );
}
