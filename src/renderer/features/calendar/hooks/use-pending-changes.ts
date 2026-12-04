import { useCallback, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { CalendarViewChange } from '@renderer/components';
import { pendingChangeOf, type PendingChange } from '../lib/grid-change';

/**
 * The changes made on the grid whose saves the rows read don't show yet, for the page to draw
 * each item where it was let go (`withPendingChanges`). `track` adds a change from the drop and
 * returns what settles it: at once (`settle()`: the change was cancelled or failed, and the page
 * put the item back), or once the reads under `queryKey` have been read again and drawn
 * (`settle(queryKey)`: it was saved, and they have the item where it is now).
 */
export function usePendingChanges() {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<readonly PendingChange[]>([]);
  const track = useCallback(
    (change: Pick<CalendarViewChange, 'event' | 'oldEvent'>) => {
      const added = pendingChangeOf(change);
      setPending((changes) => [...changes, added]);
      const done = () => setPending((changes) => changes.filter((other) => other !== added));
      return (queryKey?: QueryKey) => {
        if (!queryKey) return done();
        void queryClient.invalidateQueries({ queryKey }).finally(done);
      };
    },
    [queryClient],
  );
  return { pending, track };
}

export type TrackChange = ReturnType<typeof usePendingChanges>['track'];
