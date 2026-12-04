import { useCallback } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { TimeBlockId } from '@common/ids';
import type { CalendarViewChange } from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { patchTaskInCaches } from '@renderer/features/tasks/api/queries';
import { useUndoStack } from '@renderer/keyboard';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { taskMoveLabel, taskMoveOf, undoTaskMove, type TaskMove } from '../lib/moves';
import type { TrackMove } from './use-pending-moves';

const FAILED: Record<TaskMove['kind'], string> = {
  retime: 'Couldn’t move the time',
  schedule: 'Couldn’t schedule the time',
  due: 'Couldn’t change the due date',
  unschedule: 'Couldn’t unschedule the time',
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
        created = await saveTaskMove(queryClient, move);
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

      // 5. ⌘Z takes it back. An undo that fails shows its own toast, as ⌘Z only logs it
      const undo = undoTaskMove(move, oldEvent, created);
      undoStack.push({
        label: taskMoveLabel(move, event.title),
        undo: async () => {
          try {
            await saveTaskMove(queryClient, undo);
          } catch (error) {
            showError(error, 'Couldn’t undo the change');
          }
        },
      });
    },
    [queryClient, undoStack, showError, track],
  );
}

/**
 * Sends a task's move to core, and resolves to the id of the time a `schedule` created.
 * A due date also shows in every cached read of tasks as it is sent (`patchTaskInCaches`, as the
 * tasks pages change one) and is put back there if the write fails; the rest is drawn when its
 * rows are read again.
 */
async function saveTaskMove(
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
