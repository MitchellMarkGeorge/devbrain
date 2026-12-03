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
import { daysBetween, seriesRule } from '@common/recurrence';
import { isExpandable, rruleString } from './recurrence';

// Core's events as FullCalendar event input, per docs/calendar/fullcalendar-adapter.md.

/** What `toEventInput` puts in `extendedProps`: CalendarView's display hints and what a click needs. */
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
}

/**
 * One event `listForCalendar` returned, as FullCalendar input:
 *
 * - a timed one-off or occurrence row: `start`/`end` instants, `groupId` its series;
 * - an all-day one-off: `start`/`end` dates passed through as text, the end exclusive;
 * - a series: `rrule` (see recurrence.ts) and `duration`, `groupId` itself; one whose rule
 *   rrule cannot read is drawn as its first occurrence, a one-off.
 *
 * `color` is the event's own colour, or else its calendar's, when that is a valid `#rrggbb`; with
 * neither it is left out, and the event is drawn in the theme's colour. `editable` is false for a
 * synced event, and for now for a local one too (moving events on the grid comes later). Display hints go in `extendedProps`, for
 * CalendarView.
 *
 * A property with no value is left out rather than set to `undefined`: FullCalendar refines
 * every key present, so `groupId: undefined` would become the group "undefined" shared by every
 * one-off event, and `color: undefined` the colour "undefined".
 */
export function toEventInput(event: Event, calendar: Calendar): EventInput {
  const color = parseColor(event.color) ?? parseColor(calendar.color);
  const input: EventInput = {
    id: event.id,
    title: event.title,
    allDay: event.allDay,
    extendedProps: eventProps(event),
  };
  if (color) input.color = color;
  // not moved on the grid yet: a local event is changed in its sheet, and a synced one is its
  // provider's
  input.editable = false;

  const rule = event.recurrenceRule
    ? seriesRule(event, event.recurrenceRule, event.exdates ?? [])
    : null;
  const rrule = rule && rruleString(rule);
  if (rule && rrule && isExpandable(rrule)) {
    input.groupId = event.id;
    input.rrule = rrule;
    input.duration = rule.allDay
      ? { days: Math.max(1, daysBetween(event.startDate!, event.endDate ?? event.startDate!)) }
      : { milliseconds: event.endAt.getTime() - event.startAt.getTime() };
    return input;
  }
  if (event.seriesId) input.groupId = event.seriesId;
  if (event.allDay && event.startDate) {
    input.start = event.startDate;
    if (event.endDate) input.end = event.endDate;
  } else {
    input.start = event.startAt;
    input.end = event.endAt;
  }
  return input;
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
