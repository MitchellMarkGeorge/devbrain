import { useCallback, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { CalendarViewChange } from '@renderer/components';
import { heldItemOf, type HeldItem } from '../lib/grid-change';

/**
 * The items let go on the grid whose saves the rows read don't show yet, for the page to draw
 * where they were let go (`withHeld`). `hold` holds a change's item from the drop and returns
 * what lets it go: at once (`release()`: the change was cancelled or failed, and the page put it
 * back), or once the reads under `queryKey` have been read again and drawn (`release(queryKey)`:
 * it was saved, and they hold it where it is now).
 */
export function useHeldItems() {
  const queryClient = useQueryClient();
  const [held, setHeld] = useState<readonly HeldItem[]>([]);
  const hold = useCallback(
    (change: Pick<CalendarViewChange, 'event' | 'oldEvent'>) => {
      const item = heldItemOf(change);
      setHeld((items) => [...items, item]);
      const letGo = () => setHeld((items) => items.filter((other) => other !== item));
      return (queryKey?: QueryKey) => {
        if (!queryKey) return letGo();
        void queryClient.invalidateQueries({ queryKey }).finally(letGo);
      };
    },
    [queryClient],
  );
  return { held, hold };
}

export type HoldItem = ReturnType<typeof useHeldItems>['hold'];
