import type { EventInput } from '@fullcalendar/react';
import { hexColorSchema } from '@common/color';
import {
  EventKind,
  EventResponse,
  EventStatus,
  type Calendar,
  type Event,
  type ExternalRef,
  type OriginalStart,
} from '@common/types';
import type { EventId } from '@common/ids';
import type { CalendarViewEventProps } from '@renderer/components/calendar/CalendarView';
import { occurrencesBetween } from '@common/recurrence';
import { toDateString } from '@common/dates';

// Core's events as FullCalendar event input, per docs/calendar/fullcalendar-adapter.md.

/** Days shown on the calendar: the instant the first starts, and the midnight after the last. */
export interface DayRange {
  start: Date;
  /** exclusive: the midnight after the last day shown */
  end: Date;
}

/** What `toEventInputs` puts in `extendedProps`: CalendarView's display hints and what a click needs. */
export interface EventInputProps extends CalendarViewEventProps {
  calendarId: Event['calendarId'];
  /** the provider item a synced event mirrors (open its `url` with `workspace.openUrl`) */
  external: ExternalRef | null;
  /** an occurrence row's series, and the original start it had in it; null otherwise */
  seriesId: EventId | null;
  originalStartAt: OriginalStart | null;
  response: EventResponse | null;
  /** the event is a series: a click's start is the expanded occurrence's */
  recurring: boolean;
  /**
   * drawn as its unsaved changes in the sheet have it (`withEventDraft`), so its start isn't the
   * event's own
   */
  draft?: boolean;
}

/**
 * One event `listForCalendar` returned, as FullCalendar input for the days shown (`range`):
 *
 * - a timed one-off or occurrence row: one input, `start`/`end` instants;
 * - an all-day one-off: one input, `start`/`end` dates passed through as text, the end exclusive;
 * - a series: one input per occurrence overlapping the range (`occurrencesBetween`, the same
 *   expansion core, Home and the agenda use), each with an id of its own (the series' and its
 *   start) and the series' in `occurrenceOf`, which CalendarView hands on as the item's, so a click
 *   or a drag names the series and the occurrence's start. One whose rule can't be read is drawn
 *   as its first occurrence.
 *
 * FullCalendar repeats nothing itself, and no two inputs share an `id` or a `groupId`: it draws
 * inputs with one `id` as one, and drags items that share a `groupId` together, so an occurrence
 * is drawn, and moved, on its own.
 *
 * `color` is the event's own colour, or else its calendar's, when that is a valid `#rrggbb`; with
 * neither it is left out, and the event is drawn in the theme's colour. A synced event is
 * `editable: false` (it is its provider's); a local one moves and resizes where the grid allows,
 * on the hours when timed and on days when all-day. Display hints go in `extendedProps`, for
 * CalendarView.
 *
 * A property with no value is left out rather than set to `undefined`: FullCalendar refines
 * every key present, so `color: undefined` would become the colour "undefined".
 */
export function toEventInputs(event: Event, calendar: Calendar, range: DayRange): EventInput[] {
  const color = parseColor(event.color) ?? parseColor(calendar.color);
  const base: EventInput = { id: event.id, title: event.title, allDay: event.allDay };
  if (color) base.color = color;
  if (event.external) base.editable = false;

  if (!event.recurrenceRule) {
    const input: EventInput = { ...base, extendedProps: eventProps(event) };
    if (event.allDay) {
      input.start = event.startDate;
      input.end = event.endDate;
    } else {
      input.start = event.startAt;
      input.end = event.endAt;
    }
    return [input];
  }
  const props: EventInputProps = { ...eventProps(event), occurrenceOf: event.id };
  return occurrencesBetween(event, range.start, range.end).map(({ start, end }) => ({
    ...base,
    // its own id, as FullCalendar draws inputs sharing one as one; CalendarView hands on the series'
    id: `${event.id}@${start.toISOString()}`,
    start: event.allDay ? toDateString(start) : start,
    end: event.allDay ? toDateString(end) : end,
    extendedProps: props,
  }));
}

function eventProps(event: Event): EventInputProps {
  const kind =
    event.kind === EventKind.FOCUS_TIME
      ? 'focus'
      : event.kind === EventKind.OUT_OF_OFFICE
        ? 'out-of-office'
        : 'event';
  return {
    kind,
    tentative: event.status === EventStatus.TENTATIVE || event.response === EventResponse.TENTATIVE,
    declined: event.response === EventResponse.DECLINED,
    meeting: event.meetingUrl != null,
    calendarId: event.calendarId,
    external: event.external ?? null,
    seriesId: event.seriesId,
    originalStartAt: event.originalStartAt,
    response: event.response,
    recurring: event.recurrenceRule != null,
  };
}

// a colour safe to put in a style, or undefined (docs/security/untrusted-content.md)
function parseColor(color: string | null): string | undefined {
  const parsed = hexColorSchema.safeParse(color);
  return parsed.success ? parsed.data.toLowerCase() : undefined;
}
