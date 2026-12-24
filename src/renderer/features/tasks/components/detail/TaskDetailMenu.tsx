import type { NoteId } from '@common/ids';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Favorite,
  Scheduled,
  Code,
  Copy,
  ParentTask,
  PromoteSubtask,
  Projects,
  LinkTo,
  Restore,
  Open,
  Delete,
  Unlink,
  Close,
  Edit,
  Notes,
} from '@renderer/components/ui/icons';
import { LinkState, type Task } from '@common/types';
import {
  ConfirmDialog,
  DropdownMenuItem,
  DropdownMenuSeparator,
  PageMenuButton,
  PROVIDER_LABELS,
  providerOf,
  toast,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { KeyScope, useCommandShortcut, useCommands } from '@renderer/keyboard';
import { useModals } from '@renderer/app/modals';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useScheduleTime } from '../../hooks/use-schedule-time';
import { type AddingProperty } from './TaskProperties';
import { useSetTaskLink } from '../../hooks/use-task-link';
import { taskNoteQuery, useAddTaskNote } from '../sections/TaskNoteSection';

/**
 * Where a synced (or detached) task comes from, and what changes that: Detach (after a
 * confirmation: it becomes a local copy) and Reattach (its provider's fields replace the edits).
 * The page's "…" menu and its rail's source card both offer them.
 */
export function useTaskSource(task: Task) {
  const modals = useModals();
  const showError = useMutationErrorToast();
  const external = task.external ?? null;
  const provider = external ? PROVIDER_LABELS[providerOf(external) ?? 'linear'] : '';
  const synced = external?.state === LinkState.SYNCED;
  const detached = external?.state === LinkState.DETACHED;

  const detach = () =>
    modals.open((props) => (
      <ConfirmDialog
        {...props}
        title={`Detach from ${provider}?`}
        description={`The task becomes a local copy you can edit here. ${provider} stops updating it, and your edits don’t go back to ${provider}. You can reattach it later, which replaces your edits with ${provider}’s.`}
        actionLabel="Detach"
        onConfirm={() => {
          ipc.tasks.detach
            .mutate({ id: task.id })
            .then(() => toast({ tone: 'success', title: `Detached from ${provider}` }))
            .catch((error: unknown) => showError(error, 'Couldn’t detach the task'));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  const reattach = () =>
    ipc.tasks.reattach
      .mutate({ id: task.id })
      .then(() => toast({ tone: 'success', title: `Reattached to ${provider}` }))
      .catch((error: unknown) => showError(error, 'Couldn’t reattach the task'));

  return { provider, synced, detached, detach, reattach };
}

export interface TaskDetailMenuProps {
  task: Task;
  /** opens a property's picker on the page (Link to…, Make subtask of…) */
  onAdd: (property: Exclude<AddingProperty, null>) => void;
  onTrash: () => void;
  /**
   * Add to favorites (or Remove from favorites), first: the task's sheet, whose header has no star.
   * A page leaves it out, its star being in the title bar.
   */
  favorite?: { value: boolean; onChange: (favorite: boolean) => void };
  /**
   * ⌘D duplicates the task and ⌘⌫ moves it to the trash: the page's. A sheet's menu leaves the
   * keys to the page beside it (a note's page duplicates the note), so it shows none.
   */
  pageKeys?: boolean;
  /** opens a task note just added: the task page's sheet; left out, the note's own page */
  onOpenNote?: (target: { id: NoteId }) => void;
}

/**
 * What converting a task to a project does, as its confirmation says it: only the parts that apply
 * (its subtasks, by the count a listed task carries, and its task note).
 */
function convertDescription(
  task: Task & { subtaskProgress?: { total: number } | null },
  notes: number,
): string {
  const subtasks = task.subtaskProgress === undefined ? null : (task.subtaskProgress?.total ?? 0);
  const parts = [`“${task.title}” becomes a project.`];
  if (subtasks === null) parts.push('Any subtasks become the project’s tasks.');
  else if (subtasks === 1) parts.push('Its subtask becomes the project’s task.');
  else if (subtasks > 1) parts.push(`Its ${subtasks} subtasks become the project’s tasks.`);
  if (notes > 0) parts.push('Its task note moves to the project.');
  parts.push('The task moves to the trash.');
  return parts.join(' ');
}

/**
 * The task page's "…" menu, in the README's order: Convert to project (after a confirmation, then
 * opens the project), Schedule time… (opens the dialog that schedules time for the task, a synced one too), Add
 * task note (while it has none; then opens it), Link
 * to… (a subtask's link is its own),
 * Make subtask of… (or Make top-level task), Duplicate (⌘D, then
 * opens the copy), Copy as Markdown, the provider's items for a synced or detached task (Open in
 * Linear, Copy Linear URL, Detach or Reattach), then Move to trash. A synced task can't be
 * converted (its provider owns it); its copy is a local task.
 */
export function TaskDetailMenu({
  task,
  onAdd,
  onTrash,
  favorite,
  pageKeys = true,
  onOpenNote,
}: TaskDetailMenuProps) {
  const modals = useModals();
  const showError = useMutationErrorToast();
  const openEntity = useOpenEntity();
  const scheduleTime = useScheduleTime();
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const external = task.external ?? null;
  const { provider, synced, detached, detach, reattach } = useTaskSource(task);
  const setLink = useSetTaskLink(task);
  const linked = task.linkedEventId !== null || task.linkedNoteId !== null;
  const taskNote = useQuery(taskNoteQuery(task.id));
  const addTaskNote = useAddTaskNote(task, onOpenNote);

  const convert = () =>
    modals.open((props) => (
      <ConfirmDialog
        {...props}
        title="Convert to project?"
        description={convertDescription(task, taskNote.data?.items.length ?? 0)}
        actionLabel="Convert"
        tone="primary"
        onConfirm={() => {
          ipc.tasks.convertToProject
            .mutate({ id: task.id })
            // the project's page that opens says it: no toast
            .then((project) => openEntity(project))
            .catch((error: unknown) => showError(error, 'Couldn’t convert the task'));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  const duplicate = () =>
    ipc.tasks.duplicate
      .mutate({ id: task.id })
      .then((copy) => openEntity(copy))
      .catch((error: unknown) => showError(error, 'Couldn’t duplicate the task'));

  const copyAsMarkdown = () =>
    ipc.tasks.toMarkdown
      .query({ id: task.id })
      .then((markdown) => navigator.clipboard.writeText(markdown))
      .then(() => toast({ tone: 'success', title: 'Copied as Markdown' }))
      .catch((error: unknown) => showError(error, 'Couldn’t copy the task'));

  // ⌘D and ⌘⌫ are the page's, shown as the keymap binds them
  useCommands(
    pageKeys
      ? [
          { id: 'page.duplicate', title: 'Duplicate', scope: 'global', run: duplicate },
          {
            id: 'page.trash',
            title: 'Move to trash',
            scope: 'global',
            run: onTrash,
            enabled: () => !synced,
          },
        ]
      : [],
  );
  const duplicateKeys = useCommandShortcut('page.duplicate');
  const trashKeys = useCommandShortcut('page.trash');

  return (
    <PageMenuButton>
      {favorite && (
        <>
          <DropdownMenuItem icon={Favorite} onClick={() => favorite.onChange(!favorite.value)}>
            {favorite.value ? 'Remove from favorites' : 'Add to favorites'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem icon={Projects} disabled={synced} onClick={convert}>
        Convert to project
      </DropdownMenuItem>
      <DropdownMenuItem icon={Scheduled} onClick={() => scheduleTime(task.id)}>
        Schedule time…
      </DropdownMenuItem>
      {/* the page shows no empty Task note section: it is added from here or "+ Add" */}
      {taskNote.isSuccess && taskNote.data.items.length === 0 && (
        <DropdownMenuItem icon={Notes} onClick={addTaskNote.add}>
          Add task note
        </DropdownMenuItem>
      )}
      {/* what the page's pills open on a click, changed here */}
      <DropdownMenuItem icon={Projects} disabled={synced} onClick={() => onAdd('project')}>
        Change project…
      </DropdownMenuItem>
      <DropdownMenuItem icon={LinkTo} onClick={() => onAdd('event')}>
        {linked ? 'Change link…' : 'Link to…'}
      </DropdownMenuItem>
      {linked && (
        <DropdownMenuItem icon={Close} onClick={() => void setLink(null)}>
          Remove link
        </DropdownMenuItem>
      )}
      {task.parentTaskId ? (
        <>
          <DropdownMenuItem icon={ParentTask} disabled={synced} onClick={() => onAdd('parent')}>
            Change parent task…
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={PromoteSubtask}
            disabled={synced}
            onClick={() =>
              ipc.tasks.promote
                .mutate({ id: task.id })
                .catch((error: unknown) => showError(error, 'Couldn’t make it a top-level task'))
            }
          >
            Make top-level task
          </DropdownMenuItem>
        </>
      ) : (
        <DropdownMenuItem icon={ParentTask} disabled={synced} onClick={() => onAdd('parent')}>
          Make subtask of…
        </DropdownMenuItem>
      )}
      {task.pullRequestUrl && !synced && (
        <>
          <DropdownMenuItem icon={Edit} onClick={() => onAdd('pull-request')}>
            Edit pull request…
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={Close}
            onClick={() =>
              ipc.tasks.update
                .mutate({ id: task.id, pullRequestUrl: null })
                .catch((error: unknown) => showError(error, 'Couldn’t remove the pull request'))
            }
          >
            Remove pull request
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuItem
        icon={Copy}
        shortcut={pageKeys ? duplicateKeys : undefined}
        onClick={() => duplicate()}
      >
        Duplicate
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Code} onClick={() => copyAsMarkdown()}>
        Copy as Markdown
      </DropdownMenuItem>
      {external && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={Open} onClick={() => openUrl({ url: external.url })}>
            Open in {provider}
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={Copy}
            onClick={() =>
              navigator.clipboard.writeText(external.url).then(
                () => toast({ tone: 'success', title: `Copied ${provider} URL` }),
                () => toast({ tone: 'error', title: `Couldn’t copy the ${provider} URL` }),
              )
            }
          >
            Copy {provider} URL
          </DropdownMenuItem>
          {synced && (
            <DropdownMenuItem icon={Unlink} onClick={detach}>
              Detach from {provider}
            </DropdownMenuItem>
          )}
          {detached && (
            <DropdownMenuItem icon={Restore} onClick={() => reattach()}>
              Reattach to {provider}
            </DropdownMenuItem>
          )}
        </>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={Delete}
        shortcut={pageKeys ? trashKeys : undefined}
        variant="destructive"
        disabled={synced}
        onClick={onTrash}
      >
        Move to trash
      </DropdownMenuItem>
    </PageMenuButton>
  );
}
