import { instanceName } from '@common/all-day';
import { occurrenceToOpen } from '@common/occurrences';
import { isOccurrenceStart, seriesRule } from '@common/recurrence';
import type { Event } from '@common/types';
import type { EventTarget } from '@renderer/features/calendar/lib/occurrence';

// Which instance an event's sheet shows, as plain functions: the sheet draws by them and its
// loader (`loadSheet`) reads by them, so what is primed is what is drawn.

/**
 * The occurrence of an event the sheet shows, by its original start: the URL's `originalStart`, or
 * for a series named without one its next occurrence, or its last once it has ended. None for a
 * one-off. An all-day event's is the name of its day (@common/all-day), a URL's written as the
 * day's local midnight (a link from before names were UTC) read as that day.
 */
export function occurrenceStartOf(
  event: Event | undefined,
  originalStart: string | undefined,
  now: Date,
): Date | undefined {
  if (originalStart) {
    const at = new Date(originalStart);
    return event ? instanceName(event, at) : at;
  }
  return event?.recurrenceRule ? occurrenceToOpen(event, now) : undefined;
}

/**
 * Whether the instance has to be read as its link would be (`events.getInstance`): an occurrence
 * the series passes over (in its `exdates`: its own row, or cancelled), a start the series' rule
 * no longer makes, or one of a series that stopped repeating other than the start it kept.
 */
export function asksInstance(event: Event, occurrenceStart: Date | undefined): boolean {
  if (occurrenceStart === undefined) return false;
  if (event.recurrenceRule !== null) {
    const passedOver = (event.exdates ?? []).some(
      (at) => at.getTime() === occurrenceStart.getTime(),
    );
    return passedOver || !madeByRule(event, occurrenceStart);
  }
  // a series that stopped repeating, named by a start other than the one it kept
  return (
    event.seriesId === null &&
    event.originalStartAt !== null &&
    event.originalStartAt.getTime() !== occurrenceStart.getTime()
  );
}

/** The sheet's target: the occurrence's own row when the instance read found one, else the event at that start. */
export function eventTargetOf(
  event: Event,
  occurrenceStart: Date | undefined,
  instance: { event: Event } | undefined,
): EventTarget {
  const row = instance && instance.event.id !== event.id ? instance.event : null;
  return row ? { event: row } : { event, occurrenceStart };
}

// whether the series' rule makes an occurrence at `at`; a rule rrule can't read is taken to make it
function madeByRule(series: Event, at: Date): boolean {
  try {
    return isOccurrenceStart(seriesRule(series, series.recurrenceRule!), at);
  } catch {
    return true;
  }
}
