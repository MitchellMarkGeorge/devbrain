import { useMemo, useRef } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Add, Sort } from '@renderer/components/ui/icons';
import {
  TaskStatus,
  type Task,
  type SubtaskListItem,
  type SubtaskProgress,
  type TaskTreeItem,
} from '@common/types';
import {
  Button,
  DetailSection,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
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
import { useSettings } from '@renderer/shared/hooks/use-settings';
import { useMap } from '@renderer/shared/hooks/use-map';
import { useSetSetting } from '@renderer/features/settings/hooks/use-set-setting';
import { isSynced, SUBTASK_SORTS, subtaskTreeQuery, type SubtaskSort } from '../../api/queries';
import { parentsIn, subtasksShown, visibleRows } from '../../lib/tree';
import { TaskMenuItems } from '../menus/TaskMenus';
import { useCreateTask } from '../../hooks/use-create-task';
import { useTaskActions } from '../../hooks/use-task-actions';
import { TaskDraftComposer } from '../create/TaskDraftComposer';
import styles from './TaskSubtasksSection.module.css';

export interface TaskSubtasksSectionProps {
  /** the parent task, as `tasks.get` returns it */
  /**
   * the task, with its project and link (its subtasks show theirs only where they differ); its `subtaskProgress` (a listed task's) says how many rows to hold while the
   * subtasks load
   */
  task: Pick<Task, 'id' | 'title' | 'status' | 'external' | 'dueDate'> &
    Pick<SubtaskListItem, 'project' | 'link'> & {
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
  /**
   * the heading as a section's (13px, the text colour), on the task page; left out, `quiet`'s
   * secondary grey
   */
  tone?: 'default' | 'quiet';
}

/** The section's orders, as its menu names them. */
export const SUBTASK_SORT_LABELS: Record<SubtaskSort, string> = {
  createdAt: 'Created',
  priority: 'Priority',
  dueDate: 'Due date',
  status: 'Status',
  updatedAt: 'Last updated',
};

/**
 * A task's Subtasks: the done/total of its own subtasks over a `TaskList` of every task under it
 * (`tasks.subtree`), drawn as a tree: a subtask's own subtasks under it, joined by guide lines,
 * shown and hidden from its count. Each row changes status at once, opens on click, has the row
 * menu on right-click and the list keys, and shows its pills as the task list's rows do (its key,
 * and its link and project where they differ from its parent's; in a sheet's narrow column only
 * its priority and date).
 *
 * - **Order:** the heading's menu orders them (Created, Priority, Due date, Status, Last updated),
 *   siblings within each parent. It is the setting `tasks.subtaskSort`, so every task's Subtasks
 *   follow it, here and in a sheet. Shown once there are two rows to order.
 * - **Adding:** "+ Add" opens Create subtask (on the task page, `quiet`: "+ Add subtask" ending the
 *   list, opening a composer). A synced task's subtasks come from its provider, so it has no way to
 *   add one. With no subtasks and nothing to add, the section is left out.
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
  tone,
}: TaskSubtasksSectionProps) {
  const { subtaskSort: sort, subtaskInheritanceRules: inherits } = useSettings().tasks;
  const setSetting = useSetSetting();
  // a new order keeps the rows drawn until its own arrive: no skeleton between two orders
  const query = useQuery({ ...subtaskTreeQuery(task.id, sort), placeholderData: keepPreviousData });
  // every task under this one, its own subtasks at the left (core counts their depth from 1)
  const subtasks = useMemo<TaskTreeItem[]>(
    () => (query.data ?? []).map((row) => ({ ...row, depth: row.depth - 1 })),
    [query.data],
  );
  const byId = useMemo(() => new Map(subtasks.map((s) => [s.id as string, s])), [subtasks]);
  // what the user chose for each subtask with subtasks of its own: shown (the default) or hidden
  const { map: subtaskChoices, set: setSubtasksShown } = useMap<string, boolean>();
  const parentIds = useMemo(() => parentsIn(subtasks), [subtasks]);
  const shown = useMemo(() => visibleRows(subtasks, subtaskChoices), [subtasks, subtaskChoices]);
  const subtasksShownFor = (id: string) => {
    const row = byId.get(id);
    return row && parentIds.has(id) ? subtasksShown(row, subtaskChoices) : undefined;
  };
  const full = (rows: readonly { id: string }[]) => rows.flatMap((row) => byId.get(row.id) ?? []);
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const createTask = useCreateTask();
  const showError = useMutationErrorToast();
  const list = useRef<TaskListHandle>(null);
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
    // → shows the focused row's subtasks under it, ← hides them
    setSubtasksShown: (row, next) => setSubtasksShown(row.id, next),
    hasSubtasks: (row) => parentIds.has(row.id),
  });

  // the count is of the task's own subtasks, as its row's is: theirs are counted on their rows
  const own = subtasks.filter((s) => s.depth === 0);
  const done = own.filter((s) => s.status === TaskStatus.COMPLETED).length;
  if (query.isSuccess && subtasks.length === 0 && !canAdd) return null;
  // the task page shows a row's pills as the task list does; a sheet's column has no room. A
  // subtask's project and link are its parent's unless it was given its own, so a row shows them
  // only where they differ from its parent's (this task's, or the row its guide comes from):
  // the same pill isn't repeated down the list
  const pills = !sheet;
  const parentOf = (id: string) => {
    const parentId = byId.get(id)?.parentTaskId;
    return parentId === task.id ? task : parentId ? byId.get(parentId) : undefined;
  };
  const ownProject = (id: string) => {
    const parent = parentOf(id);
    return !parent || byId.get(id)?.project?.id !== parent.project?.id;
  };
  const ownLink = (id: string) => {
    const parent = parentOf(id);
    return !parent || byId.get(id)?.link?.id !== parent.link?.id;
  };
  // on the page the rows hang into the margin, their icons under the heading
  const hang = quiet && !sheet ? styles.hang : undefined;

  return (
    <DetailSection
      spacing={compact && !quiet ? 'sheet' : 'page'}
      tone={tone ?? (quiet ? 'quiet' : 'default')}
      headingLevel={headingLevel}
      title="Subtasks"
      glyph={
        own.length > 0 ? <ProgressRing value={done} total={own.length} size={12} /> : undefined
      }
      count={own.length > 0 ? `${done}/${own.length}` : undefined}
      action={
        (subtasks.length > 1 || (!quiet && canAdd)) && (
          <>
            {/* nothing to order with one row */}
            {subtasks.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Sort}
                      className={hang && styles.order}
                      aria-label={`Order subtasks: ${SUBTASK_SORT_LABELS[sort]}`}
                    >
                      {SUBTASK_SORT_LABELS[sort]}
                    </Button>
                  }
                />
                <DropdownMenuContent width="sm" align="end">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Order by</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={sort}
                      onValueChange={(value: SubtaskSort) =>
                        void setSetting({ path: 'settings.tasks.subtaskSort', value })
                      }
                    >
                      {SUBTASK_SORTS.map((value) => (
                        <DropdownMenuRadioItem key={value} value={value}>
                          {SUBTASK_SORT_LABELS[value]}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {!quiet && canAdd && (
              <Button
                size="sm"
                icon={Add}
                onClick={() =>
                  createTask({ parent: { id: task.id, title: task.title, status: task.status } })
                }
              >
                Add
              </Button>
            )}
          </>
        )
      }
    >
      {query.isPending
        ? // a row's placeholder per subtask the task counts (a few at most), none for a task with
          // none: the section holds its height as they arrive, and a task with none never shows one
          Array.from({ length: skeletonRows(task) }, (_, index) => (
            <TaskRowSkeleton
              key={index}
              className={hang}
              titleWidth={[220, 180, 240, 200][index]}
              pill={false}
              sourceKey={!sheet && !!task.external}
            />
          ))
        : subtasks.length > 0 && (
            <KeyScope name="list" commands={keys}>
              <TaskList
                className={hang}
                compact={compact}
                ref={list}
                tasks={shown}
                // a tree: a subtask's own subtasks under it, joined by guide lines
                nested
                // drawn inside the page, which has its own end: no space after its last row
                endSpace={0}
                subtasksShown={(row) => subtasksShownFor(row.id)}
                onSubtasksShownChange={(row, next) => setSubtasksShown(row.id, next)}
                // its rows name no parent: the parent is the task this section is on, or the row
                // the guide comes from
                showParent={false}
                // on the page a subtask shows its pills, as in the task list (its project and link
                // only where they aren't its parent's); in the sheet's narrow column its title,
                // priority and date
                showProject={pills && ((row) => ownProject(row.id))}
                showLink={pills && ((row) => ownLink(row.id))}
                selectionBar={false}
                onStatusChange={(row, status) => actions.setStatus(full([row]), status)}
                onPriorityChange={(row, priority) => actions.setPriority(full([row]), priority)}
                onDueDateChange={(row, date) => actions.setDueDate(full([row]), date)}
                showKey={!sheet}
                onOpen={(row) => (onOpenTask ? onOpenTask(row.id) : openEntity({ id: row.id }))}
                onOpenEntity={openEntity}
                rowMenu={(row) => {
                  const subtask = byId.get(row.id);
                  const open = subtasksShownFor(row.id);
                  return (
                    subtask && (
                      <TaskMenuItems
                        task={subtask}
                        actions={actions}
                        onOpen={() => openEntity({ id: subtask.id })}
                        subtasks={
                          open === undefined
                            ? undefined
                            : { shown: open, onToggle: () => setSubtasksShown(row.id, !open) }
                        }
                      />
                    )
                  );
                }}
              />
            </KeyScope>
          )}
      {quiet && canAdd && (
        // a new subtask starts at core's low priority and, where the settings say a subtask takes
        // it, its parent's due date; both pickable. Its project and link are left to core, which
        // gives it the parent's by the same settings
        <TaskDraftComposer
          triggerClassName={hang}
          label="Add subtask"
          placeholder="Subtask title"
          defaults={{ dueDate: inherits.dueDate ? task.dueDate : null }}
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
