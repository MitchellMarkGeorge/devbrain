import { useCallback, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { CalendarViewChange } from '@renderer/components';
import type { EventInput } from '@fullcalendar/react';
import { dateParam } from '@renderer/shared/lib/calendar';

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

/**
 * A move whose save is not yet in the rows read: from the drop, through a
 * series' question ("This event" or "All events"), until the rows read after the save are drawn.
 * The grid draws its item where it was let go meanwhile (`withPendingMoves`), so rows read again
 * in that time (another edit, a sync) can't put it back where it was.
 */
export interface PendingMove {
  /** the item dragged: its id, or for a series' occurrence the series' */
  id: string;
  /** for a series' occurrence, where it was drawn before the drag */
  from?: Date;
  start: Date;
  end: Date | null;
  allDay: boolean;
}

/** A drag on the calendar, as the pending move: the item, and where it was let go. */
export function pendingMoveOf({
  event,
  oldEvent,
}: Pick<CalendarViewChange, 'event' | 'oldEvent'>): PendingMove {
  const move: PendingMove = {
    id: event.id,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
  };
  if (oldEvent.props.occurrenceOf) move.from = oldEvent.start;
  return move;
}

/**
 * The calendar's items with those of the pending moves drawn where they were let go, and every other
 * item as it is (the same objects, and the same array when no pending move's item is among
 * them: once its save is read, an occurrence moved has another start or a row of its own, and a
 * task's chip dragged onto the hours is off its day).
 */
export function withPendingMoves(
  items: EventInput[],
  pending: readonly PendingMove[],
): EventInput[] {
  if (pending.length === 0) return items;
  let changed = false;
  const drawn = items.map((item) => {
    const id =
      (item.extendedProps as { occurrenceOf?: string } | undefined)?.occurrenceOf ?? item.id;
    // an item moved twice is where it was last let go
    const move = pending.filter((one) => one.id === id && isItemOf(item, one)).at(-1);
    if (!move) return item;
    changed = true;
    // an all-day item's start and end are days as text (`toEventInputs`), a timed one's instants
    const at = (date: Date) => (move.allDay ? dateParam(date) : date);
    const moved: EventInput = { ...item, allDay: move.allDay, start: at(move.start) };
    if (move.end) moved.end = at(move.end);
    else delete moved.end;
    return moved;
  });
  return changed ? drawn : items;
}

// whether the item is the move's: any with its id, or of a series the occurrence that was dragged
function isItemOf(item: EventInput, move: PendingMove): boolean {
  if (move.from === undefined) return true;
  return item.start instanceof Date
    ? item.start.getTime() === move.from.getTime()
    : item.start === dateParam(move.from);
}
