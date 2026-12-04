import { useCallback } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { TimeBlockId } from '@common/ids';
import type { CalendarViewChange } from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { patchTaskInCaches } from '@renderer/features/tasks/api/queries';
import { useUndoStack } from '@renderer/keyboard';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { gridChangeLabel, gridWriteOf, undoOf, type GridWrite } from '../lib/grid-change';
import type { TrackChange } from './use-pending-changes';

const FAILED: Record<GridWrite['kind'], string> = {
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
 * 1. Work out what the drag writes (`gridWriteOf`); an item the grid doesn't save goes back.
 * 2. Keep the item where it was let go (`track`, the page's `usePendingChanges`) while it saves.
 * 3. Save it. A save that fails puts the item back and shows the error toast.
 * 4. Once saved, let the item go when the rows that now hold it have been read again.
 * 5. Put the change on the undo stack (⌘Z), which saves the write that takes it back (`undoOf`).
 */
export function useMoveTask(track: TrackChange) {
  const queryClient = useQueryClient();
  const undoStack = useUndoStack();
  const showError = useMutationErrorToast();

  return useCallback(
    async ({ event, oldEvent, revert }: CalendarViewChange) => {
      // 1. what the drag writes
      const write = gridWriteOf({ event });
      if (!write) return revert();

      // 2. kept where it was let go. A chip let go on the hours has no end of its own: it is
      // drawn as the hour it becomes
      const shown = write.kind === 'schedule' ? { ...event, end: write.endAt } : event;
      const settle = track({ event: shown, oldEvent });

      // 3. saved, or put back
      let created: TimeBlockId | undefined;
      try {
        created = await saveGridWrite(queryClient, write);
      } catch (error) {
        revert();
        settle();
        showError(error, FAILED[write.kind]);
        return;
      }

      // 4. let go: a due date is in the cached tasks already (`saveGridWrite`); scheduled time
      // once its rows are read again
      if (write.kind === 'due') settle();
      else settle(trpc.timeBlocks.pathKey());

      // 5. ⌘Z takes it back. An undo that fails shows its own toast, as ⌘Z only logs it
      const undo = undoOf(write, oldEvent, created);
      undoStack.push({
        label: gridChangeLabel(write, event.title),
        undo: async () => {
          try {
            await saveGridWrite(queryClient, undo);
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
 * Sends a write from the grid to core, and resolves to the id of the time a `schedule` created.
 * A due date also shows in every cached read of tasks as it is sent (`patchTaskInCaches`, as the
 * tasks pages change one) and is put back there if the write fails; the rest is drawn when its
 * rows are read again.
 */
async function saveGridWrite(
  queryClient: QueryClient,
  write: GridWrite,
): Promise<TimeBlockId | undefined> {
  switch (write.kind) {
    case 'retime':
      await ipc.timeBlocks.update.mutate({
        id: write.id,
        startAt: write.startAt,
        endAt: write.endAt,
      });
      return undefined;
    case 'schedule': {
      const block = await ipc.timeBlocks.create.mutate({
        taskId: write.taskId,
        startAt: write.startAt,
        endAt: write.endAt,
      });
      return block.id;
    }
    case 'due': {
      const rollback = await patchTaskInCaches(queryClient, [write.taskId], {
        dueDate: write.dueDate,
      });
      try {
        await ipc.tasks.update.mutate({ id: write.taskId, dueDate: write.dueDate });
      } catch (error) {
        rollback();
        throw error;
      }
      return undefined;
    }
    case 'unschedule':
      await ipc.timeBlocks.delete.mutate({ id: write.id });
      return undefined;
  }
}
