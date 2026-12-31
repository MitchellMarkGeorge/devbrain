import { noop } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import type { WorkspaceContext } from '@renderer/app/router';
import { loadPage } from '@renderer/shared/api/loaders';
import { calendarEventsQuery, tasksDueBetweenQuery, timeBlocksBetweenQuery } from './queries';
import { rangeOptionsOf, visibleRange } from '../lib/range';
import { resolveCalendarSearch, tasksShown, type CalendarSearch } from './search';
import { primeSheet } from '@renderer/sheets/load-sheet';
import { trpc as appTrpc } from '@renderer/ipc';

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
 * The settings (the view's defaults, the first day of the week) and the workspace (whether its
 * calendar shows tasks), which the workspace's route has read; then (`loadPage`) the calendars,
 * and once they are known the visible ones' events for the
 * range shown, the tasks due in it and the time scheduled for tasks in it, started but not awaited,
 * since a range before what a synced calendar mirrors fetches its history from the provider first.
 * A slow read draws the page at once, its grid under the loading bar. Beside it, what its sheet
 * draws from (`primeSheet`), so an event opened is drawn whole.
 */
export async function loadCalendar(
  context: WorkspaceContext,
  search: Pick<CalendarSearch, 'view' | 'date' | 'sheet' | 'originalStart'>,
) {
  const { queryClient } = context;
  const [settings, workspace] = await Promise.all([
    queryClient.query({ ...appTrpc.settings.get.queryOptions(), staleTime: 'static' }),
    queryClient.query({ ...appTrpc.workspaces.current.queryOptions(), staleTime: 'static' }),
  ]);
  const resolved = resolveCalendarSearch(search, settings, today());
  const range = visibleRange(resolved.view, resolved.date, rangeOptionsOf(settings, resolved.view));
  const shown = tasksShown(
    workspace?.settings.calendar.showTasks ?? true,
    settings.calendar.onlyScheduledTasks,
    resolved.view,
  );
  await loadPage(
    primeRange(context, range, shown),
    primeSheet(context, { id: resolved.sheet, originalStart: resolved.originalStart }),
  );
}

/** The calendars, then the range's reads started (not awaited) once the visible ones are known. */
async function primeRange(
  context: WorkspaceContext,
  range: ReturnType<typeof visibleRange>,
  shown: ReturnType<typeof tasksShown>,
) {
  const { queryClient, trpc } = context;
  if (shown.due) queryClient.query(tasksDueBetweenQuery(context, range)).catch(noop);
  if (shown.scheduled) queryClient.query(timeBlocksBetweenQuery(context, range)).catch(noop);
  const calendars = await queryClient.query({
    ...trpc.calendars.list.queryOptions(),
    staleTime: 'static',
  });
  for (const calendar of calendars.filter((c) => c.visible)) {
    queryClient.query(calendarEventsQuery(context, calendar.id, range)).catch(noop);
  }
}
