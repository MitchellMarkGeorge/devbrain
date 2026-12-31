import { useContext, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { EventId, ProjectId, TaskId } from '@common/ids';
import { toDateString } from '@common/dates';
import {
  TaskStatus,
  type DateString,
  type ExternalRef,
  type OriginalStart,
  type SettablePriority,
  type TaskPriority,
} from '@common/types';
import { toast } from '@renderer/components';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useMoveToTrash } from '@renderer/shared/hooks/use-move-to-trash';
import { useCommandShortcut, useUndoStack, type Undoable } from '@renderer/keyboard';
import { showUndoToast } from '@renderer/shared/lib/undo-toast';
import { leavesView } from '../lib/leaves-view';
import { TasksSearchContextOrNull } from './use-tasks-search';
import { isSynced, patchTaskInCaches, type TaskPatch } from '../api/queries';

/** What an action needs of a task: core's row, or any read that has these. */
export interface TaskRef {
  id: TaskId;
  title: string;
  external?: Pick<ExternalRef, 'state'> | null;
  favoritedAt?: Date | null;
  // what a change replaces, so ⌘Z can put it back: a listed row has them all; a read without one
  // (a pill's summary) makes that change one ⌘Z can't take back
  status?: TaskStatus;
  // when a completed task was completed, which putting its status back keeps
  completedAt?: Date | null;
  priority?: TaskPriority;
  dueDate?: DateString | null;
  startDate?: DateString | null;
  projectId?: ProjectId | null;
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

/** How a change is taken back: its toast's words and the writes that put the old values back. */
interface UndoPlan {
  label: string;
  restore: () => Promise<unknown>;
}

/**
 * The writes that put `field` back on each task as it was, or null when a task doesn't carry it
 * (then the change can't be undone).
 */
function restoreOf<Field extends 'status' | 'priority' | 'dueDate' | 'startDate' | 'projectId'>(
  tasks: readonly TaskRef[],
  field: Field,
  write: (id: TaskId, value: NonNullable<TaskRef[Field]> | null) => Promise<unknown>,
): (() => Promise<unknown>) | null {
  if (!tasks.every((task) => task[field] !== undefined)) return null;
  const before = tasks.map((task) => [task.id, task[field] ?? null] as const);
  return () => Promise.all(before.map(([id, value]) => write(id, value as never)));
}

const STATUS_DONE: Partial<Record<TaskStatus, string>> = {
  [TaskStatus.COMPLETED]: 'Completed',
  [TaskStatus.CANCELLED]: 'Canceled',
};

export function useTaskActions(): TaskActions {
  const { ipc } = useWorkspaceApi();
  const queryClient = useQueryClient();
  const showError = useMutationErrorToast();
  const moveToTrash = useMoveToTrash();
  const undoStack = useUndoStack();
  const undoKeys = useCommandShortcut('app.undo');
  // the tasks view the action was taken in, if any (the tasks page, Focus, a project's Tasks tab):
  // whether a change takes the row out of it
  const view = useContext(TasksSearchContextOrNull);

  return useMemo(() => {
    // refuses a write to a synced task's mirrored fields before it is tried
    const editable = (tasks: readonly TaskRef[]) => {
      if (!tasks.some(isSynced)) return true;
      toast({
        tone: 'error',
        title: 'This task is synced from Linear',
        description: 'Change it there, or detach it to edit it here.',
      });
      return false;
    };

    async function write(
      tasks: readonly TaskRef[],
      patch: TaskPatch,
      action: string,
      call: () => Promise<unknown>,
      optimistic = true,
      undo: UndoPlan | null = null,
    ) {
      if (tasks.length === 0) return;
      const ids = tasks.map((task) => task.id);
      const rollback = optimistic ? await patchTaskInCaches(queryClient, ids, patch) : () => {};
      try {
        await call();
      } catch (error) {
        rollback();
        showError(error, action);
        return;
      }
      if (!undo) return;
      // ⌘Z takes it back wherever it was made
      // an undo that fails throws, for whoever asked for it (⌘Z, the toast's Undo) to say so
      const entry: Undoable = {
        label: undo.label,
        undo: () => undo.restore().then(() => undefined),
      };
      undoStack.push(entry);
      // the row left the view it was changed in: say so, with Undo; one that stays shows it itself
      if (view && leavesView(view.resolved, patch, view.project)) {
        showUndoToast(undoStack, entry, {
          title: undo.label,
          description: tasks.length === 1 ? tasks[0].title : `${tasks.length} tasks`,
          keys: undoKeys,
          onError: (error) => showError(error, "Couldn't undo the change"),
        });
      }
    }

    const plan = (label: string, restore: (() => Promise<unknown>) | null) =>
      restore ? { label, restore } : null;

    const ids = (tasks: readonly TaskRef[]) => tasks.map((task) => task.id);

    const setFavorite = (tasks: readonly TaskRef[], favorite: boolean) =>
      write(
        tasks,
        { favoritedAt: favorite ? new Date() : null },
        `Couldn't ${favorite ? 'favorite' : 'unfavorite'} ${noun(tasks)}`,
        () => Promise.all(tasks.map(({ id }) => ipc.tasks.setFavorite.mutate({ id, favorite }))),
      );

    return {
      setStatus(tasks, status) {
        if (!editable(tasks)) return;
        write(
          tasks,
          { status },
          `Couldn't change the status of ${noun(tasks)}`,
          () =>
            tasks.length === 1
              ? ipc.tasks.updateStatus.mutate({ id: tasks[0].id, status })
              : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { status } }),
          true,
          plan(
            STATUS_DONE[status] ?? 'Status changed',
            restoreOf(tasks, 'status', (id, value) => {
              // completed again at the time it was, not at the time of the undo
              const completedAt =
                value === TaskStatus.COMPLETED
                  ? tasks.find((task) => task.id === id)?.completedAt
                  : null;
              return ipc.tasks.updateStatus.mutate({
                id,
                status: value as TaskStatus,
                ...(completedAt && { completedAt }),
              });
            }),
          ),
        );
      },
      setPriority(tasks, priority) {
        if (!editable(tasks)) return;
        write(
          tasks,
          { priority },
          `Couldn't change the priority of ${noun(tasks)}`,
          () =>
            tasks.length === 1
              ? ipc.tasks.update.mutate({ id: tasks[0].id, priority })
              : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { priority } }),
          true,
          plan(
            'Priority changed',
            restoreOf(tasks, 'priority', (id, value) =>
              ipc.tasks.update.mutate({ id, priority: value as SettablePriority }),
            ),
          ),
        );
      },
      setDueDate(tasks, date) {
        if (!editable(tasks)) return;
        const dueDate = date && toDateString(date);
        write(
          tasks,
          { dueDate },
          `Couldn't change the due date of ${noun(tasks)}`,
          () =>
            tasks.length === 1
              ? ipc.tasks.update.mutate({ id: tasks[0].id, dueDate })
              : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { dueDate } }),
          true,
          plan(
            dueDate ? 'Due date changed' : 'Due date cleared',
            restoreOf(tasks, 'dueDate', (id, value) =>
              ipc.tasks.update.mutate({ id, dueDate: value as DateString | null }),
            ),
          ),
        );
      },
      setStartDate(task, date) {
        if (!editable([task])) return;
        const startDate = date && toDateString(date);
        write(
          [task],
          { startDate },
          "Couldn't change the start date",
          () => ipc.tasks.update.mutate({ id: task.id, startDate }),
          true,
          // undone as a due date is: both changed in the dates' picker, ⌘Z put back only the due
          // date, and left the new start
          plan(
            startDate ? 'Start date changed' : 'Start date cleared',
            restoreOf([task], 'startDate', (id, value) =>
              ipc.tasks.update.mutate({ id, startDate: value as DateString | null }),
            ),
          ),
        );
      },
      setProject(tasks, projectId) {
        if (!editable(tasks)) return;
        // not optimistic: the row's project pill needs the project's name and colour
        write(
          tasks,
          { projectId },
          `Couldn't move ${noun(tasks)}`,
          () =>
            tasks.length === 1
              ? ipc.tasks.updateProject.mutate({ id: tasks[0].id, projectId })
              : ipc.tasks.updateMany.mutate({ ids: ids(tasks), patch: { projectId } }),
          false,
          plan(
            projectId ? 'Moved to another project' : 'Removed from its project',
            restoreOf(tasks, 'projectId', (id, value) =>
              ipc.tasks.updateProject.mutate({ id, projectId: value as ProjectId | null }),
            ),
          ),
        );
      },
      setEventLink(tasks, link) {
        // not optimistic: a list of an instance's tasks is read by its link, so the rows move
        // between lists once the write lands and the lists refetch
        return write(
          tasks,
          {},
          `Couldn't move ${noun(tasks)}`,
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
        // a synced task is its provider's to remove: said at once, not after the confirmation
        if (!editable(tasks)) return Promise.resolve(false);
        return moveToTrash(tasks.map(({ id, title }) => ({ id, title })));
      },
    };
  }, [ipc, queryClient, showError, moveToTrash, undoStack, undoKeys, view]);
}
