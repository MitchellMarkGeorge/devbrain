import { useCallback } from 'react';
import { DateTime } from 'luxon';
import { useQueryClient } from '@tanstack/react-query';
import type { EventId } from '@common/ids';
import { originalStartFromDate, originalStartOf } from '@common/original-starts';
import type { Event, OriginalStart } from '@common/types';
import {
  formatTimeRange,
  useFormat,
  type CalendarViewChange,
  type CalendarViewEvent,
} from '@renderer/components';
import { useUndoStack } from '@renderer/keyboard';
import { toDateString } from '@common/dates';
import { type EventInputProps } from '@renderer/shared/lib/calendar';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { listedEvent } from '../api/queries';
import type { TrackMove } from './use-pending-moves';
import {
  planEdit,
  type EditCall,
  type EventPatch,
  type EventTarget,
  type OccurrenceScope,
} from '../lib/occurrence';
import { dayText, runEdit, useEventActions } from './use-event-actions';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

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
 * is the sheet's alone, as a split series can't be undone). The event stays where it was let go
 * (`track`, the page's `usePendingMoves`) from the drop until the rows read after the save are drawn,
 * and goes back if the question is cancelled or the write fails. Once saved, ⌘Z takes it back with
 * the same scope (`undoEventMove`), and `onMoved` says where it went.
 */
export function useMoveEvent(track: TrackMove, onMoved?: (moved: EventMoved) => void) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const queryClient = useQueryClient();
  const actions = useEventActions();
  const undoStack = useUndoStack();
  const { timeFormat } = useFormat();
  const showError = useMutationErrorToast();

  return useCallback(
    async ({ event, oldEvent, revert }: CalendarViewChange) => {
      const props = oldEvent.props as Partial<EventInputProps>;
      // pending from the drop, so rows read again before the save is drawn can't put it back
      const settle = track({ event, oldEvent });
      const notSaved = () => {
        revert();
        settle();
      };
      // the event itself, which the edit needs (whether it repeats, its rule, the series' own
      // start): the row the calendar drew it from, or read when no range read holds it
      const id = oldEvent.id as EventId;
      let row: Event;
      try {
        row =
          listedEvent(api, queryClient, id) ??
          (await queryClient.query(trpc.events.get.queryOptions({ id })));
      } catch (error) {
        notSaved();
        showError(error, "Couldn't move the event");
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
      const summary = event.allDay
        ? dayText(event.start)
        : `${dayText(event.start)}, ${formatTimeRange(event.start, event.end ?? event.start, timeFormat)}`;

      await actions.edit(target, patch, {
        summary,
        scopes: ['this', 'all'] satisfies OccurrenceScope[],
        onNotSaved: notSaved,
        onSaved: (saved, scope) => {
          // settled once the rows the save changed are read and drawn
          settle(trpc.events.listForCalendar.pathKey());
          const undo = undoEventMove(saved, scope, movedTo, before);
          undoStack.push({
            label: `Moved "${event.title}"`,
            // a failure throws to ⌘Z, which says so (AppWindow)
            undo: () => runEdit(api, undo).then(() => undefined),
          });
          onMoved?.({
            from: { id, start: original },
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
    [api, trpc, queryClient, actions, undoStack, timeFormat, showError, onMoved, track],
  );
}

/**
 * An event's timing as drawn, as the edit that puts it there: a timed one's start and end, an
 * all-day one's dates (the end exclusive). It stays timed or all-day: the grid lets neither cross.
 */
export function eventTiming(item: Pick<CalendarViewEvent, 'start' | 'end' | 'allDay'>): EventPatch {
  if (item.allDay) {
    const end = item.end ?? DateTime.fromJSDate(item.start).plus({ days: 1 }).toJSDate();
    return { startDate: toDateString(item.start), endDate: toDateString(end) };
  }
  return { startAt: item.start, endAt: item.end ?? new Date(item.start.getTime() + 60 * 60_000) };
}

/**
 * The edit that takes an event's move back, with the same scope: the event as saved (`saved`: the
 * one-off, the occurrence's own row for "This event", the series for "All events") dragged back
 * from where it went (`movedTo`, the occurrence's new original start: a day when all-day) to its
 * timing before (`before`).
 * "All events" moves the series back by as much, and its weekdays with it.
 */
export function undoEventMove(
  saved: Event,
  scope: OccurrenceScope,
  movedTo: OriginalStart,
  before: EventPatch,
): EditCall {
  if (scope === 'all' && saved.recurrenceRule) {
    return planEdit({ event: saved, occurrenceStart: movedTo }, 'all', before, saved);
  }
  return planEdit({ event: saved }, scope, before);
}
