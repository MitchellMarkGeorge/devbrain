import { useQuery } from '@tanstack/react-query';
import { isId, type EventId } from '@common/ids';
import { instanceName, instanceStart } from '@common/all-day';
import { occurrenceToOpen } from '@common/occurrences';
import { trpc } from '@renderer/ipc';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';

/**
 * What the grid marks as the sheet's item: the event or task, and of a repeating event the one
 * occurrence the sheet shows, never the whole series.
 *
 * - A series and the URL's `originalStart`: what they name now (`events.getInstance`, the sheet's
 *   own read). An occurrence that was edited or moved is drawn from a row of its own, at its new time,
 *   so that row is marked; an unedited one is the series' occurrence at that start. Until it has
 *   loaded, the series' occurrence at that start.
 * - A series named without a start shows its next occurrence (`occurrenceToOpen`, as its sheet works it
 *   out), so its series is read for it, and nothing is marked until it has loaded.
 * - `start` is where the occurrence is drawn, as FullCalendar gives it: an all-day one's local
 *   midnight, not its original start (the name of its day, @common/all-day).
 * - Anything else is marked by its id.
 */
export function useSelectedOccurrence(
  sheetId: string | undefined,
  originalStart: string | undefined,
  now: Date,
): { id: string | undefined; start: Date | undefined } {
  const event = sheetId !== undefined && isId('event', sheetId) ? sheetId : undefined;
  // a deleted event is gone for good, as the sheet reads it: no retries
  const retry = (failures: number, error: unknown) =>
    ipcErrorCode(error) !== 'not_found' && failures < 3;
  const instance = useQuery({
    ...eventInstanceQuery({
      eventId: event as EventId,
      originalStart: originalStart ? new Date(originalStart) : undefined,
    }),
    enabled: event !== undefined && originalStart !== undefined,
  }).data;
  const series = useQuery({
    ...trpc.events.get.queryOptions({ id: event as EventId }),
    // read with the URL's start too, as the sheet reads it (so it is primed): it says how the
    // start is drawn until the instance has loaded
    enabled: event !== undefined,
    retry,
  }).data;

  if (event === undefined) return { id: sheetId, start: undefined };
  if (originalStart !== undefined) {
    // until it has loaded, the series' occurrence at that start, where it is drawn
    if (!instance) {
      const at = new Date(originalStart);
      return { id: event, start: series ? instanceStart(series, instanceName(series, at)) : at };
    }
    const shown = instance.event;
    return { id: shown.id, start: shown.recurrenceRule ? instance.start : undefined };
  }
  if (!series) return { id: undefined, start: undefined };
  return {
    id: event,
    start: series.recurrenceRule ? instanceStart(series, occurrenceToOpen(series, now)) : undefined,
  };
}
