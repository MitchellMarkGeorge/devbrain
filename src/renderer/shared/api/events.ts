import type { EventId } from '@common/ids';
import { trpc } from '@renderer/ipc';
import { linkRange } from '../lib/calendar/link-occurrences';
import { ipcErrorCode } from '../lib/workspace/errors';
import type { InstanceStart } from '@common/types';

/** A note's or task's event link: its event and, for a meeting of a series, the meeting's start. */
export interface EventLinkRef {
  eventId: EventId;
  originalStart?: InstanceStart | null;
}

/**
 * What a note's or task's event link names, as it is now (`events.getInstance`): the meeting's row
 * or the series at that meeting, or the one-off, and whether it is cancelled. An event that is gone
 * isn't asked for again.
 */
export function eventInstanceQuery(ref: EventLinkRef) {
  return {
    ...trpc.events.getInstance.queryOptions({
      eventId: ref.eventId,
      originalStart: ref.originalStart ?? undefined,
    }),
    retry: (failures: number, error: unknown) =>
      ipcErrorCode(error) !== 'not_found' && failures < 3,
  };
}

/**
 * The events a link picker, or the editor's "@" menu, expands into occurrences: every visible
 * calendar's over `linkRange` (the last week and the next four).
 */
export function linkEventsQuery(now: Date) {
  const range = linkRange(now);
  return trpc.events.listForCalendar.queryOptions({ start: range.start, end: range.end });
}
