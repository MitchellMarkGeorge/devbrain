import { useEffect, useMemo, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EventInput } from '@fullcalendar/react';
import type { Calendar, Event } from '@common/types';
import { toEventInputs, toTaskInputs, toTimeBlockInput } from '@renderer/shared/lib/calendar';
import { calendarEventsQuery, tasksDueBetweenQuery, timeBlocksBetweenQuery } from '../api/queries';
import type { DayRange } from '../lib/range';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * What the grid draws for a range, as FullCalendar event input: every visible calendar's events,
 * each calendar its own query, and with `showTasks` the tasks due in the range, after them, then
 * with `showScheduled` the time scheduled for tasks in it; a task with time in the range is left
 * off its due day. The
 * page loads them itself (one `useQueries` for the calendars, a query for each of the others) and hands
 * FullCalendar the array, so the query invalidator keeps the grid fresh as it does any other
 * page: a query the grid shows is refetched when core reports a change it reads.
 *
 * - While a range not yet read loads, the range shown before stands in for it (its series are
 *   expanded over the new one), so a step never draws an empty grid first.
 * - A change refetches every query, and each answers on its own: the grid draws each answer as it
 *   comes. That is cheap: FullCalendar keeps an event's element by its id.
 * - The inputs are made again only when a query's rows or the calendars changed (`useMemo`), so
 *   any other render hands FullCalendar the same objects, which it takes as no change. Otherwise
 *   it would parse every event and repeat every series again on each render.
 *
 * `reading` is true while any of those reads is under way; `loading` once one has lasted a moment,
 * so a cached one never flashes the skeleton.
 * `failed` is true while any read of the range shown has failed (after React Query's retries), and
 * `retry` reads the range again: `failed` stays true while that read is under way, which
 * `retrying` says, and is false once it succeeds.
 */
export function useCalendarItems(
  calendars: readonly Calendar[],
  range: DayRange,
  showTasks: boolean,
  showScheduled: boolean,
): {
  events: EventInput[];
  reading: boolean;
  loading: boolean;
  failed: boolean;
  retrying: boolean;
  retry: () => void;
} {
  const api = useWorkspaceApi();
  const queryClient = useQueryClient();
  const visible = useMemo(() => calendars.filter((calendar) => calendar.visible), [calendars]);

  // the range shown before this one, whose rows stand in while this one's load
  const [ranges, setRanges] = useState({ shown: range, before: range });
  if (!sameRange(ranges.shown, range)) setRanges({ shown: range, before: ranges.shown });
  const before = sameRange(ranges.shown, range) ? ranges.before : ranges.shown;

  const {
    rows,
    fetching,
    failed: calendarFailed,
  } = useQueries({
    queries: visible.map((calendar) => ({
      ...calendarEventsQuery(api, calendar.id, range),
      placeholderData: () =>
        queryClient.getQueryData(calendarEventsQuery(api, calendar.id, before).queryKey),
    })),
    combine: rowsOf,
  });
  // made again only when a calendar's rows, the calendars or the range changed; a series is
  // expanded over the range shown (rows standing in from the range before included)
  const { start, end } = range;
  const startTime = start.getTime();
  const endTime = end.getTime();
  const eventItems = useMemo(() => {
    const days = { start: new Date(startTime), end: new Date(endTime) };
    return visible.flatMap((calendar, index) =>
      (rows[index] ?? []).flatMap((event) => toEventInputs(event, calendar, days)),
    );
  }, [rows, visible, startTime, endTime]);
  const taskResult = useQuery({
    ...tasksDueBetweenQuery(api, range),
    enabled: showTasks,
    placeholderData: () => queryClient.getQueryData(tasksDueBetweenQuery(api, before).queryKey),
  });

  // a range's tasks may be cached from when they were shown
  const tasks = showTasks ? taskResult.data : undefined;

  const blockResult = useQuery({
    ...timeBlocksBetweenQuery(api, range),
    enabled: showScheduled,
    placeholderData: () => queryClient.getQueryData(timeBlocksBetweenQuery(api, before).queryKey),
  });
  const blocks = showScheduled ? blockResult.data : undefined;
  const blockItems = useMemo(() => (blocks ?? []).map(toTimeBlockInput), [blocks]);
  // a task with time on the days shown is drawn there, on the grid, and not on its due day as
  // well: the all-day row is for the tasks with no time yet
  const taskItems = useMemo(() => {
    const scheduled = new Set((blocks ?? []).map((block) => block.taskId));
    return toTaskInputs((tasks ?? []).filter((task) => !scheduled.has(task.id)));
  }, [tasks, blocks]);

  const events = useMemo(
    () => [...eventItems, ...taskItems, ...blockItems],
    [eventItems, taskItems, blockItems],
  );
  const reading =
    fetching || (showTasks && taskResult.isFetching) || (showScheduled && blockResult.isFetching);
  const loading = useDelayed(reading);
  // the range Retry is reading again, until that read settles: a query with no rows goes back to
  // pending as it is read again, which would drop the error and draw the range before meanwhile
  const [retrying, setRetrying] = useState<DayRange | null>(null);
  const retryingHere = retrying !== null && sameRange(retrying, range);
  const failed =
    retryingHere ||
    calendarFailed ||
    (showTasks && taskResult.isError) ||
    (showScheduled && blockResult.isError);
  const retry = () => {
    const keys = [
      ...visible.map((calendar) => calendarEventsQuery(api, calendar.id, range).queryKey),
      ...(showTasks ? [tasksDueBetweenQuery(api, range).queryKey] : []),
      ...(showScheduled ? [timeBlocksBetweenQuery(api, range).queryKey] : []),
    ];
    setRetrying(range);
    void Promise.allSettled(
      keys.map((queryKey) => queryClient.refetchQueries({ queryKey, exact: true })),
    ).then(() => setRetrying((current) => (current === range ? null : current)));
  };
  return { events, reading, loading, failed, retrying: retryingHere, retry };
}

const sameRange = (a: DayRange, b: DayRange) =>
  a.start.getTime() === b.start.getTime() && a.end.getTime() === b.end.getTime();

/**
 * What the grid needs of the calendars' queries: each one's rows, whether any is being read, and
 * whether any failed.
 * `useQueries` keeps the object it returned, and each part of it, while that part is equal to the
 * one before: `rows` is the same array until a query's rows change, whatever `fetching` does. So
 * the inputs made from it are too.
 */
function rowsOf(
  results: readonly { data: Event[] | undefined; isFetching: boolean; isError: boolean }[],
) {
  return {
    rows: results.map((result) => result.data),
    fetching: results.some((result) => result.isFetching),
    failed: results.some((result) => result.isError),
  };
}

/** `on`, once it has been on for `delay` ms. */
function useDelayed(on: boolean, delay = 150): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLate(true), delay);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [on, delay]);
  return on && late;
}

/**
 * Keeps the ranges either side of the one shown loaded, so ‹ and › draw at once: read like the
 * shown range's, so a change core reports refetches them too. Nothing is drawn from them here.
 */
export function usePrefetchRanges(
  calendars: readonly Calendar[],
  ranges: readonly DayRange[],
  showTasks: boolean,
  showScheduled: boolean,
) {
  const api = useWorkspaceApi();
  const ids = calendars.filter((calendar) => calendar.visible).map((calendar) => calendar.id);
  useQueries({
    queries: ranges.flatMap((range) => ids.map((id) => calendarEventsQuery(api, id, range))),
    combine: nothing,
  });
  useQueries({
    queries: showTasks ? ranges.map((range) => tasksDueBetweenQuery(api, range)) : [],
    combine: nothing,
  });
  useQueries({
    queries: showScheduled ? ranges.map((range) => timeBlocksBetweenQuery(api, range)) : [],
    combine: nothing,
  });
}

// the page reads nothing of the neighbouring ranges, so it need not render when they change
const nothing = () => null;
