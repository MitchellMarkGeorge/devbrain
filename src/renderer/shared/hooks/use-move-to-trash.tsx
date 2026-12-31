import { useCallback } from 'react';
import { isId, type NoteId, type ProjectId, type TaskId } from '@common/ids';
import type { TrashSelection } from '@common/types';
import { useCommandShortcut, useUndoStack, type Undoable } from '@renderer/keyboard';
import { useConfirm } from './use-confirm';
import { useMutationErrorToast } from '../lib/mutation-errors';
import { TrashPreview } from '../components/TrashPreview';
import { showUndoToast } from '../lib/undo-toast';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import type { WorkspaceApi } from '@renderer/ipc';

/** What can be moved to the trash: a task, project or note, by its prefixed id. */
export interface TrashItem {
  id: TaskId | ProjectId | NoteId;
  title: string;
}

function describe(items: readonly TrashItem[]): string {
  if (items.length === 1) return `"${items[0].title}"`;
  const kinds = new Set(items.map((item) => item.id.slice(0, 3)));
  const noun =
    kinds.size > 1
      ? 'items'
      : isId('task', items[0].id)
        ? 'tasks'
        : isId('project', items[0].id)
          ? 'projects'
          : 'notes';
  return `${items.length} ${noun}`;
}

function selectionOf(items: readonly TrashItem[]): TrashSelection {
  const selection: TrashSelection = { taskIds: [], projectIds: [], noteIds: [] };
  for (const { id } of items) {
    if (isId('task', id)) selection.taskIds.push(id);
    else if (isId('project', id)) selection.projectIds.push(id);
    else selection.noteIds.push(id as NoteId);
  }
  return selection;
}

async function archive({ ipc }: WorkspaceApi, items: readonly TrashItem[]): Promise<void> {
  const tasks = items.flatMap((item) => (isId('task', item.id) ? [item.id] : []));
  // the selection bar's tasks go in one call, all or nothing
  if (tasks.length > 1) await ipc.archive.archiveTasks.mutate({ ids: tasks });
  else if (tasks.length === 1) await ipc.archive.archiveTask.mutate({ id: tasks[0] });
  for (const { id } of items) {
    if (isId('project', id)) await ipc.archive.archiveProject.mutate({ id });
    else if (isId('note', id)) await ipc.archive.archiveNote.mutate({ id });
  }
}

async function restore({ ipc }: WorkspaceApi, items: readonly TrashItem[]): Promise<void> {
  for (const { id } of items) {
    if (isId('task', id)) await ipc.archive.restoreTask.mutate({ id });
    else if (isId('project', id)) await ipc.archive.restoreProject.mutate({ id });
    else await ipc.archive.restoreNote.mutate({ id: id as NoteId });
  }
}

/**
 * Moves tasks, projects or notes to the trash, asking first when `confirmBeforeArchiving` is on
 * (listing the subtasks, tasks and notes that go along: `TrashPreview`), then shows "Moved to trash · Undo" (Figma `7175:33810`). The undo goes on the app's undo stack
 * (⌘Z), and the toast's Undo takes back that one change. Resolves to whether they moved. A failure
 * shows the error toast and moves nothing.
 */
export function useMoveToTrash(): (items: readonly TrashItem[]) => Promise<boolean> {
  const api = useWorkspaceApi();
  const confirm = useConfirm();
  const undoStack = useUndoStack();
  // the app's undo key, as the keymap has it (⌘Z, or a Vim keymap's own), shown on Undo
  const undoKeys = useCommandShortcut('app.undo');
  const showError = useMutationErrorToast();
  return useCallback(
    async (items) => {
      if (items.length === 0) return false;
      const what = describe(items);
      const ok = await confirm({
        kind: 'archive',
        title: `Move ${what} to trash?`,
        description: `You can restore ${items.length === 1 ? 'it' : 'them'} from Trash.`,
        actionLabel: 'Move to trash',
        // nothing is lost: it comes back from Trash, and the toast offers Undo
        tone: 'primary',
        children: <TrashPreview selection={selectionOf(items)} />,
      });
      if (!ok) return false;
      try {
        await archive(api, items);
      } catch (error) {
        showError(error, "Couldn't move to trash");
        return false;
      }
      const entry: Undoable = { label: `Moved ${what} to trash`, undo: () => restore(api, items) };
      undoStack.push(entry);
      showUndoToast(undoStack, entry, {
        title: 'Moved to trash',
        description: items.length === 1 ? items[0].title : what,
        keys: undoKeys,
        onError: (error) => showError(error, "Couldn't undo the change"),
      });
      return true;
    },
    [api, confirm, undoStack, undoKeys, showError],
  );
}
