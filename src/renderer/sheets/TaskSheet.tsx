import { useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Tasks } from '@renderer/components/ui/icons';
import type { TaskId, TimeBlockId } from '@common/ids';
import type { Task, TaskListItem, TimeBlock } from '@common/types';
import {
  PillHoverCard,
  PROVIDER_LABELS,
  providerOf,
  SheetBody,
  SheetDivider,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
  Skeleton,
  Stack,
  SourcePill,
  Text,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import type { SheetId } from '@renderer/shared/lib/sheet';
import type { SheetNavigation } from './types';
import { ItemMentionsSection } from '@renderer/shared/components/ItemMentions';
import { isSynced, listedTask } from '@renderer/features/tasks/api/queries';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import styles from './TaskSheet.module.css';
import { TaskDescription } from '@renderer/features/tasks/components/sections/TaskDescription';
import { TaskNoteSection } from '@renderer/features/tasks/components/sections/TaskNoteSection';
import { TaskPropertyList } from '@renderer/features/tasks/components/detail/TaskPropertyList';
import { TaskSubtasksSection } from '@renderer/features/tasks/components/sections/TaskSubtasksSection';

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
  const openEntity = useOpenEntity();
  const queryClient = useQueryClient();
  // drawn at once from the board's own row while the task itself loads, so moving from one task
  // to another never flashes the skeleton
  const query = useQuery({
    ...trpc.tasks.get.queryOptions({ id: taskId }),
    placeholderData: () => listedTask(queryClient, taskId),
  });

  return (
    <>
      <SheetHeader
        glyph={Tasks}
        onOpenAsPage={query.data ? () => openEntity({ id: taskId }) : undefined}
      >
        Task
      </SheetHeader>
      <SheetBody>
        {query.data ? (
          <TaskSheetBody
            task={query.data}
            block={block}
            onUnschedule={onUnschedule}
            sheet={sheet}
          />
        ) : query.isError ? (
          <Text tone="muted">
            {ipcErrorCode(query.error) === 'not_found'
              ? 'This task was deleted, or moved to the trash.'
              : 'This task couldn’t be loaded.'}
          </Text>
        ) : (
          <Stack gap="3" aria-busy>
            <Skeleton height={20} width="70%" />
            <Skeleton height={16} width="50%" />
            <Skeleton height={16} width="60%" />
          </Stack>
        )}
      </SheetBody>
    </>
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
  const showError = useMutationErrorToast('Couldn’t unschedule the time');
  // set while Unschedule removes the time: the removal's change would otherwise have the sheet,
  // still open, read a time that is gone (`not_found`) before it closes
  const [removing, setRemoving] = useState(false);
  const query = useQuery({
    ...trpc.timeBlocks.get.queryOptions({ id: blockId }),
    enabled: !removing,
    // a removed time is gone for good
    retry: (failures, error) => ipcErrorCode(error) !== 'not_found' && failures < 3,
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
  if (query.data) {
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
      <SheetHeader glyph={Tasks}>Task</SheetHeader>
      <SheetBody>
        {query.isError ? (
          <Text tone="muted">
            {ipcErrorCode(query.error) === 'not_found'
              ? 'This time was removed, or its task was moved to the trash.'
              : 'This time couldn’t be loaded.'}
          </Text>
        ) : (
          <Stack gap="3" aria-busy>
            <Skeleton height={20} width="70%" />
            <Skeleton height={16} width="50%" />
          </Stack>
        )}
      </SheetBody>
    </>
  );
}

// the title, editable in place for a local task: saved on Enter or when it loses focus
function SheetTitle({ task }: { task: Task }) {
  const [title, setTitle] = useState(task.title);
  const showError = useMutationErrorToast('Couldn’t rename the task');
  const rename = useMutation(trpc.tasks.update.mutationOptions({ onError: (e) => showError(e) }));
  if (isSynced(task)) return <SheetItemTitle>{task.title}</SheetItemTitle>;
  const save = () => {
    const next = title.trim();
    if (next && next !== task.title) rename.mutate({ id: task.id, title: next });
    else setTitle(task.title);
  };
  return (
    <SheetItemTitle>
      <input
        className={styles.titleInput}
        aria-label="Title"
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        onBlur={save}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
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

/** The sheet's body for a loaded task. */
function TaskSheetBody({
  task,
  block,
  onUnschedule,
  sheet,
}: {
  task: TaskListItem;
  block?: TimeBlock;
  onUnschedule?: () => void;
  sheet: SheetNavigation;
}) {
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const synced = isSynced(task);
  const external = task.external;
  const parentQuery = useQuery({
    ...trpc.tasks.get.queryOptions({ id: task.parentTaskId! }),
    enabled: task.parentTaskId !== null,
  });
  const parent = parentQuery.data
    ? { id: parentQuery.data.id, title: parentQuery.data.title, status: parentQuery.data.status }
    : null;

  return (
    <>
      <SheetItemHead>
        <SheetTitle key={`${task.id}:${task.title}`} task={task} />
        {synced && external && (
          <div>
            <PillHoverCard target={{ type: 'source', title: task.title, external }}>
              <SourcePill provider={providerOf(external)}>
                {external.key || PROVIDER_LABELS[providerOf(external) ?? 'linear']}
              </SourcePill>
            </PillHoverCard>
          </div>
        )}
      </SheetItemHead>
      {/* the same properties block as the task page's rail, so the two read alike */}
      <TaskPropertyList
        task={task}
        parent={parent}
        actions={actions}
        scheduled={block && onUnschedule ? { id: block.id, onUnschedule } : undefined}
        // an event opens in this sheet where the page's sheet shows events (the calendar)
        onOpenLink={(target: Parameters<typeof openEntity>[0]) =>
          // `accepts` reads the id's prefix: an event's, where this sheet shows events
          'id' in target && sheet.accepts(target.id as SheetId)
            ? sheet.show(target.id as SheetId)
            : openEntity(target)
        }
      />
      <SheetDivider />
      {/* edited in place, as on the task page */}
      <TaskDescription key={task.id} task={task} className={styles.description} />
      <TaskSubtasksSection task={task} compact />
      <TaskNoteSection task={task} compact />
      <ItemMentionsSection targetId={task.id} />
    </>
  );
}
