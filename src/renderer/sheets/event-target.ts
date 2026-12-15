import { occurrenceToOpen } from '@common/occurrences';
import { isOccurrenceStart, seriesRule } from '@common/recurrence';
import type { Event, OriginalStart } from '@common/types';
import { sameOriginalStart } from '@common/original-starts';
import type { EventTarget } from '@renderer/features/calendar/lib/occurrence';
import { originalStartOfParam } from '@renderer/shared/lib/sheet';

// Which instance an event's sheet shows, as plain functions: the sheet draws by them and its
// loader (`primeSheet`) reads by them, so what is primed is what is drawn.

/**
 * The occurrence of an event the sheet shows, by its original start: the URL's `originalStart`, or
 * for a series given without one its next occurrence, or its last once it has ended. None for a
 * one-off.
 */
export function occurrenceStartOf(
  event: Event | undefined,
  originalStart: string | undefined,
  now: Date,
): OriginalStart | undefined {
  if (originalStart) return originalStartOfParam(originalStart);
  return event?.recurrenceRule ? occurrenceToOpen(event, now) : undefined;
}

/**
 * Whether the instance has to be read as its link would be (`events.getInstance`): an occurrence
 * the series passes over (in its `exdates`: its own row, or cancelled), a start the series' rule
 * no longer makes, or one of a series that stopped repeating other than the start it kept.
 */
export function asksInstance(event: Event, occurrenceStart: OriginalStart | undefined): boolean {
  if (occurrenceStart === undefined) return false;
  if (event.recurrenceRule !== null) {
    const passedOver = (event.exdates ?? []).some((at) => sameOriginalStart(at, occurrenceStart));
    return passedOver || !madeByRule(event, occurrenceStart);
  }
  // a series that stopped repeating, named by a start other than the one it kept
  return (
    event.seriesId === null &&
    event.originalStartAt !== null &&
    !sameOriginalStart(event.originalStartAt, occurrenceStart)
  );
}

/** The sheet's target: the occurrence's own row when the instance read found one, else the event at that start. */
export function eventTargetOf(
  event: Event,
  occurrenceStart: OriginalStart | undefined,
  instance: { event: Event; originalStart?: OriginalStart } | undefined,
): EventTarget {
  const row = instance && instance.event.id !== event.id ? instance.event : null;
  // by the start core read it as: a saved URL with an all-day occurrence's local midnight, from
  // before days had a form of their own, identifies its day
  return row
    ? { event: row }
    : { event, occurrenceStart: instance?.originalStart ?? occurrenceStart };
}

// whether the series' rule makes an occurrence at `at`; a rule rrule can't read is taken to make it
function madeByRule(series: Event, at: OriginalStart): boolean {
  try {
    return isOccurrenceStart(seriesRule(series, series.recurrenceRule!), at);
  } catch {
    return true;
  }
}
