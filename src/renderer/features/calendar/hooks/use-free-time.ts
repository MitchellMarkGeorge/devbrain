import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { useFormat } from '@renderer/components';
import { busyStretches, freeHour, type Stretch } from '../lib/schedule-time';
import { useCalendarItems } from './use-calendar-items';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/** An hour offered to schedule: when, and which day it is in words. */
export interface FreeHour extends Stretch {
  day: 'today' | 'tomorrow';
}

/**
 * The free hours Schedule time offers: the next one today and the first one tomorrow (9 AM to
 * 6 PM, an hour long, `freeHour`), clear of every visible calendar's events and every task's
 * scheduled time. Read as the calendar reads them (`useCalendarItems`), so a time just scheduled is
 * taken at once. Empty until they are read; a day with no hour left has none.
 */
export function useFreeTime(): FreeHour[] {
  const { trpc } = useWorkspaceApi();
  const { now } = useFormat('minute');
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data;
  // the days change with the date, not with every minute
  const day = DateTime.fromJSDate(now).startOf('day').toMillis();
  const range = useMemo(
    () => ({
      start: new Date(day),
      end: DateTime.fromMillis(day).plus({ days: 2 }).toJSDate(),
    }),
    [day],
  );
  const { events, reading } = useCalendarItems(calendars ?? [], range, false, true);
  if (!calendars || (reading && events.length === 0)) return [];
  const busy = busyStretches(events);
  const tomorrow = DateTime.fromMillis(day).plus({ days: 1 }).toJSDate();
  return [
    { hour: freeHour(new Date(day), now, busy), day: 'today' as const },
    { hour: freeHour(tomorrow, tomorrow, busy), day: 'tomorrow' as const },
  ].flatMap(({ hour, day: name }) => (hour ? [{ ...hour, day: name }] : []));
}
