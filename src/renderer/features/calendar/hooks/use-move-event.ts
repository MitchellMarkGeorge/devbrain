import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { EventId } from '@common/ids';
import { originalStartFromDate, originalStartOf } from '@common/original-starts';
import type { Event, OriginalStart } from '@common/types';
import { formatTimeRange, useFormat, type CalendarViewChange } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useUndoStack } from '@renderer/keyboard';
import type { EventInputProps } from '@renderer/shared/lib/calendar';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { cachedTiming, patchEventInCaches } from '../api/grid-cache';
import {
  eventTiming,
  heldItemOf,
  undoEventMove,
  undoKeepsRow,
  type HeldItem,
} from '../lib/grid-change';
import { seriesOccurrenceOf, type EventTarget, type OccurrenceScope } from '../lib/occurrence';
import { dayText, runEdit, useEventActions } from './use-event-actions';

/** Where an event moved on the grid went, for the page to follow it with its sheet. */
export interface EventMoved {
  /** the item dragged, as it was before: its id, and for a series' occurrence its original start */
  from: { id: EventId; start?: OriginalStart };
  /** the event that now holds it, and for a series moved as a whole the occurrence's new start */
  to: { id: EventId; start?: OriginalStart };
}

/**
 * Saves an event moved or resized on the grid, as the event sheet saves a new time: a one-off at
 * once; an occurrence of a series after asking "This event" or "All events" ("This and following"
 * is the sheet's alone, as a split series can't be undone).
 *
 * The event shows where it was let go from that frame on, everywhere:
 *
 * - a one-off's new timing is written to the cached rows as it is sent (`patchEventInCaches`), so
 *   the grid, the agenda and its sheet show it at once, and put back if the write fails;
 * - a series' occurrence is held where it was let go (`held`, which the page draws with
 *   `withHeld`) while the question is open and until the rows read after the save are drawn: what
 *   the save writes is core's to work out. It goes back if the question is cancelled or the write
 *   fails.
 *
 * Once saved, ⌘Z takes it back with the same scope (`undoEventMove`), written to the cached rows
 * too where it only puts a row's timing back (`undoKeepsRow`), and `onMoved` says where it went.
 */
export function useMoveEvent(onMoved?: (moved: EventMoved) => void) {
  const queryClient = useQueryClient();
  const actions = useEventActions();
  const undoStack = useUndoStack();
  const { timeFormat } = useFormat();
  const showError = useMutationErrorToast();
  const [held, setHeld] = useState<HeldItem | null>(null);

  const move = useCallback(
    async ({ event, oldEvent, revert }: CalendarViewChange) => {
      const props = oldEvent.props as Partial<EventInputProps>;
      // held from the drop: reading the row below already leaves time for the grid's to be read again
      const holding = heldItemOf({ event, oldEvent });
      setHeld(holding);
      // a later drag's hold is its own to let go
      const release = () => setHeld((current) => (current === holding ? null : current));
      let notSaved = () => {
        revert();
        release();
      };
      let row: Event;
      try {
        row = await queryClient.query(trpc.events.get.queryOptions({ id: oldEvent.id as EventId }));
      } catch (error) {
        notSaved();
        showError(error, 'Couldn’t move the event');
        return;
      }
      // an occurrence drawn from the series' rule is named by its original start: the time it was
      // drawn at, or for an all-day series that day
      const original = props.occurrenceOf
        ? originalStartFromDate(oldEvent.allDay, oldEvent.start)
        : undefined;
      const movedTo = originalStartFromDate(event.allDay, event.start);
      const target: EventTarget = original
        ? { event: row, occurrenceStart: original }
        : { event: row };
      const patch = eventTiming(event);
      const before = eventTiming(oldEvent);
      if (!seriesOccurrenceOf(target)) {
        // a one-off: its rows show the new timing from here on, so nothing is left to hold
        const rollback = await patchEventInCaches(queryClient, row.id, cachedTiming(patch));
        release();
        notSaved = () => {
          rollback();
          revert();
        };
      }
      const summary = event.allDay
        ? dayText(event.start)
        : `${dayText(event.start)}, ${formatTimeRange(event.start, event.end ?? event.start, timeFormat)}`;

      await actions.edit(target, patch, {
        summary,
        scopes: ['this', 'all'] satisfies OccurrenceScope[],
        onNotSaved: () => notSaved(),
        onSaved: (saved, scope) => {
          // let go once the rows the save changed are read and drawn; until then the occurrence
          // is still among the old ones, where it was
          void queryClient
            .invalidateQueries({ queryKey: trpc.events.listForCalendar.pathKey() })
            .finally(release);
          const undo = undoEventMove(saved, scope, movedTo, before);
          undoStack.push({
            label: `Moved “${event.title}”`,
            // shown at once where the row's old timing is all it puts back, as the move was
            undo: async () => {
              const rollback = undoKeepsRow(saved, scope)
                ? await patchEventInCaches(queryClient, saved.id, cachedTiming(before))
                : undefined;
              try {
                await runEdit(undo);
              } catch (error) {
                rollback?.();
                showError(error, 'Couldn’t undo the move');
              }
            },
          });
          onMoved?.({
            from: { id: oldEvent.id as EventId, start: original },
            to: {
              id: saved.id,
              start: saved.recurrenceRule
                ? scope === 'all'
                  ? movedTo
                  : originalStartOf(saved)
                : undefined,
            },
          });
        },
      });
    },
    [queryClient, actions, undoStack, timeFormat, showError, onMoved],
  );
  return { move, held };
}
