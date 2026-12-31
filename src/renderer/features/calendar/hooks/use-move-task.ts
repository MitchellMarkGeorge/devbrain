import { useCallback } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { isId, type TaskId, type TimeBlockId } from '@common/ids';
import type { DateString } from '@common/types';
import {
  CALENDAR_DRAG_MINUTES,
  type CalendarViewChange,
  type CalendarViewEvent,
} from '@renderer/components';
import { patchTaskInCaches } from '@renderer/features/tasks/api/queries';
import { useUndoStack } from '@renderer/keyboard';
import { toDateString } from '@common/dates';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import type { TrackMove } from './use-pending-moves';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import type { WorkspaceApi } from '@renderer/ipc';

/** What a task's item dragged or resized on the calendar saves. */
export type TaskMove =
  /** time scheduled for a task, moved or resized */
  | { kind: 'retime'; id: TimeBlockId; startAt: Date; endAt: Date }
  /**
   * a task's chip on the day it is due, dragged onto the hours: an hour scheduled there. Its due
   * date stays as it is, as scheduling never changes it
   */
  | { kind: 'schedule'; taskId: TaskId; startAt: Date; endAt: Date }
  /** a task's chip dragged to another day: its due date, that day (YYYY-MM-DD) */
  | { kind: 'due'; taskId: TaskId; dueDate: DateString }
  /** time scheduled from a task's chip, taken back (only ever an undo) */
  | { kind: 'unschedule'; id: TimeBlockId };

const FAILED: Record<TaskMove['kind'], string> = {
  retime: "Couldn't move the time",
  schedule: "Couldn't schedule the time",
  due: "Couldn't change the due date",
  unschedule: "Couldn't unschedule the time",
};

/**
 * Saves a task's item moved or resized on the grid: time scheduled for it moved, its chip dragged
 * to another day (its due date), or its chip dragged onto the hours (an hour scheduled there, its
 * due date left as it was). The steps, in order:
 *
 * 1. Work out what the drag is (`taskMoveOf`); an item that isn't a task's goes back.
 * 2. Keep the item where it was let go (`track`, the page's `usePendingMoves`) while it saves.
 * 3. Save it. A save that fails puts the item back and shows the error toast.
 * 4. Once saved, let the item go when the rows that now hold it have been read again.
 * 5. Put it on the undo stack (⌘Z), which saves the move that takes it back (`undoTaskMove`).
 */
export function useMoveTask(track: TrackMove) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const queryClient = useQueryClient();
  const undoStack = useUndoStack();
  const showError = useMutationErrorToast();

  return useCallback(
    async ({ event, oldEvent, revert }: CalendarViewChange) => {
      // 1. what the drag is
      const move = taskMoveOf({ event });
      if (!move) return revert();

      // 2. kept where it was let go. A chip let go on the hours has no end of its own: it is
      // drawn as the hour it becomes
      const shown = move.kind === 'schedule' ? { ...event, end: move.endAt } : event;
      const settle = track({ event: shown, oldEvent });

      // 3. saved, or put back
      let created: TimeBlockId | undefined;
      try {
        created = await saveTaskMove(api, queryClient, move);
      } catch (error) {
        revert();
        settle();
        showError(error, FAILED[move.kind]);
        return;
      }

      // 4. let go: a due date is in the cached tasks already (`saveTaskMove`); scheduled time
      // once its rows are read again
      if (move.kind === 'due') settle();
      else settle(trpc.timeBlocks.pathKey());

      // 5. ⌘Z takes it back. An undo that fails throws to ⌘Z, which says so (AppWindow): caught
      // here, ⌘Z would also say it was undone
      const undo = undoTaskMove(move, oldEvent, created);
      undoStack.push({
        label: taskMoveLabel(move, event.title),
        undo: async () => {
          await saveTaskMove(api, queryClient, undo);
        },
      });
    },
    [api, trpc, queryClient, undoStack, showError, track],
  );
}

/**
 * The move a task's item dragged on the calendar makes, or null for an item that is not a task's
 * (the page then puts it back).
 */
export function taskMoveOf({ event }: Pick<CalendarViewChange, 'event'>): TaskMove | null {
  if (isId('timeBlock', event.id)) {
    // a stretch of time stays on the hours (`dropOn`), and FullCalendar always gives it an end
    if (event.allDay || !event.end) return null;
    return { kind: 'retime', id: event.id as TimeBlockId, startAt: event.start, endAt: event.end };
  }
  if (isId('task', event.id)) {
    const taskId = event.id as TaskId;
    if (!event.allDay) {
      return {
        kind: 'schedule',
        taskId,
        startAt: event.start,
        endAt: new Date(event.start.getTime() + CALENDAR_DRAG_MINUTES * 60_000),
      };
    }
    return {
      kind: 'due',
      taskId,
      dueDate: toDateString(event.start),
    };
  }
  return null;
}

/**
 * The move that takes `move` back: the time's old start and end, the old due day, or the time a
 * `schedule` created (`created`, its id) removed. `oldEvent` is the item as it was before the drag.
 */
export function undoTaskMove(
  move: TaskMove,
  oldEvent: CalendarViewEvent,
  created?: TimeBlockId,
): TaskMove {
  switch (move.kind) {
    case 'retime':
      return {
        kind: 'retime',
        id: move.id,
        startAt: oldEvent.start,
        endAt: oldEvent.end ?? move.endAt,
      };
    case 'schedule':
      if (!created) throw new Error(`No time was created for ${move.taskId}`);
      return { kind: 'unschedule', id: created };
    case 'due':
      return {
        kind: 'due',
        taskId: move.taskId,
        dueDate: toDateString(oldEvent.start),
      };
    case 'unschedule':
      throw new Error('Removing time from the grid is not undone here');
  }
}

/** What the undo stack calls a task's move: "Changed the time for "Fix login"" */
export function taskMoveLabel(move: TaskMove, title: string): string {
  switch (move.kind) {
    case 'retime':
      return `Changed the time for "${title}"`;
    case 'schedule':
      return `Scheduled time for "${title}"`;
    case 'due':
      return `Changed the due date of "${title}"`;
    case 'unschedule':
      return `Unscheduled time for "${title}"`;
  }
}

/**
 * Sends a task's move to core, and resolves to the id of the time a `schedule` created.
 * A due date also shows in every cached read of tasks as it is sent (`patchTaskInCaches`, as the
 * tasks pages change one) and is put back there if the write fails; the rest is drawn when its
 * rows are read again.
 */
async function saveTaskMove(
  { ipc }: WorkspaceApi,
  queryClient: QueryClient,
  move: TaskMove,
): Promise<TimeBlockId | undefined> {
  switch (move.kind) {
    case 'retime':
      await ipc.timeBlocks.update.mutate({
        id: move.id,
        startAt: move.startAt,
        endAt: move.endAt,
      });
      return undefined;
    case 'schedule': {
      const block = await ipc.timeBlocks.create.mutate({
        taskId: move.taskId,
        startAt: move.startAt,
        endAt: move.endAt,
      });
      return block.id;
    }
    case 'due': {
      const rollback = await patchTaskInCaches(queryClient, [move.taskId], {
        dueDate: move.dueDate,
      });
      try {
        await ipc.tasks.update.mutate({ id: move.taskId, dueDate: move.dueDate });
      } catch (error) {
        rollback();
        throw error;
      }
      return undefined;
    }
    case 'unschedule':
      await ipc.timeBlocks.delete.mutate({ id: move.id });
      return undefined;
  }
}
