import type { EventId } from '@common/ids';
import { trpc } from '@renderer/ipc';
import { linkRange } from '../lib/calendar/link-occurrences';
import type { OriginalStart } from '@common/types';

/** A note's or task's event link: its event and, for a meeting of a series, the meeting's start. */
export interface EventLinkRef {
  eventId: EventId;
  originalStart?: OriginalStart | null;
}

/**
 * What a note's or task's event link names, as it is now (`events.getInstance`): the meeting's row
 * or the series at that meeting, or the one-off, and whether it is cancelled.
 */
export function eventInstanceQuery(ref: EventLinkRef) {
  return trpc.events.getInstance.queryOptions({
    eventId: ref.eventId,
    originalStart: ref.originalStart ?? undefined,
  });
}

/**
 * The events a link picker, or the editor's "@" menu, expands into occurrences: every visible
 * calendar's over `linkRange` (the last week and the next four).
 */
export function linkEventsQuery(now: Date) {
  const range = linkRange(now);
  return trpc.events.listForCalendar.queryOptions({ start: range.start, end: range.end });
}
