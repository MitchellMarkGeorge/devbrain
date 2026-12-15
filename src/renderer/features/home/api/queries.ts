import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { addDaysToDateString, toDateString } from '@common/dates';
import { primeWithin } from '@renderer/shared/api/loaders';
import type { RouterContext } from '@renderer/app/router';
import { trpc } from '@renderer/ipc';
import { PROJECT_DAYS, SECTION_ROWS, type HomeData } from '../lib/summary';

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
export function meetingsQuery(today: Date) {
  const day = DateTime.fromJSDate(today).startOf('day');
  return trpc.events.listForCalendar.queryOptions({
    start: day.toJSDate(),
    end: day.plus({ days: 2 }).toJSDate(),
  });
}

/** Every read Home's summary is computed from, for the day `today` starts. */
export function homeQueries(today: Date) {
  const day = DateTime.fromJSDate(today).startOf('day');
  return {
    // today's and tomorrow's meetings; series come once, expanded on the page
    events: meetingsQuery(today),
    // the time scheduled for tasks on the same two days
    blocks: trpc.timeBlocks.listBetween.queryOptions({
      start: day.toJSDate(),
      end: day.plus({ days: 2 }).toJSDate(),
    }),
    // the open tasks due today and the overdue ones: the few the section can show of each, and
    // how many there are in all (core compares dueBefore strictly)
    todayTasks: trpc.tasks.list.queryOptions({
      filter: dueToday(today),
      sort: { sortBy: 'priority', direction: 'desc' },
      limit: SECTION_ROWS,
    }),
    todayCount: trpc.tasks.count.queryOptions({ filter: dueToday(today) }),
    overdueTasks: trpc.tasks.list.queryOptions({
      filter: overdue(today),
      sort: { sortBy: 'dueDate', direction: 'asc' },
      limit: SECTION_ROWS,
    }),
    overdueCount: trpc.tasks.count.queryOptions({ filter: overdue(today) }),
    // whether there is any task at all ("You don't have any tasks yet")
    anyTask: trpc.tasks.list.queryOptions({ limit: 1 }),
    dueProjects: trpc.projects.list.queryOptions({
      filter: { dueBefore: addDaysToDateString(toDateString(today), PROJECT_DAYS) },
      sort: { sortBy: 'dueDate', direction: 'asc' },
      limit: 20,
    }),
    recentProjects: trpc.projects.list.queryOptions({
      sort: { sortBy: 'updatedAt', direction: 'desc' },
      limit: 10,
    }),
    recentNotes: trpc.recents.list.queryOptions({ entityType: 'notes', limit: 3 }),
    integrations: trpc.integrations.list.queryOptions(),
  };
}

/** The route's loader: Home's reads, so the page draws whole on its first frame. */
export async function loadHome({ queryClient }: RouterContext): Promise<void> {
  const queries = homeQueries(startOfToday());
  // `PAGE_LOAD_WAIT_MS` at most: slower, Home draws its logomark, its composer and its loading
  // state at once (`primeWithin`)
  await primeWithin(
    Promise.all([
      ...Object.values(queries).map((options) =>
        queryClient.query({
          ...(options as Parameters<typeof queryClient.query>[0]),
          staleTime: 'static',
        }),
      ),
      queryClient.query({ ...trpc.calendars.list.queryOptions(), staleTime: 'static' }),
    ]),
  );
}

/**
 * Home's data for `today`, or undefined until every read has answered once. At midnight the keys
 * change, and the previous day's data stays up until the new day's arrives (so Home never blanks).
 */
export function useHomeData(today: Date, now: Date) {
  const queries = homeQueries(today);
  const keep = { placeholderData: keepPreviousData };
  const events = useQuery({ ...queries.events, ...keep });
  const blocks = useQuery({ ...queries.blocks, ...keep });
  const todayTasks = useQuery({ ...queries.todayTasks, ...keep });
  const todayCount = useQuery({ ...queries.todayCount, ...keep });
  const overdueTasks = useQuery({ ...queries.overdueTasks, ...keep });
  const overdueCount = useQuery({ ...queries.overdueCount, ...keep });
  const anyTask = useQuery(queries.anyTask);
  const dueProjects = useQuery({ ...queries.dueProjects, ...keep });
  const recentProjects = useQuery(queries.recentProjects);
  const recentNotes = useQuery(queries.recentNotes);
  const integrations = useQuery(queries.integrations);
  const all = [
    events,
    blocks,
    todayTasks,
    todayCount,
    overdueTasks,
    overdueCount,
    anyTask,
    dueProjects,
    recentProjects,
    recentNotes,
    integrations,
  ];

  const data: HomeData | undefined =
    events.data &&
    blocks.data &&
    todayTasks.data &&
    todayCount.data !== undefined &&
    overdueTasks.data &&
    overdueCount.data !== undefined &&
    anyTask.data &&
    dueProjects.data &&
    recentProjects.data &&
    recentNotes.data &&
    integrations.data
      ? {
          now,
          events: events.data,
          blocks: blocks.data,
          todayTasks: todayTasks.data.items,
          todayCount: todayCount.data,
          overdueTasks: overdueTasks.data.items,
          overdueCount: overdueCount.data,
          hasTasks: anyTask.data.items.length > 0,
          dueProjects: dueProjects.data.items,
          recentProjects: recentProjects.data.items,
          recentNotes: recentNotes.data.items.flatMap((recent) =>
            recent.entityType === 'notes' ? [recent.entity] : [],
          ),
          integrations: integrations.data,
        }
      : undefined;
  return {
    data,
    isError: !data && all.some((query) => query.isError),
    retry: () => {
      for (const query of all) if (query.isError) query.refetch();
    },
  };
}
