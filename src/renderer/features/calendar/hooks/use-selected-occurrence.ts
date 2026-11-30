import { useQuery } from '@tanstack/react-query';
import { isId, type EventId } from '@common/ids';
import { meetingToOpen } from '@common/meetings';
import { trpc } from '@renderer/ipc';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';

/**
 * What the grid marks as the sheet's item: the event or task, and of a repeating event the one
 * meeting the sheet shows, never the whole series. That is the URL's `originalStart`; a series named
 * without one shows its next meeting (`meetingToOpen`, as its sheet works it out), so its series is
 * read for it (the sheet's own read), and nothing is marked until it has loaded.
 */
export function useSelectedOccurrence(
  sheetId: string | undefined,
  originalStart: string | undefined,
  now: Date,
): { id: string | undefined; start: Date | undefined } {
  const bare = sheetId !== undefined && isId('event', sheetId) && originalStart === undefined;
  const event = useQuery({
    ...trpc.events.get.queryOptions({ id: sheetId as EventId }),
    enabled: bare,
    // a deleted event is gone for good, as the sheet reads it: no retries
    retry: (failures, error) => ipcErrorCode(error) !== 'not_found' && failures < 3,
  }).data;
  if (originalStart !== undefined) return { id: sheetId, start: new Date(originalStart) };
  if (!bare) return { id: sheetId, start: undefined };
  if (!event) return { id: undefined, start: undefined };
  return {
    id: sheetId,
    start: event.recurrenceRule ? meetingToOpen(event, now) : undefined,
  };
}
