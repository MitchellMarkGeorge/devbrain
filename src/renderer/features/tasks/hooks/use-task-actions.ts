import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { EventId, ProjectId, TaskId } from '@common/ids';
import { toDateString } from '@common/dates';
import type { ExternalRef, SettablePriority, TaskStatus, OriginalStart } from '@common/types';
import { toast } from '@renderer/components';
import { ipc } from '@renderer/ipc';
import { mutationErrorCopy, useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useMoveToTrash } from '@renderer/shared/hooks/use-move-to-trash';
import { isSynced, patchTaskInCaches, type TaskPatch } from '../api/queries';

/** What an action needs of a task: core's row, or any read that has these. */
export interface TaskRef {
  id: TaskId;
  title: string;
  external?: Pick<ExternalRef, 'state'> | null;
  favoritedAt?: Date | null;
}

/**
 * What the tasks pages do to tasks, on one task or a selection: one call for one task, the bulk
 * route (`tasks.updateMany`, all or nothing) for several. Status, priority and favorite are
 * optimistic (the rows change at once, and change back if the write fails); a failure shows the
 * error toast. A synced task's fields belong to its provider, so writes to them are refused up
 * front with the same words core would use.
 */
export interface TaskActions {
  setStatus(tasks: readonly TaskRef[], status: TaskStatus): void;
  setPriority(tasks: readonly TaskRef[], priority: SettablePriority): void;
  /** sets the day `dueDate` falls on (a picker's date), or clears it with null */
  setDueDate(tasks: readonly TaskRef[], dueDate: Date | null): void;
  /** sets the day `startDate` falls on, or clears it with null */
  setStartDate(task: TaskRef, startDate: Date | null): void;
  setProject(tasks: readonly TaskRef[], projectId: ProjectId | null): void;
  /** favorites them all, or unfavorites them all when every one is a favorite already */
  toggleFavorite(tasks: readonly TaskRef[]): void;
  setFavorite(tasks: readonly TaskRef[], favorite: boolean): void;
  /**
   * links them all to one instance of an event (an EventRef), in place of what they link to: a
   * link is DevBrain's, so a synced task takes one too. Resolves once every write has settled.
   */
  setEventLink(
    tasks: readonly TaskRef[],
    link: { linkedEventId: EventId; linkedEventOriginalStart: OriginalStart },
  ): Promise<void>;
  /** to the trash, asking first when the setting says so, with the Undo toast */
  trash(tasks: readonly TaskRef[]): Promise<boolean>;
}

const noun = (tasks: readonly TaskRef[]) =>
  tasks.length === 1 ? 'the task' : `${tasks.length} tasks`;

export function useTaskActions(): TaskActions {
  const queryClient = useQueryClient();
  const showError = useMutationErrorToast();
  const moveToTrash = useMoveToTrash();

  return useMemo(() => {
    // refuses a write to a synced task's mirrored fields before it is tried
    const editable = (tasks: readonly TaskRef[]) => {
      if (!tasks.some(isSynced)) return true;
      const copy = mutationErrorCopy({
        data: { code: 'external_read_only', message: '', data: {} },
      });
      toast({ tone: 'error', title: copy.title, description: copy.description });
      return false;
    };

    async function write(
      tasks: readonly TaskRef[],
      patch: TaskPatch,
      action: string,
      call: () => Promise<unknown>,
      optimistic = true,
    ) {
      if (tasks.length === 0) return;
      const ids = tasks.map((task) => task.id);
      const rollback = optimistic ? await patchTaskInCaches(queryClient, ids, patch) : () => {};
      try {
        await call();
      } catch (error) {
        rollback();
        showError(error, action);
      }
    }

    const ids = (tasks: readonly TaskRef[]) => tasks.map((task) => task.id);

    const setFavorite = (tasks: readonly TaskRef[], favorite: boolean) =>
      write(
        tasks,
        { favoritedAt: favorite ? new Date() : null },
        `Couldn’t ${favorite ? 'favorite' : 'unfavorite'} ${noun(tasks)}`,
        () => Promise.all(tasks.map(({ id }) => ipc.tasks.setFavorite.mutate({ id, favorite }))),
      );

    return {
      setStatus(tasks, status) {
        if (!editable(tasks)) return;
        write(tasks, { status }, `Couldn’t change the status of ${noun(tasks)}`, () =>
          tasks.length === 1
            ? ipc.tasks.updateStatus.mutate({ id: tasks[0].id, status })
            : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { status } }),
        );
      },
      setPriority(tasks, priority) {
        if (!editable(tasks)) return;
        write(tasks, { priority }, `Couldn’t change the priority of ${noun(tasks)}`, () =>
          tasks.length === 1
            ? ipc.tasks.update.mutate({ id: tasks[0].id, priority })
            : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { priority } }),
        );
      },
      setDueDate(tasks, date) {
        if (!editable(tasks)) return;
        const dueDate = date && toDateString(date);
        write(tasks, { dueDate }, `Couldn’t change the due date of ${noun(tasks)}`, () =>
          tasks.length === 1
            ? ipc.tasks.update.mutate({ id: tasks[0].id, dueDate })
            : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { dueDate } }),
        );
      },
      setStartDate(task, date) {
        if (!editable([task])) return;
        const startDate = date && toDateString(date);
        write([task], { startDate }, 'Couldn’t change the start date', () =>
          ipc.tasks.update.mutate({ id: task.id, startDate }),
        );
      },
      setProject(tasks, projectId) {
        if (!editable(tasks)) return;
        // not optimistic: the row's project pill needs the project's name and colour
        write(
          tasks,
          {},
          `Couldn’t move ${noun(tasks)}`,
          () =>
            tasks.length === 1
              ? ipc.tasks.updateProject.mutate({ id: tasks[0].id, projectId })
              : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { projectId } }),
          false,
        );
      },
      setEventLink(tasks, link) {
        // not optimistic: a list of an instance's tasks is read by its link, so the rows move
        // between lists once the write lands and the lists refetch
        return write(
          tasks,
          {},
          `Couldn’t move ${noun(tasks)}`,
          () =>
            Promise.all(
              tasks.map(({ id }) =>
                ipc.tasks.updateLinks.mutate({ id, ...link, linkedNoteId: null }),
              ),
            ),
          false,
        );
      },
      setFavorite,
      toggleFavorite(tasks) {
        setFavorite(tasks, !tasks.every((task) => task.favoritedAt));
      },
      trash(tasks) {
        return moveToTrash(tasks.map(({ id, title }) => ({ id, title })));
      },
    };
  }, [queryClient, showError, moveToTrash]);
}
