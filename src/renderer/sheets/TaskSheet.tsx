import { SheetGone } from './SheetGone';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TaskId, TimeBlockId } from '@common/ids';
import type { Task, TaskListItem, TimeBlock } from '@common/types';
import {
  Inert,
  SheetBody,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
  SheetItemTitleInput,
  Text,
} from '@renderer/components';
import { SheetBodySkeleton } from './SheetBodySkeleton';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import type { SheetId } from '@renderer/shared/lib/sheet';
import type { SheetNavigation } from './types';
import { isSynced, listedTask } from '@renderer/features/tasks/api/queries';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import styles from './TaskSheet.module.css';
import { TaskDescription } from '@renderer/features/tasks/components/sections/TaskDescription';
import { TaskSubtasksSection } from '@renderer/features/tasks/components/sections/TaskSubtasksSection';
import { TaskDetailMenu } from '@renderer/features/tasks/components/detail/TaskDetailMenu';
import { TaskParentLine } from '@renderer/features/tasks/components/detail/TaskRail';
import {
  TaskProperties,
  type AddingProperty,
} from '@renderer/features/tasks/components/detail/TaskProperties';
import { useTrashActions } from '@renderer/features/trash/hooks/use-trash-actions';
import { useConfirmRestore } from '@renderer/shared/hooks/use-confirm-restore';
import { TrashedActions, TrashedStatus } from '@renderer/shared/components/Trashed';

export interface TaskSheetProps {
  taskId: TaskId;
  /**
   * the time scheduled for the task the sheet was opened at (`?sheet=tbk_…`): its pill is marked
   * among the task's Scheduled pills
   */
  block?: TimeBlock;
  /** with `block`: removes that time (its pill's Unschedule), the sheet then closing */
  onUnschedule?: () => void;
  /** the sheet it is drawn in: to show a linked item in it, or close it */
  sheet: SheetNavigation;
}

/**
 * A task in the sheet beside a page (`?sheet=tsk_…`, Figma `7175:31599`): the board, a note's
 * page and the calendar draw it in their `EntitySheet`. Its ⤢ opens the task's page.
 */
export function TaskSheet({ taskId, block, onUnschedule, sheet }: TaskSheetProps) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const openEntity = useOpenEntity();
  const queryClient = useQueryClient();
  // drawn at once from the board's own row while the task itself loads, so moving from one task
  // to another never flashes the skeleton
  const query = useQuery({
    ...trpc.tasks.get.queryOptions({ id: taskId }),
    placeholderData: () => listedTask(api, queryClient, taskId),
  });
  // a property being added from "…" or "+ Add": its picker opens on its pill
  const [adding, setAdding] = useState<AddingProperty>(null);
  const task = query.data;
  // once the task itself is read, not only the row it is first drawn from
  useRecordView(taskId, task !== undefined && !query.isPlaceholderData);

  return (
    <>
      <SheetHeader
        actions={task && <TaskSheetActions task={task} sheet={sheet} onAdd={setAdding} />}
        onOpenAsPage={task ? () => openEntity({ id: taskId }) : undefined}
      >
        Task
      </SheetHeader>
      <SheetBody>
        {task ? (
          <TaskSheetBody
            task={task}
            block={block}
            onUnschedule={onUnschedule}
            sheet={sheet}
            adding={adding}
            onAddingChange={setAdding}
          />
        ) : query.isError ? (
          ipcErrorCode(query.error) === 'not_found' ? (
            <SheetGone noun="task" onClose={() => sheet.close()} />
          ) : (
            // as a page's failed read: why, and Retry, which reads the task again
            <LoadError
              placement="inline"
              title="This task couldn't be loaded"
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          )
        ) : (
          <SheetBodySkeleton />
        )}
      </SheetBody>
    </>
  );
}

/**
 * The header's actions: the task page's "…" menu, with Favorite first (the sheet has no
 * star); for a task in the trash, Delete forever and Restore, as its page's title bar has them.
 */
function TaskSheetActions({
  task,
  sheet,
  onAdd,
}: {
  task: TaskListItem;
  sheet: SheetNavigation;
  onAdd: (property: AddingProperty) => void;
}) {
  const { ipc } = useWorkspaceApi();
  const actions = useTaskActions();
  const confirmRestore = useConfirmRestore();
  const trashActions = useTrashActions();
  const showError = useMutationErrorToast();
  if (task.archivedAt !== null) {
    // one sync moved to the trash comes back detached, after asking
    const restore = async () => {
      if (!(await confirmRestore([task]))) return;
      ipc.archive.restoreTask
        .mutate({ id: task.id })
        .catch((error: unknown) => showError(error, "Couldn't restore the task"));
    };
    // gone for good: its entry is replaced, so Back doesn't return to a deleted task
    const deleteForever = async () => {
      if (await trashActions.remove({ ...task, entityType: 'tasks' })) {
        sheet.close({ replace: true });
      }
    };
    return (
      <TrashedActions onRestore={() => void restore()} onDelete={() => void deleteForever()} />
    );
  }
  return (
    <TaskDetailMenu
      task={task}
      pageKeys={false}
      favorite={{
        value: task.favoritedAt !== null,
        onChange: (favorite) => actions.setFavorite([task], favorite),
      }}
      onAdd={onAdd}
      // to the trash, then closed: Back shows it again, in the trash, as its page would
      onTrash={() => void actions.trash([task]).then((done) => done && sheet.close())}
    />
  );
}

export interface ScheduledTimeSheetProps {
  blockId: TimeBlockId;
  sheet: SheetNavigation;
}

/**
 * A time scheduled for a task, in the calendar's sheet (`?sheet=tbk_…`): the task's sheet, opened
 * at that time, as an event's is at an occurrence. A click on scheduled time on the grid, a task
 * row's scheduled pill and a task's Scheduled pill open it.
 */
export function ScheduledTimeSheet({ blockId, sheet }: ScheduledTimeSheetProps) {
  const { trpc, ipc } = useWorkspaceApi();
  const showError = useMutationErrorToast("Couldn't unschedule the time");
  // set while Unschedule removes the time: the removal's change would otherwise have the sheet,
  // still open, read a time that is gone (`not_found`) before it closes
  const [removing, setRemoving] = useState(false);
  const query = useQuery({
    ...trpc.timeBlocks.get.queryOptions({ id: blockId }),
    enabled: !removing,
  });
  // Removing it is for good, as deleting an event is. The task is untouched; the sheet closes, its
  // entry replaced so Back doesn't return to it.
  const unschedule = () => {
    setRemoving(true);
    ipc.timeBlocks.delete
      .mutate({ id: blockId })
      .then(() => sheet.close({ replace: true }))
      .catch((error: unknown) => {
        setRemoving(false);
        showError(error);
      });
  };
  // not once the time is gone (its card's Unschedule, an undo), which a later read says while the
  // query still holds the time it last read
  if (query.data && !(query.isError && ipcErrorCode(query.error) === 'not_found')) {
    return (
      <TaskSheet
        taskId={query.data.taskId}
        block={query.data}
        onUnschedule={unschedule}
        sheet={sheet}
      />
    );
  }
  return (
    <>
      <SheetHeader>Task</SheetHeader>
      <SheetBody>
        {query.isError ? (
          <Text tone="muted">
            {ipcErrorCode(query.error) === 'not_found'
              ? 'This time was removed, or its task was moved to the trash.'
              : "This time couldn't be loaded."}
          </Text>
        ) : (
          <SheetBodySkeleton />
        )}
      </SheetBody>
    </>
  );
}

// the title, editable in place for a local task: saved on Enter or when it loses focus
function SheetTitle({ task }: { task: Task }) {
  const { trpc } = useWorkspaceApi();
  const [title, setTitle] = useState(task.title);
  const showError = useMutationErrorToast("Couldn't rename the task");
  const rename = useMutation(trpc.tasks.update.mutationOptions({ onError: (e) => showError(e) }));
  // a synced task's title is its provider's; one in the trash is read-only until it is restored
  if (isSynced(task) || task.archivedAt !== null) {
    return <SheetItemTitle>{task.title}</SheetItemTitle>;
  }
  const save = () => {
    const next = title.trim();
    if (next && next !== task.title) rename.mutate({ id: task.id, title: next });
    else setTitle(task.title);
  };
  return (
    <SheetItemTitle>
      <SheetItemTitleInput
        aria-label="Title"
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        onBlur={save}
        onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape' && title !== task.title) {
            event.stopPropagation();
            setTitle(task.title);
          }
        }}
      />
    </SheetItemTitle>
  );
}

/**
 * The sheet's body for a loaded task: the narrow task page, in the sheet's column. The title (and
 * a subtask's parent, or for a task in the trash when it went there), the page's pill rows
 * (`TaskProperties`: its properties, then what it connects to, its task note and what mentions
 * it), the description, then Subtasks (adding from their foot). A task in the trash is shown read-only until it is restored. What it links to,
 * its parent and its subtasks open in the same sheet where the page's sheet shows them.
 */
function TaskSheetBody({
  task,
  block,
  onUnschedule,
  sheet,
  adding,
  onAddingChange,
}: {
  task: TaskListItem;
  block?: TimeBlock;
  onUnschedule?: () => void;
  sheet: SheetNavigation;
  adding: AddingProperty;
  onAddingChange: (adding: AddingProperty) => void;
}) {
  const { trpc } = useWorkspaceApi();
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const trashed = task.archivedAt !== null;
  const parentQuery = useQuery({
    ...trpc.tasks.get.queryOptions({ id: task.parentTaskId! }),
    enabled: task.parentTaskId !== null,
  });
  const parent = parentQuery.data
    ? { id: parentQuery.data.id, title: parentQuery.data.title, status: parentQuery.data.status }
    : null;
  // in this sheet where its page's sheet shows that kind (`accepts` reads the id's prefix)
  const open = (target: Parameters<typeof openEntity>[0]) =>
    'id' in target && sheet.accepts(target.id as SheetId)
      ? sheet.show(target.id as SheetId)
      : openEntity(target);
  const properties = {
    task,
    parent,
    actions,
    adding,
    onAddingChange,
    scheduledAt: block && onUnschedule ? { id: block.id, onUnschedule } : undefined,
    onOpen: open,
  };

  return (
    <>
      <SheetItemHead>
        <SheetTitle key={`${task.id}:${task.title}`} task={task} />
        {trashed && task.archivedAt ? (
          <TrashedStatus archivedAt={task.archivedAt} />
        ) : (
          <TaskParentLine {...properties} />
        )}
      </SheetItemHead>
      {/* inert while trashed: shown, not editable; Restore is in the header */}
      <Inert when={trashed} data-trashed={trashed ? '' : undefined}>
        {/* the narrow task page's pill rows: its properties, then what it connects to, its task
            note and what mentions it */}
        <TaskProperties key={`properties:${task.id}`} {...properties} compactDates />
        {/* edited in place, as on the task page */}
        <TaskDescription key={task.id} task={task} className={styles.description} />
        {/* keyed like the rest: a subtask opened in this sheet must not list its parent's
            subtasks (the section keeps what it last read) while its own load */}
        <TaskSubtasksSection
          key={`subtasks:${task.id}`}
          task={task}
          quiet={!trashed}
          sheet
          onOpenTask={(id) => open({ id })}
        />
      </Inert>
    </>
  );
}
