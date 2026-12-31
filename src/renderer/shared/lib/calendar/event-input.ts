import type { EventInput } from '@fullcalendar/react';
import { hexColorSchema } from '@common/color';
import {
  EventKind,
  EventResponse,
  EventStatus,
  type Calendar,
  type DateString,
  type DayRange,
  type Event,
  type ExternalRef,
  type OriginalStart,
} from '@common/types';
import type { EventId } from '@common/ids';
import type { CalendarViewEventProps } from '@renderer/components/calendar/CalendarView';
import { occurrencesBetween } from '@common/recurrence';
import { toDateString } from '@common/dates';

// Core's events as FullCalendar event input, per docs/calendar/fullcalendar-adapter.md.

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

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The days a timed event that lasts a day or longer is drawn across, on the all-day row and as a
 * chip in the month, as Google Calendar draws it: its first day, and (exclusive, as an all-day
 * event's end) the day after its last. Null for a shorter one, which stays on the hours. On the
 * hours such an event is a full-height column on each of its days, and a calendar of them (a
 * company's holidays, each a day in its own country's zone) hides the week.
 */
export function spanDays(start: Date, end: Date): { start: DateString; end: DateString } | null {
  if (end.getTime() - start.getTime() < DAY_MS) return null;
  // one that ends at a midnight ends with the day before
  const last = new Date(end.getTime() - 1);
  const after = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  return { start: toDateString(start), end: toDateString(after) };
}

/**
 * A timed event's start and end as FullCalendar input: its instants, or for one a day or longer
 * the days it is drawn across (`spanDays`), all-day to FullCalendar, with its instants in
 * `extendedProps.timed`, which CalendarView hands on as the item's. Such an item is not moved on
 * the grid (`editable: false`): a drag on days would say nothing of its hours, which its sheet
 * changes.
 */
export function timedInput(
  start: Date,
  end: Date,
  props: object | undefined,
): Pick<EventInput, 'start' | 'end' | 'allDay' | 'editable' | 'extendedProps'> {
  const days = spanDays(start, end);
  if (!days) return { start, end, allDay: false, extendedProps: { ...props } };
  return {
    ...days,
    allDay: true,
    editable: false,
    extendedProps: { ...props, timed: { start, end } },
  };
}

/**
 * One event `listForCalendar` returned, as FullCalendar input for the days shown (`range`):
 *
 * - a timed one-off or occurrence row: one input, `start`/`end` instants; one a day or longer is
 *   drawn across its days instead (`timedInput`), as is such an occurrence of a series;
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
    const props = eventProps(event);
    if (!event.allDay) return [{ ...base, ...timedInput(event.startAt, event.endAt, props) }];
    return [{ ...base, start: event.startDate, end: event.endDate, extendedProps: props }];
  }
  const props: EventInputProps = { ...eventProps(event), occurrenceOf: event.id };
  return occurrencesBetween(event, range.start, range.end).map(({ start, end }) => ({
    ...base,
    // its own id, as FullCalendar draws inputs sharing one as one; CalendarView hands on the series'
    id: `${event.id}@${start.toISOString()}`,
    ...(event.allDay
      ? { start: toDateString(start), end: toDateString(end), extendedProps: props }
      : timedInput(start, end, props)),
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
