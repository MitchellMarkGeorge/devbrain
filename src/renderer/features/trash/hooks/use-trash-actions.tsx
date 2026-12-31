import { useCallback, useMemo } from 'react';
import { useMutation, useMutationState } from '@tanstack/react-query';
import type { ArchivedEntity, EmptyTrashResult, ExternalRef, TrashSelection } from '@common/types';
import { isId } from '@common/ids';
import { toast } from '@renderer/components';
import { useConfirm } from '@renderer/shared/hooks/use-confirm';
import { useConfirmRestore } from '@renderer/shared/hooks/use-confirm-restore';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import type { WorkspaceApi } from '@renderer/ipc';

// What Trash does to its rows (docs/deleting.md): restore one, delete one for good, or empty the
// whole trash; or restore or delete the selected rows together, in one call that core runs as one
// transaction (archive.restoreMany, archive.deleteMany). Each write goes straight to core; what it changed comes back in its `changed`, so
// the list refetches without help. Deleting asks first when `confirmBeforeDeleting` is on.

// `external`: a task's or project's link, so a restore that detaches it asks first
export type TrashEntry = Pick<ArchivedEntity, 'id' | 'entityType' | 'title'> & {
  external?: ExternalRef | null;
};

const NOUN = { tasks: 'task', projects: 'project', notes: 'note' } as const;
const PLACE = { tasks: 'Tasks', projects: 'Projects', notes: 'Notes' } as const;

/** What deleting an item does to what links to it, as the confirmation says it. */
export function deleteConsequence(item: TrashEntry): string {
  const title = `"${item.title}"`;
  switch (item.entityType) {
    case 'tasks':
      // a trashed row doesn't carry its subtasks' count: said as it applies, not as if it had some
      return `${title} will be removed from the trash for good. If it has subtasks, they go too. A note linked to it is kept, without the link.`;
    case 'projects':
      return `${title} will be removed from the trash for good. Its tasks and notes are kept and no longer belong to a project.`;
    case 'notes':
      return `${title} will be removed from the trash for good. Tasks linked to it are kept, without the link.`;
  }
}

async function restore({ ipc }: WorkspaceApi, item: TrashEntry): Promise<void> {
  const { id } = item;
  if (isId('task', id)) await ipc.archive.restoreTask.mutate({ id });
  else if (isId('project', id)) await ipc.archive.restoreProject.mutate({ id });
  else if (isId('note', id)) await ipc.archive.restoreNote.mutate({ id });
}

async function deleteForever({ ipc }: WorkspaceApi, item: TrashEntry): Promise<void> {
  const { id } = item;
  if (isId('task', id)) await ipc.tasks.delete.mutate({ id });
  else if (isId('project', id)) await ipc.projects.delete.mutate({ id });
  else if (isId('note', id)) await ipc.notes.delete.mutate({ id });
}

// Deleting one item for good runs as this mutation, from the moment it is confirmed, so Trash can
// leave out the rows still being deleted (useDeletingIds). Leaving the item's page is its first
// step: Trash is drawn before the delete is sent, and would otherwise draw the row, still in its
// cached list, until the delete's refetch lands.
const DELETE_FOREVER_KEY = ['trash', 'deleteForever'] as const;

interface Deletion extends RemoveOptions {
  item: TrashEntry;
}

// off the item's page first, if it is on one, then the delete
async function runDeletion(api: WorkspaceApi, { item, leave }: Deletion): Promise<void> {
  await leave?.();
  await deleteForever(api, item);
}

/**
 * The ids of the items whose delete for good (`remove`) is under way, from whichever page sent
 * it. Their rows are left out of Trash until it settles: gone once the list refetches, back if it
 * failed.
 */
export function useDeletingIds(): ReadonlySet<string> {
  const ids = useMutationState({
    filters: { mutationKey: DELETE_FOREVER_KEY, status: 'pending' },
    select: (mutation) => (mutation.state.variables as Deletion).item.id as string,
  });
  return useMemo(() => new Set(ids), [ids]);
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The rows counted by their kind when they are all one ("3 tasks"), else as items ("3 items"). */
export function countOf(items: readonly Pick<TrashEntry, 'entityType'>[]): string {
  const kinds = new Set(items.map((item) => item.entityType));
  const noun = kinds.size === 1 ? NOUN[items[0].entityType] : 'item';
  return plural(items.length, noun);
}

/** The rows' ids by kind, as archive.restoreMany and archive.deleteMany take them. */
export function selectionOf(items: readonly TrashEntry[]): TrashSelection {
  const selection: TrashSelection = { taskIds: [], projectIds: [], noteIds: [] };
  for (const { id } of items) {
    if (isId('task', id)) selection.taskIds.push(id);
    else if (isId('project', id)) selection.projectIds.push(id);
    else if (isId('note', id)) selection.noteIds.push(id);
  }
  return selection;
}

/** What deleting several items does to what links to them, as the confirmation says it. */
export function deleteAllConsequence(items: readonly TrashEntry[]): string {
  if (items.length === 1) return deleteConsequence(items[0]);
  const tasks = items.some((item) => item.entityType === 'tasks');
  return `${capitalize(countOf(items))} will be removed from the trash for good${
    tasks ? ', with the subtasks of any task' : ''
  }. Tasks and notes outside the trash that link to them are kept, without the link.`;
}

/** What emptying the trash did, in a toast's words: what went, and what stayed and why. */
export function emptyTrashSummary(result: EmptyTrashResult): {
  title: string;
  description?: string;
} {
  const deleted = result.taskIds.length + result.projectIds.length + result.noteIds.length;
  const notes: string[] = [];
  if (result.keptTaskIds.length > 0) {
    notes.push(
      `${plural(result.keptTaskIds.length, 'task')} stayed, as ${
        result.keptTaskIds.length === 1 ? 'it has' : 'they have'
      } subtasks outside the trash.`,
    );
  }
  if (result.filesNotRemoved.length > 0) {
    notes.push(
      `${plural(result.filesNotRemoved.length, 'note file')} couldn't be removed from the notes folder.`,
    );
  }
  return {
    title: deleted === 0 ? 'Nothing was deleted' : 'Deleted forever',
    description:
      [
        ...(deleted === 0 ? [] : [`${plural(deleted, 'item')}${notes.length > 0 ? '.' : ''}`]),
        ...notes,
      ].join(' ') || undefined,
  };
}

export interface RemoveOptions {
  /** leaves the item's page; resolves once the page left for is drawn */
  leave?: () => Promise<void>;
}

export interface TrashActions {
  /**
   * restores it, then offers to open it; resolves to whether it is back. One sync moved to the
   * trash comes back detached, after asking (`useConfirmRestore`)
   */
  restore(item: TrashEntry): Promise<boolean>;
  /**
   * deletes it for good, after asking; resolves to whether it went. The item's own page passes
   * `leave`, which runs once the delete is confirmed and before it is sent, and resolves once the
   * page left for is drawn: the page is gone before the item is, so nothing on screen asks main
   * for the deleted item again (a refetch that could only fail, and that the call waits for)
   */
  remove(item: TrashEntry, options?: RemoveOptions): Promise<boolean>;
  /** restores the selected rows, all or none, asking first as `restore` does; resolves to whether they are back */
  restoreAll(items: readonly TrashEntry[]): Promise<boolean>;
  /** deletes the selected rows for good, after asking once; resolves to whether the call went */
  removeAll(items: readonly TrashEntry[]): Promise<boolean>;
  /** deletes everything in the trash for good, after asking */
  empty(): Promise<void>;
  /** opens its page (read-only while it is in the trash) */
  open(item: TrashEntry): void;
}

export function useTrashActions(): TrashActions {
  const api = useWorkspaceApi();
  const { ipc } = api;
  const confirm = useConfirm();
  const confirmRestore = useConfirmRestore();
  const showError = useMutationErrorToast();
  const openEntity = useOpenEntity();

  const open = useCallback((item: TrashEntry) => openEntity({ id: item.id }), [openEntity]);
  // runs on after the page that sent it has gone (an item's page leaves before deleting)
  const { mutateAsync: runDelete } = useMutation({
    mutationKey: DELETE_FOREVER_KEY,
    mutationFn: (deletion: Deletion) => runDeletion(api, deletion),
  });

  return useMemo(() => {
    const actions: TrashActions = {
      open,
      async restore(item) {
        if (!(await confirmRestore([item]))) return false;
        try {
          await restore(api, item);
        } catch (error) {
          showError(error, `Couldn't restore the ${NOUN[item.entityType]}`);
          return false;
        }
        // one line of title; the name in the description (Toast.md)
        toast({
          tone: 'success',
          title: 'Restored',
          description: `"${item.title}" is back in ${PLACE[item.entityType]}.`,
          action: { label: 'Open', onClick: () => open(item) },
        });
        return true;
      },
      async remove(item, options = {}) {
        const noun = NOUN[item.entityType];
        const ok = await confirm({
          kind: 'delete',
          title: `Delete ${noun} forever?`,
          description: deleteConsequence(item),
          irreversible: true,
          // the words of what opened it: the row's, the bar's and the page's Delete forever
          actionLabel: 'Delete forever',
        });
        if (!ok) return false;
        // off the item's page first, its row already left out of Trash; a failure is then told
        // where the item still is, in Trash
        try {
          await runDelete({ item, leave: options.leave });
        } catch (error) {
          showError(error, `Couldn't delete the ${noun}`);
          return false;
        }
        toast({ tone: 'success', title: 'Deleted forever', description: item.title });
        return true;
      },
      async restoreAll(items) {
        if (items.length === 1) return actions.restore(items[0]);
        if (!(await confirmRestore(items))) return false;
        try {
          await ipc.archive.restoreMany.mutate(selectionOf(items));
        } catch (error) {
          showError(error, `Couldn't restore the ${plural(items.length, 'item')}`);
          return false;
        }
        toast({
          tone: 'success',
          title: 'Restored',
          description: `${capitalize(plural(items.length, 'item'))} are back where they were.`,
        });
        return true;
      },
      async removeAll(items) {
        if (items.length === 1) return actions.remove(items[0]);
        const ok = await confirm({
          kind: 'delete',
          title: `Delete ${countOf(items)} forever?`,
          description: deleteAllConsequence(items),
          irreversible: true,
          actionLabel: 'Delete forever',
        });
        if (!ok) return false;
        let result: EmptyTrashResult;
        try {
          result = await ipc.archive.deleteMany.mutate(selectionOf(items));
        } catch (error) {
          showError(error, `Couldn't delete the ${plural(items.length, 'item')}`);
          return false;
        }
        // what went, and what stayed and why (a task with live subtasks, a file left behind)
        toast({
          tone:
            result.keptTaskIds.length + result.filesNotRemoved.length > 0 ? 'warning' : 'success',
          ...emptyTrashSummary(result),
        });
        return true;
      },
      async empty() {
        const ok = await confirm({
          kind: 'delete',
          title: 'Empty the trash?',
          description:
            'Every task, project and note in the trash will be deleted for good. Items outside the trash that link to them are kept, without the link.',
          irreversible: true,
          actionLabel: 'Empty trash',
        });
        if (!ok) return;
        let result: EmptyTrashResult;
        try {
          result = await ipc.archive.emptyTrash.mutate();
        } catch (error) {
          showError(error, "Couldn't empty the trash");
          return;
        }
        const summary = emptyTrashSummary(result);
        toast({
          tone:
            result.keptTaskIds.length + result.filesNotRemoved.length > 0 ? 'warning' : 'success',
          ...summary,
        });
      },
    };
    return actions;
  }, [api, ipc, confirm, confirmRestore, showError, open, runDelete]);
}
