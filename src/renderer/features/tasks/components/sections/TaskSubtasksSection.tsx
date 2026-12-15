import { useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Add } from '@renderer/components/ui/icons';
import { TaskStatus, type Task, type SubtaskListItem, type SubtaskProgress } from '@common/types';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DetailSection,
  ProgressRing,
  TaskList,
  TaskRowSkeleton,
  type TaskListHandle,
} from '@renderer/components';
import { KeyScope, useListCommands } from '@renderer/keyboard';
import { ipc } from '@renderer/ipc';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import type { TaskId } from '@common/ids';
import { isSynced, subtasksQuery } from '../../api/queries';
import { TaskMenuItems } from '../menus/TaskMenus';
import { useCreateTask } from '../../hooks/use-create-task';
import { useTaskActions } from '../../hooks/use-task-actions';
import { TaskDraftComposer } from '../create/TaskDraftComposer';

export interface TaskSubtasksSectionProps {
  /** the parent task, as `tasks.get` returns it */
  /**
   * the task; its `subtaskProgress` (a listed task's) says how many rows to hold while the
   * subtasks load
   */
  task: Pick<Task, 'id' | 'title' | 'status' | 'external' | 'dueDate'> & {
    subtaskProgress?: SubtaskProgress | null;
  };
  /** the board's task sheet: the sheet's spacing, and the rows flush with the sheet */
  compact?: boolean;
  /**
   * the task page's: a quiet heading with no button, and "+ Add subtask" ending the list, opening a
   * `TaskComposer` (title, description, priority and due date) that stays open for the next
   */
  quiet?: boolean;
  /**
   * the task's sheet: its rows leave out their keys (the task's own is among its properties), and
   * a subtask opens through `onOpenTask` (in the same sheet) rather than on its page
   */
  sheet?: boolean;
  /** opens a subtask: the sheet's own, with `sheet`; left out, its page */
  onOpenTask?: (id: TaskId) => void;
  /** its heading's level: 2 on the task page, under its title (an h1); 3 in a sheet */
  headingLevel?: 2 | 3;
}

/**
 * A task's Subtasks: the done/total over a `TaskList` of its direct subtasks (`tasks.subtasks`,
 * paged), each changing status at once, opening on click, with the row menu on right-click and
 * the list keys; "+ Add" opens Create subtask (on the task page, `quiet`: "+ Add subtask" ending
 * the list, opening a composer). A synced task's subtasks come from its provider, so it has no way to add one.
 * With no subtasks and nothing to add, the section is left out.
 */
/** How many rows the section holds while its subtasks load: the task's count, up to four. */
function skeletonRows(task: { subtaskProgress?: SubtaskProgress | null }): number {
  // a task read with no count (not a listed one): one row, as before
  if (task.subtaskProgress === undefined) return 1;
  return Math.min(task.subtaskProgress?.total ?? 0, 4);
}

export function TaskSubtasksSection({
  task,
  compact = true,
  quiet = false,
  sheet = false,
  onOpenTask,
  headingLevel,
}: TaskSubtasksSectionProps) {
  const query = useInfiniteQuery(subtasksQuery(task.id));
  const subtasks = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const byId = useMemo(() => new Map(subtasks.map((s) => [s.id as string, s])), [subtasks]);
  const full = (rows: readonly { id: string }[]) => rows.flatMap((row) => byId.get(row.id) ?? []);
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const createTask = useCreateTask();
  const showError = useMutationErrorToast();
  const list = useRef<TaskListHandle>(null);
  const [menuTask, setMenuTask] = useState<SubtaskListItem | null>(null);
  const canAdd = !isSynced(task);

  // the list keys, bound to its scope, which is not ambient: they work while focus is in the
  // subtasks, and a page's list behind the sheet keeps its own
  const keys = useListCommands(list, {
    open: (row) => (onOpenTask ? onOpenTask(row.id) : openEntity({ id: row.id })),
    setStatus: (rows, status) => actions.setStatus(full(rows), status),
    toggleFavorite: (rows) => actions.toggleFavorite(full(rows)),
    trash: (rows) => {
      actions.trash(full(rows));
    },
  });

  const done = subtasks.filter((s) => s.status === TaskStatus.COMPLETED).length;
  if (query.isSuccess && subtasks.length === 0 && !canAdd) return null;

  return (
    <DetailSection
      spacing={compact && !quiet ? 'sheet' : 'page'}
      tone={quiet ? 'quiet' : 'default'}
      headingLevel={headingLevel}
      title="Subtasks"
      glyph={
        subtasks.length > 0 ? (
          <ProgressRing value={done} total={subtasks.length} size={12} />
        ) : undefined
      }
      count={subtasks.length > 0 ? `${done}/${subtasks.length}` : undefined}
      action={
        !quiet &&
        canAdd && (
          <Button
            size="sm"
            icon={Add}
            onClick={() =>
              createTask({ parent: { id: task.id, title: task.title, status: task.status } })
            }
          >
            Add
          </Button>
        )
      }
    >
      {query.isPending
        ? // a row's placeholder per subtask the task counts (a few at most), none for a task with
          // none: the section holds its height as they arrive, and a task with none never shows one
          Array.from({ length: skeletonRows(task) }, (_, index) => (
            <TaskRowSkeleton
              key={index}
              titleWidth={[220, 180, 240, 200][index]}
              pill={false}
              sourceKey={!sheet && !!task.external}
            />
          ))
        : subtasks.length > 0 && (
            <ContextMenu>
              <ContextMenuTrigger
                render={<KeyScope name="list" commands={keys} />}
                onContextMenu={(event) => {
                  const row = (event.target as Element).closest<HTMLElement>('[data-task-id]');
                  const found = row ? (byId.get(row.dataset.taskId ?? '') ?? null) : null;
                  setMenuTask(found);
                  if (!found) event.preventDefault();
                }}
              >
                <TaskList
                  compact={compact}
                  ref={list}
                  tasks={subtasks}
                  // its rows name no parent: the parent is the task this section is on
                  showParent={false}
                  // in the sheet's narrow column a subtask shows its title, priority and date:
                  // its project and link are mostly the parent's
                  showProject={!compact}
                  showLink={!compact}
                  selectionBar={false}
                  // the rows' selection strip hangs into the page margin, so the status icons
                  // line up with the column, as Figma's page draws them
                  onEndReached={() => {
                    if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
                  }}
                  onStatusChange={(row, status) => actions.setStatus(full([row]), status)}
                  onPriorityChange={(row, priority) => actions.setPriority(full([row]), priority)}
                  onDueDateChange={(row, date) => actions.setDueDate(full([row]), date)}
                  showKey={!sheet}
                  onOpen={(row) => (onOpenTask ? onOpenTask(row.id) : openEntity({ id: row.id }))}
                  onOpenEntity={openEntity}
                />
              </ContextMenuTrigger>
              <ContextMenuContent>
                {menuTask && (
                  <TaskMenuItems
                    task={byId.get(menuTask.id) ?? menuTask}
                    actions={actions}
                    onOpen={() => openEntity({ id: menuTask.id })}
                  />
                )}
              </ContextMenuContent>
            </ContextMenu>
          )}
      {quiet && canAdd && (
        // a new subtask starts at core's low priority and its parent's due date, both pickable
        <TaskDraftComposer
          label="Add subtask"
          placeholder="Subtask title"
          defaults={{ dueDate: task.dueDate }}
          onAdd={(draft) =>
            ipc.tasks.createSubtask
              .mutate({ parentTaskId: task.id, ...draft })
              .catch((error: unknown) => showError(error, 'Couldn’t add the subtask'))
          }
        />
      )}
    </DetailSection>
  );
}
