import { type EventInput } from '@fullcalendar/react';
// FullCalendar's layout only; everything it looks like comes from the classes below
import type { CalendarEvent } from '../../types';
import { CalendarViewEventProps } from './types';

/**
 * A `CalendarEvent` (the shape the stories and screens describe events in) as FullCalendar input,
 * its colour a swatch name and its kind, status, tentative and meeting in `extendedProps`.
 */
export function calendarEventInput(event: CalendarEvent): EventInput {
  const props: CalendarViewEventProps = {
    kind: event.kind,
    status: event.status,
    tentative: event.tentative,
    meeting: event.meeting,
  };
  // FullCalendar refines every key present, so a missing colour is left out, not undefined
  return {
    id: event.id,
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: event.allDay ?? false,
    ...(event.color && { color: event.color }),
    extendedProps: props,
  };
}
