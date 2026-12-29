import { useMemo } from 'react';
import type { ProjectId } from '@common/ids';
import { toDateString } from '@common/dates';
import type { DateString, ExternalRef, ProjectStatus } from '@common/types';
import { toast } from '@renderer/components';
import { ipc } from '@renderer/ipc';
import { usePageCall } from '@renderer/shared/hooks/use-page-call';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useMoveToTrash } from '@renderer/shared/hooks/use-move-to-trash';
import { useUndoStack } from '@renderer/keyboard';
import { isSynced } from '@renderer/features/tasks/api/queries';

/** What an action needs of a project: core's row, or any read that has these. */
export interface ProjectRef {
  id: ProjectId;
  title: string;
  external?: Pick<ExternalRef, 'state'> | null;
  favoritedAt?: Date | null;
  // what a change replaces, so ⌘Z can put it back: a listed row and the project's page have them
  // all; a read without one makes that change one ⌘Z can't take back
  status?: ProjectStatus;
  startDate?: DateString | null;
  dueDate?: DateString | null;
  color?: string | null;
}

/** The fields `projects.update` writes; null clears one. The dates are days, as YYYY-MM-DD. */
export interface ProjectFields {
  title?: string;
  description?: string | null;
  startDate?: DateString | null;
  dueDate?: DateString | null;
  color?: string | null;
}

/**
 * What the projects pages do to a project. Each write refetches what it changed through its
 * `changed`; a failure shows the error toast. A change to its status, dates, colour or name goes
 * on the app's undo stack, as a task's does, so ⌘Z takes it back. A synced (Linear) project's fields belong to its
 * provider, so writes to them are refused up front with the words core would use; favoriting it
 * still works.
 */
export interface ProjectActions {
  setStatus(project: ProjectRef, status: ProjectStatus): void;
  update(project: ProjectRef, fields: ProjectFields): void;
  setFavorite(project: ProjectRef, favorite: boolean): void;
  /** to the trash, asking first when the setting says so, with the Undo toast */
  trash(project: ProjectRef): Promise<boolean>;
  // on a selection (the list's selection bar and keys), one call per project, as there are no
  // bulk project routes
  /** sets every project's status; none is changed when one is synced */
  setStatusOf(projects: readonly ProjectRef[], status: ProjectStatus): void;
  /** sets every project's due date (the day `date` falls on), or clears it; none when one is synced */
  setDueDateOf(projects: readonly ProjectRef[], date: Date | null): void;
  /** favorites them all, or unfavorites them all when every one is a favorite already */
  toggleFavorite(projects: readonly ProjectRef[]): void;
  /** to the trash, asking once; none moves when one is synced */
  trashAll(projects: readonly ProjectRef[]): Promise<boolean>;
}

/** Why a synced project's fields can't change here (core's external_read_only). */
export const SYNCED_PROJECT = {
  title: 'This project is synced from Linear',
  description: 'Change it there.',
};

// the fields of `projects.update` ⌘Z can put back, each with what its change is called. A
// description isn't one: the editor it is written in has its own undo
const UNDOABLE_FIELDS = {
  title: 'Project renamed',
  startDate: 'Project start date changed',
  dueDate: 'Project due date changed',
  color: 'Project color changed',
} as const satisfies Partial<Record<keyof ProjectFields, string>>;

export function useProjectActions(): ProjectActions {
  const showError = useMutationErrorToast();
  const pageCall = usePageCall();
  const moveToTrash = useMoveToTrash();
  const undoStack = useUndoStack();
  return useMemo(() => {
    const editable = (project: ProjectRef) => {
      if (!isSynced(project)) return true;
      toast({ tone: 'error', ...SYNCED_PROJECT });
      return false;
    };
    // runs a write and, once it is made, puts how to take it back on the undo stack (when the
    // projects carried what it replaced: `restore` is null otherwise)
    const write = (
      call: Promise<unknown>,
      action: string,
      label: string,
      restore: (() => Promise<unknown>) | null,
    ) => {
      call.then(
        () => {
          if (restore) undoStack.push({ label, undo: () => restore().then(() => undefined) });
        },
        (error: unknown) => showError(error, action),
      );
    };
    const restoreStatus = (projects: readonly ProjectRef[]) => {
      const before = projects.map(({ id, status }) => ({ id, status }));
      if (!before.every((project) => project.status !== undefined)) return null;
      return () =>
        Promise.all(
          before.map(({ id, status }) => ipc.projects.updateStatus.mutate({ id, status: status! })),
        );
    };
    return {
      setStatus(project, status) {
        if (!editable(project)) return;
        write(
          ipc.projects.updateStatus.mutate({ id: project.id, status }),
          "Couldn't change the project's status",
          'Project status changed',
          restoreStatus([project]),
        );
      },
      update(project, fields) {
        if (!editable(project)) return;
        const changed = Object.keys(fields) as (keyof ProjectFields)[];
        // every field it changes must be one ⌘Z can put back, with its old value at hand
        const before: ProjectFields = {};
        let undoable = changed.length > 0;
        for (const field of changed) {
          if (field === 'description' || project[field] === undefined) undoable = false;
          else Object.assign(before, { [field]: project[field] });
        }
        const only = changed.length === 1 ? changed[0] : undefined;
        write(
          // a name is saved as it is left, so perhaps as its page goes
          ipc.projects.update.mutate({ id: project.id, ...fields }, pageCall),
          "Couldn't save the project",
          only && only !== 'description' ? UNDOABLE_FIELDS[only] : 'Project changed',
          undoable ? () => ipc.projects.update.mutate({ id: project.id, ...before }) : null,
        );
      },
      setFavorite(project, favorite) {
        ipc.projects.setFavorite
          .mutate({ id: project.id, favorite })
          .catch((error: unknown) =>
            showError(error, `Couldn't ${favorite ? 'favorite' : 'unfavorite'} the project`),
          );
      },
      trash: (project) => moveToTrash([project]),
      setStatusOf(projects, status) {
        if (!projects.every(editable)) return;
        write(
          Promise.all(projects.map(({ id }) => ipc.projects.updateStatus.mutate({ id, status }))),
          "Couldn't change the projects' status",
          'Project status changed',
          restoreStatus(projects),
        );
      },
      setDueDateOf(projects, date) {
        if (!projects.every(editable)) return;
        const dueDate = date ? toDateString(date) : null;
        const before = projects.map((project) => ({ id: project.id, dueDate: project.dueDate }));
        write(
          Promise.all(projects.map(({ id }) => ipc.projects.update.mutate({ id, dueDate }))),
          "Couldn't change the projects' due date",
          UNDOABLE_FIELDS.dueDate,
          before.every((project) => project.dueDate !== undefined)
            ? () => Promise.all(before.map((project) => ipc.projects.update.mutate(project)))
            : null,
        );
      },
      toggleFavorite(projects) {
        const favorite = !projects.every((project) => project.favoritedAt);
        Promise.all(
          projects.map(({ id }) => ipc.projects.setFavorite.mutate({ id, favorite })),
        ).catch((error: unknown) =>
          showError(error, `Couldn't ${favorite ? 'favorite' : 'unfavorite'} the projects`),
        );
      },
      async trashAll(projects) {
        if (!projects.every(editable)) return false;
        return moveToTrash(projects);
      },
    };
  }, [showError, moveToTrash, undoStack, pageCall]);
}
