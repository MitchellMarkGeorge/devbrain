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
 * What a link picker lists while nothing is typed: every visible calendar's meetings over
 * `linkRange` (the last week and the next four). `withoutNote`: only those no note is linked to.
 */
export function linkMeetingsQuery(now: Date, { withoutNote = false } = {}) {
  return trpc.events.listMeetings.queryOptions({
    ...linkRange(now),
    ...(withoutNote && { exclude: { linkedFrom: ['note'] } }),
  });
}
