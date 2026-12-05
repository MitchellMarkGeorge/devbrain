import { useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarDays, CalendarX, ExternalLink, Folder } from 'lucide-react';
import type { TaskId, TimeBlockId } from '@common/ids';
import { fromDateString } from '@common/dates';
import type { Task, TaskListItem, TimeBlock } from '@common/types';
import {
  Button,
  DetailRow,
  DetailRows,
  Icon,
  IconButton,
  EntityPill,
  PRIORITY_LABELS,
  PriorityIcon,
  ReadOnlyRow,
  resolveColor,
  SheetBody,
  SheetDivider,
  SheetHeader,
  SheetItemTitle,
  Skeleton,
  Stack,
  StatusIcon,
  SyncedBadge,
  TASK_STATUS_LABELS,
  Text,
  useFormat,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import type { SheetNavigation } from './types';
import { ItemMentionsSection } from '@renderer/shared/components/ItemMentions';
import {
  DatePill,
  PriorityPill,
  ProjectPill,
  StatusPill,
} from '@renderer/features/tasks/components/menus/pickers';
import { isSynced, listedTask } from '@renderer/features/tasks/api/queries';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import styles from './TaskSheet.module.css';
import { TaskDescription } from '@renderer/features/tasks/components/sections/TaskDescription';
import { TaskNoteSection } from '@renderer/features/tasks/components/sections/TaskNoteSection';
import { ScheduledPill } from '@renderer/features/tasks/components/detail/ScheduledPill';
import { DayPill, TimePill } from '@renderer/features/calendar/components/pickers';
import { onDay } from '@renderer/features/calendar/lib/planning';
import { TaskSubtasksSection } from '@renderer/features/tasks/components/sections/TaskSubtasksSection';

export interface TaskSheetProps {
  taskId: TaskId;
  /**
   * the time scheduled for the task the sheet was opened at (`?sheet=tbk_…`): a strip over the
   * task with its day and time, changed in place, and Unschedule
   */
  block?: TimeBlock;
  /** with `block`: removes that time (the strip's Unschedule), the sheet then closing */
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
      <SheetHeader onOpenAsPage={query.data ? () => openEntity({ id: taskId }) : undefined}>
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
      <SheetHeader>Task</SheetHeader>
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

// The time the sheet was opened at, as a strip over the task, as a note's sheet has its event over
// the note: one line of its day and its start and end as pills, each opening its picker as an
// event's Date and Time do, and Unschedule as an icon at its end. It is the one thing here that
// isn't the task's own, so it is set apart from the task's properties, and stands on its own, as an
// event's sheet does: the task's other times are not named here.
function ScheduledStrip({ block, onUnschedule }: { block: TimeBlock; onUnschedule?: () => void }) {
  const showError = useMutationErrorToast('Couldn’t change the time');
  const save = (startAt: Date, endAt: Date) => {
    // core refuses an end that is not after the start
    ipc.timeBlocks.update.mutate({ id: block.id, startAt, endAt }).catch(showError);
  };
  const length = block.endAt.getTime() - block.startAt.getTime();
  return (
    <div className={styles.scheduled} role="group" aria-label="Scheduled">
      <div className={styles.scheduledPills}>
        <span className={styles.scheduledPart} data-testid="scheduled-time">
          <DayPill
            withGlyph
            value={block.startAt}
            onChange={(day) => {
              const moved = onDay(day, block.startAt, block.endAt);
              save(moved.start, moved.end);
            }}
          />
        </span>
        <span className={styles.scheduledPart} data-testid="scheduled-time-of-day">
          {/* a new start keeps the length, as an event's does */}
          <TimePill
            label="Start time"
            value={block.startAt}
            onChange={(start) => save(start, new Date(start.getTime() + length))}
          />
          <Icon icon={ArrowRight} size={12} />
          <TimePill
            label="End time"
            value={block.endAt}
            onChange={(end) => save(block.startAt, end)}
          />
        </span>
      </div>
      {onUnschedule && (
        <IconButton
          size="xs"
          tone="muted"
          icon={CalendarX}
          label="Unschedule"
          onClick={onUnschedule}
        />
      )}
    </div>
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

// the linked event or note, as a pill that opens it: an event in this sheet where the page's sheet
// shows events (the calendar), else in the calendar's
function LinkRow({ task, sheet }: { task: Task; sheet: SheetNavigation }) {
  const openEntity = useOpenEntity();
  const event = useQuery({
    ...trpc.events.get.queryOptions({ id: task.linkedEventId! }),
    enabled: task.linkedEventId !== null,
  });
  const note = useQuery({
    ...trpc.notes.get.queryOptions({ id: task.linkedNoteId! }),
    enabled: task.linkedNoteId !== null,
  });
  if (task.linkedEventId && event.data) {
    const linked = event.data;
    return (
      <DetailRow label="Event">
        <EntityPill
          interactive
          entity={{ type: 'event', title: linked.title, color: linked.color }}
          onClick={() =>
            sheet.accepts(linked.id)
              ? sheet.show(linked.id)
              : openEntity({ id: linked.id, startAt: linked.startAt })
          }
        />
      </DetailRow>
    );
  }
  // notes.get reads a note in the trash too; a link to one isn't shown
  if (task.linkedNoteId && note.data && note.data.archivedAt === null) {
    const linked = note.data;
    return (
      <DetailRow label="Note">
        <EntityPill
          interactive
          entity={{ type: 'note', title: linked.title || 'Untitled' }}
          onClick={() => openEntity({ id: linked.id })}
        />
      </DetailRow>
    );
  }
  return null;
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
  const { formatDate, formatRelative } = useFormat('minute');
  const openUrl = useMutation(trpc.workspace.openUrl.mutationOptions());
  const synced = isSynced(task);
  const external = task.external;
  const project = useQuery({
    ...trpc.projects.get.queryOptions({ id: task.projectId! }),
    enabled: synced && task.projectId !== null,
  });

  return (
    <>
      {block && <ScheduledStrip block={block} onUnschedule={onUnschedule} />}
      <SheetTitle key={`${task.id}:${task.title}`} task={task} />
      {synced && external && <SyncedBadge detail={external.key || undefined}>Linear</SyncedBadge>}
      <DetailRows>
        {synced ? (
          <>
            <ReadOnlyRow label="Status" glyph={<StatusIcon status={task.status} size={14} />}>
              {external?.statusLabel ?? TASK_STATUS_LABELS[task.status]}
            </ReadOnlyRow>
            <ReadOnlyRow
              label="Priority"
              glyph={<PriorityIcon priority={task.priority} size={14} />}
            >
              {external?.priorityLabel ?? PRIORITY_LABELS[task.priority]}
            </ReadOnlyRow>
            {task.dueDate && (
              <ReadOnlyRow label="Due date" glyph={CalendarDays}>
                {formatDate(task.dueDate)}
              </ReadOnlyRow>
            )}
            {project.data && (
              <ReadOnlyRow
                label="Project"
                glyph={Folder}
                glyphColor={resolveColor(project.data.color, 'blue')}
              >
                {project.data.title}
              </ReadOnlyRow>
            )}
          </>
        ) : (
          <>
            <DetailRow label="Status">
              <StatusPill value={task.status} onChange={(s) => actions.setStatus([task], s)} />
            </DetailRow>
            <DetailRow label="Priority">
              <PriorityPill
                value={task.priority}
                onChange={(p) => actions.setPriority([task], p)}
              />
            </DetailRow>
            <DetailRow label="Dates">
              <DatePill
                value={task.startDate ? fromDateString(task.startDate) : null}
                placeholder="Start date"
                prefix="Starts"
                onChange={(date) => actions.setStartDate(task, date)}
              />
              <DatePill
                value={task.dueDate ? fromDateString(task.dueDate) : null}
                prefix="Due"
                onChange={(date) => actions.setDueDate([task], date)}
              />
            </DetailRow>
            <DetailRow label="Project">
              <ProjectPill
                value={task.project}
                onChange={(project) => actions.setProject([task], project?.id ?? null)}
              />
            </DetailRow>
          </>
        )}
        {!block && (
          <DetailRow label="Scheduled">
            <ScheduledPill task={task} />
          </DetailRow>
        )}
        <LinkRow task={task} sheet={sheet} />
      </DetailRows>
      {synced && external && (
        <div className={styles.syncHint}>
          <span className={styles.syncLine}>
            Synced from Linear {formatRelative(external.lastSyncedAt).toLowerCase()}. Edit it in
            Linear.
          </span>
          <div>
            <Button
              size="sm"
              icon={ExternalLink}
              onClick={() => openUrl.mutate({ url: external.url })}
            >
              Open in Linear
            </Button>
          </div>
        </div>
      )}
      <SheetDivider />
      {/* edited in place, as on the task page */}
      <TaskDescription key={task.id} task={task} className={styles.description} />
      <TaskSubtasksSection task={task} compact />
      <TaskNoteSection task={task} compact />
      <ItemMentionsSection targetId={task.id} />
    </>
  );
}
