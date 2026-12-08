import { primer } from '@renderer/shared/api/prime';
import { noop } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import type { RouterContext } from '@renderer/app/router';
import { calendarEventsQuery, tasksDueBetweenQuery, timeBlocksBetweenQuery } from './queries';
import { rangeOptionsOf, visibleRange } from '../lib/range';
import { resolveCalendarSearch, showsScheduledTime, type CalendarSearch } from './search';
import { loadSheet } from '@renderer/sheets/load-sheet';

// What the calendar route loads before its first frame (routes/app/$workspaceId/calendar.tsx): it
// only primes React Query's cache, which the page reads.

/** The start of today: the anchor when the URL names no date. */
export function today(): Date {
  return DateTime.now().startOf('day').toJSDate();
}

/** What the loader depends on: the range shown, and the item in the sheet. */
export function calendarLoaderDeps({ search }: { search: CalendarSearch }) {
  return {
    view: search.view,
    date: search.date,
    sheet: search.sheet,
    originalStart: search.originalStart,
  };
}

/**
 * The settings (the view's defaults, the first day of the week), the calendars and the workspace
 * (whether its calendar shows tasks), awaited; the visible calendars' events for the range shown,
 * the tasks due in it and the time scheduled for tasks in it, started but not awaited, since a range before what a synced calendar
 * mirrors fetches its history from the provider first (the page shows its skeleton meanwhile).
 * Then what its sheet draws from (`loadSheet`), so an event opened is drawn whole.
 */
export async function loadCalendar(
  context: RouterContext,
  search: Pick<CalendarSearch, 'view' | 'date' | 'sheet' | 'originalStart'>,
) {
  const { queryClient, trpc } = context;
  const prime = primer(context);
  const [settings, calendars, workspace] = await Promise.all([
    queryClient.query({ ...trpc.settings.get.queryOptions(), staleTime: 'static' }),
    prime.query(trpc.calendars.list.queryOptions()),
    queryClient.query({ ...trpc.workspaces.current.queryOptions(), staleTime: 'static' }),
  ]);
  const resolved = resolveCalendarSearch(search, settings, today());
  const range = visibleRange(resolved.view, resolved.date, rangeOptionsOf(settings, resolved.view));
  for (const calendar of calendars.filter((c) => c.visible)) {
    queryClient.query(calendarEventsQuery(calendar.id, range)).catch(noop);
  }
  const showTasks = workspace?.settings.calendar.showTasks ?? true;
  if (showTasks) queryClient.query(tasksDueBetweenQuery(range)).catch(noop);
  if (showsScheduledTime(showTasks, resolved.view)) {
    queryClient.query(timeBlocksBetweenQuery(range)).catch(noop);
  }
  await loadSheet(context, { id: resolved.sheet, originalStart: resolved.originalStart });
}
