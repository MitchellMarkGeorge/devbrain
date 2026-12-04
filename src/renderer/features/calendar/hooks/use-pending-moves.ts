import { useCallback, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { CalendarViewChange } from '@renderer/components';
import { pendingMoveOf, type PendingMove } from '../lib/moves';

/**
 * The moves made on the calendar whose saves the rows read don't show yet, for the page to draw
 * each item where it was let go (`withPendingMoves`). `track` adds a move from the drop and
 * returns what settles it: at once (`settle()`: the move was cancelled or failed, and the page
 * put the item back), or once the reads under `queryKey` have been read again and drawn
 * (`settle(queryKey)`: it was saved, and they have the item where it is now).
 */
export function usePendingMoves() {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<readonly PendingMove[]>([]);
  const track = useCallback(
    (drag: Pick<CalendarViewChange, 'event' | 'oldEvent'>) => {
      const added = pendingMoveOf(drag);
      setPending((moves) => [...moves, added]);
      const done = () => setPending((moves) => moves.filter((other) => other !== added));
      return (queryKey?: QueryKey) => {
        if (!queryKey) return done();
        void queryClient.invalidateQueries({ queryKey }).finally(done);
      };
    },
    [queryClient],
  );
  return { pending, track };
}

export type TrackMove = ReturnType<typeof usePendingMoves>['track'];
