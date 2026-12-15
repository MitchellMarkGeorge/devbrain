import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DndContext, DragOverlay, type DropAnimation } from '@dnd-kit/core';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import type { TaskId } from '@common/ids';
import { TaskStatus, type TaskListItem } from '@common/types';
import {
  Board,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DropdownMenuItem,
  TASK_STATUS_LABELS,
  useFormat,
  type BoardColumnHandle,
} from '@renderer/components';
import { Add, Checklist, ChevronsDownUp } from '@renderer/components/ui/icons';
import {
  KeyScope,
  useBoardCommands,
  type BoardKeyTarget,
  type ListPicker,
} from '@renderer/keyboard';
import { useRangeSelection } from '@renderer/components/lib/selection';
import { trpc } from '@renderer/ipc';
import { useSetSetting } from '@renderer/features/settings/hooks/use-set-setting';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import {
  boardAnnouncements,
  boardCollisions,
  boardInstructions,
  compareBySort,
  DraggableCard,
  DragPreview,
  dragTask,
  DroppableColumn,
  placeCards,
  useBoardSensors,
} from './board-drag';
import { prefetchTaskSheet, taskListQuery } from '../../../api/queries';
import {
  CLEAR_FILTERS,
  hasFilters,
  onlyProjectOf,
  statusesOf,
  taskFilterOf,
  taskSortOf,
  TASKS_PAGE_SIZE,
  type ResolvedTasksSearch,
  type TaskFilter,
  type TaskSort,
} from '../../../api/search';
import { TaskMenuItems } from '../../menus/TaskMenus';
import { TasksBoardLoading, TasksEmptyState, TasksErrorState } from '../TasksStates';
import { TasksSelectionBar } from '../TasksSelectionBar';
import styles from '../TasksView.module.css';
import { useCreateTask } from '../../../hooks/use-create-task';
import { useTaskActions } from '../../../hooks/use-task-actions';
import { useTasksSearch } from '../../../hooks/use-tasks-search';
import { DURATION, EASE } from '@renderer/styles/tokens';

export interface TasksBoardProps {
  resolved: ResolvedTasksSearch;
  /** shows a task in the sheet (`?sheet=tsk_…`) */
  onOpen: (id: TaskId) => void;
  /** the task in the sheet: its card is lifted, as the calendar lifts its item */
  openId?: string;
  /** whether rows and cards show their project pill (see `TasksView`) */
  showProjectPill: boolean;
}

// one column's tasks: its own infinite query, idle while the column isn't shown
function useColumn(status: TaskStatus, base: TaskFilter, sort: TaskSort, shown: TaskStatus[]) {
  const filter = { ...base, status };
  const enabled = shown.includes(status);
  const query = useInfiniteQuery({
    ...taskListQuery({ filter, sort, limit: TASKS_PAGE_SIZE }),
    enabled,
  });
  // the column's count: core counts what the filter matches (`tasks.count`), so it shows before
  // every page has loaded
  const counted = useQuery({ ...trpc.tasks.count.queryOptions({ filter }), enabled });
  const tasks = query.data?.pages.flatMap((page) => page.items) ?? [];
  // while the count loads, what is loaded once it is all of it
  const count = counted.data ?? (query.isSuccess && !query.hasNextPage ? tasks.length : undefined);
  return { status, query, tasks, count };
}

// how the drop chip names the page's sort: "Moves to In progress, by due date"
const SORT_PHRASES: Record<ResolvedTasksSearch['sort'], string> = {
  priority: 'by priority',
  due_date: 'by due date',
  status: 'by status',
  created_at: 'newest first',
  updated_at: 'by last updated',
};

/**
 * The board view (Figma `7158:14338`): a virtualized `BoardColumn` per status, each its own
 * `tasks.list` infinite query with the page's other filters, loading more as it scrolls. A click
 * on a card opens it in the sheet; dragging a card to another column (`board-drag.tsx`, by pointer
 * or keyboard) sets its status, and the card moves at once, to the top of that column until the
 * columns refetch. A synced task's card can't be dragged, as its status is its provider's. A
 * right-click opens the task's menu.
 */
export function TasksBoard({ resolved, onOpen, openId, showProjectPill }: TasksBoardProps) {
  const { now } = useFormat();
  const { search, setSearch } = useTasksSearch();
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const createTask = useCreateTask();
  const queryClient = useQueryClient();
  // the columns: the view's statuses (Cancelled only when the Status filter asks for it)
  const shown = statusesOf(resolved);
  // the page's filters other than status (each column adds its own); an overdue filter keeps its
  // "open only", and Upcoming its dates
  const base = taskFilterOf(
    { ...resolved, status: resolved.status === 'upcoming' ? 'upcoming' : 'all', statuses: [] },
    now,
  );
  const sort = taskSortOf(resolved);

  // the four, always called in the same order (hooks can't vary in number)
  const all = [
    useColumn(TaskStatus.NOT_STARTED, base, sort, shown),
    useColumn(TaskStatus.IN_PROGRESS, base, sort, shown),
    useColumn(TaskStatus.COMPLETED, base, sort, shown),
    useColumn(TaskStatus.CANCELLED, base, sort, shown),
  ];
  const columns = all.filter((column) => shown.includes(column.status));
  // a moved card shows where the page's sort puts it, and the cards around it move over together
  const compare = useMemo(() => compareBySort(sort), [sort.sortBy, sort.direction]); // eslint-disable-line react-hooks/exhaustive-deps
  const placed = placeCards(columns, compare);
  const byId = new Map<string, TaskListItem>();
  for (const column of placed) for (const task of column.tasks) byId.set(task.id, task);

  const [menuTask, setMenuTask] = useState<TaskListItem | null>(null);
  const [dragging, setDragging] = useState<TaskListItem | null>(null);
  const sensors = useBoardSensors();

  // Every card selects, as every row does: the checkbox on hover, on every card once any is
  // selected, and the selection bar over the board. A shift-click selects from the card ticked
  // last to this one, in its column
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const lastTicked = useRef<{ status: TaskStatus; id: string } | null>(null);
  const [picker, setPicker] = useState<ListPicker | null>(null);
  const selectedTasks = selectedIds.flatMap((id) => byId.get(id) ?? []);
  // Shift+↓ ↑ (down a column) and ⌘A, over the cards in column order
  const shiftRange = useRangeSelection([...byId.keys()], new Set(selectedIds), (next) =>
    setSelectedIds([...next]),
  );
  const toggle = (status: TaskStatus, id: string, range: boolean) => {
    const column = placed.find((c) => c.status === status)?.tasks ?? [];
    const last = lastTicked.current;
    if (range && last && last.status === status) {
      const from = column.findIndex((task) => task.id === last.id);
      const to = column.findIndex((task) => task.id === id);
      if (from >= 0 && to >= 0) {
        const ids = column.slice(Math.min(from, to), Math.max(from, to) + 1).map((t) => t.id);
        setSelectedIds((selected) => [...new Set([...selected, ...ids])]);
        lastTicked.current = { status, id };
        return;
      }
    }
    lastTicked.current = { status, id };
    shiftRange.reset();
    setSelectedIds((selected) =>
      selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id],
    );
  };

  // the Completed column folded to a strip, from its "…" (the settings file's, so it stays so)
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const setSetting = useSetSetting();
  const completedFolded = settings.tasks.boardCompletedFolded;
  const setCompletedFolded = (folded: boolean) =>
    setSetting({ path: 'settings.tasks.boardCompletedFolded', value: folded });

  // The board's keys: ↓ ↑ in a column, → ← across columns, Home End, and the keys on a card. Its
  // scope is ambient, so they work on arriving, wherever focus was left outside another region; all
  // of them step aside while a card is picked up, for dnd-kit's
  const columnHandles = useRef(new Map<TaskStatus, BoardColumnHandle>());
  // the card focus was last on, by column and id: where a key from outside the board goes on from
  const lastCard = useRef<{ status: TaskStatus; id: string } | null>(null);
  const picked = useRef(false);
  const target = useRef<BoardKeyTarget<TaskListItem> | null>(null);
  // over the columns as drawn: a key reads it only once they have rendered
  useLayoutEffect(() => {
    const base = boardTarget(
      placed,
      columnHandles.current,
      lastCard,
      byId,
      picked,
      shiftRange.extend,
    );
    target.current = {
      ...base,
      // a move without Shift ends an extending: the next begins where focus is then
      move: (columns, cards) => {
        shiftRange.reset();
        base.move(columns, cards);
      },
      selectedItems: () => selectedTasks,
      toggleSelected: () => {
        const item = target.current?.focusedItem();
        if (item) toggle(item.status, item.id, false);
      },
      clearSelection: () => {
        shiftRange.reset();
        setSelectedIds([]);
      },
      selectAll: () => {
        shiftRange.reset();
        setSelectedIds([...byId.keys()]);
      },
    };
  });
  const keys = useBoardCommands(target, {
    open: (task) => onOpen(task.id as TaskId),
    setStatus: (tasks, status) => actions.setStatus(tasks, status),
    toggleFavorite: (tasks) => actions.toggleFavorite(tasks),
    trash: (tasks) => {
      actions.trash(tasks);
    },
    openPicker: setPicker,
  });

  if (columns.every((column) => column.query.isPending)) {
    return <TasksBoardLoading columns={columns.length} />;
  }
  if (columns.some((column) => column.query.isError)) {
    return <TasksErrorState onRetry={() => columns.forEach((column) => column.query.refetch())} />;
  }
  if (columns.every((column) => !column.query.isPending && column.tasks.length === 0)) {
    return (
      <TasksEmptyState
        filtered={hasFilters(search)}
        onClearFilters={() => setSearch(CLEAR_FILTERS)}
      />
    );
  }

  // "Add task" files the task in the project the board is filtered to, if it is just one
  const projectId = onlyProjectOf(resolved);
  return (
    // positioned, for the selection bar floating over the board's bottom
    <div className={styles.region}>
      {/* DndContext draws no element: the board itself is the right-click area and the key scope */}
      <DndContext
        sensors={sensors}
        collisionDetection={boardCollisions}
        accessibility={{
          announcements: boardAnnouncements,
          screenReaderInstructions: boardInstructions,
        }}
        onDragStart={({ active }) => {
          picked.current = true;
          setDragging(dragTask(active.data.current) ?? null);
        }}
        onDragCancel={() => {
          picked.current = false;
          setDragging(null);
        }}
        onDragEnd={({ active, over }) => {
          picked.current = false;
          setDragging(null);
          const task = dragTask(active.data.current);
          const status = over?.id as TaskStatus | undefined;
          if (task && status && task.status !== status) actions.setStatus([task], status);
        }}
      >
        <ContextMenu>
          <ContextMenuTrigger
            render={<KeyScope name="board" ambient commands={keys} render={<Board />} />}
            onContextMenu={(event) => {
              const card = (event.target as Element).closest<HTMLElement>('[data-task-id]');
              const task = card ? (byId.get(card.dataset.taskId ?? '') ?? null) : null;
              setMenuTask(task);
              if (!task) event.preventDefault();
            }}
          >
            {placed.map(({ status, query, tasks, count }) => (
              <DroppableColumn
                key={status}
                status={status}
                tasks={tasks}
                count={count}
                // folded, a card dropped on the strip still completes its task
                folded={status === TaskStatus.COMPLETED && completedFolded}
                onFoldedChange={
                  status === TaskStatus.COMPLETED
                    ? (folded) => setCompletedFolded(folded)
                    : undefined
                }
                menu={
                  <>
                    {status !== TaskStatus.COMPLETED && status !== TaskStatus.CANCELLED && (
                      <DropdownMenuItem
                        icon={Add}
                        onClick={() => createTask({ defaults: { status, projectId } })}
                      >
                        Add task
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      icon={Checklist}
                      disabled={tasks.length === 0}
                      onClick={() =>
                        setSelectedIds((selected) => [
                          ...new Set([...selected, ...tasks.map((task) => task.id)]),
                        ])
                      }
                    >
                      Select all
                    </DropdownMenuItem>
                    {status === TaskStatus.COMPLETED && (
                      <DropdownMenuItem
                        icon={ChevronsDownUp}
                        onClick={() => setCompletedFolded(true)}
                      >
                        Fold
                      </DropdownMenuItem>
                    )}
                  </>
                }
                // shown over the column while a card from another is dragged over it
                dropLabel={`Moves to ${TASK_STATUS_LABELS[status]}, ${SORT_PHRASES[resolved.sort]}`}
                handle={(handle) => {
                  if (handle) columnHandles.current.set(status, handle);
                  else columnHandles.current.delete(status);
                }}
                add={status !== TaskStatus.COMPLETED && status !== TaskStatus.CANCELLED}
                onAdd={() => createTask({ defaults: { status, projectId } })}
                onOpen={(task) => onOpen(task.id as TaskId)}
                onDueDateChange={(task, date) => {
                  const full = byId.get(task.id);
                  if (full) actions.setDueDate([full], date);
                }}
                onEndReached={() => {
                  if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
                }}
                renderCard={(card, task) => (
                  <DraggableCard
                    {...card}
                    selected={selectedIds.includes(task.id)}
                    open={task.id === openId}
                    selecting={selectedIds.length > 0}
                    onSelect={(range) => toggle(status, task.id, range)}
                    showProject={showProjectPill}
                    onOpenEntity={openEntity}
                    // the sheet's task and subtasks start loading before the click
                    onPointerEnter={() => prefetchTaskSheet(queryClient, task.id as TaskId)}
                    onFocus={() => {
                      lastCard.current = { status, id: task.id };
                      prefetchTaskSheet(queryClient, task.id as TaskId);
                    }}
                  />
                )}
              />
            ))}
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
        {/* the card under the pointer: drawn over everything, so a column's scroll can't clip it */}
        <DragOverlay dropAnimation={dropAnimation()}>
          {dragging && <DragPreview task={dragging} showProject={showProjectPill} />}
        </DragOverlay>
      </DndContext>
      <TasksSelectionBar
        tasks={selectedTasks}
        actions={actions}
        picker={picker}
        onPickerChange={setPicker}
        onClear={() => {
          setSelectedIds([]);
          // the bar is going: focus back to the card it was last on
          target.current?.move(0, 0);
        }}
      />
    </div>
  );
}

/**
 * The dropped card easing into its place and lying flat (200ms, `ease-move`): dnd-kit's drop
 * animation at motion.md's timings. The card's `lifted` mark comes off as it starts, so its tilt
 * and growth ease back too. None under reduced motion: the card is simply in its place.
 */
function dropAnimation(): DropAnimation | null {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  return {
    duration: DURATION['duration-medium'] * 1000,
    easing: `cubic-bezier(${EASE['ease-move'].join(', ')})`,
    sideEffects: ({ dragOverlay }) => {
      dragOverlay.node.querySelector('[data-lifted]')?.removeAttribute('data-lifted');
      return undefined;
    },
  };
}

/**
 * What the board does for its keys (`BoardKeyTarget`), over the columns as drawn and each column's
 * handle. A card is found by focus first (a key can come before its focus has rendered), else by
 * the card focus was last on.
 */
function boardTarget(
  columns: readonly { status: TaskStatus; tasks: readonly { id: string }[] }[],
  handles: ReadonlyMap<TaskStatus, BoardColumnHandle>,
  lastCard: { current: { status: TaskStatus; id: string } | null },
  byId: ReadonlyMap<string, TaskListItem>,
  picked: { current: boolean },
  /** selects from where the extending began (or `from`) to `to`, as `RangeSelection.extend` */
  extend: (from: string | undefined, to: string) => void,
): BoardKeyTarget<TaskListItem> {
  // the columns with cards, in order
  const filled = columns.filter((column) => column.tasks.length > 0);
  // the focused card's place: its column among the filled ones, and its index there
  const place = (): { column: number; index: number } | undefined => {
    for (const [column, { status }] of filled.entries()) {
      const index = handles.get(status)?.focusedIndex() ?? -1;
      if (index >= 0) return { column, index };
    }
    const last = lastCard.current;
    if (!last) return undefined;
    const column = filled.findIndex(({ status }) => status === last.status);
    const index = column >= 0 ? filled[column].tasks.findIndex(({ id }) => id === last.id) : -1;
    return index >= 0 ? { column, index } : undefined;
  };
  const focusAt = (column: number, index: number) => {
    const status = filled[column]?.status;
    if (status !== undefined) handles.get(status)?.focusAt(index);
  };
  return {
    focusedItem: () => {
      const at = filled.find(({ status }) => (handles.get(status)?.focusedIndex() ?? -1) >= 0);
      const index = at ? (handles.get(at.status)?.focusedIndex() ?? -1) : -1;
      return at && index >= 0 ? byId.get(at.tasks[index].id) : undefined;
    },
    move: (columns, cards) => {
      if (filled.length === 0) return;
      const from = place();
      if (!from) {
        // from no card: the first column's first card, or its last for up
        focusAt(0, cards < 0 ? filled[0].tasks.length - 1 : 0);
        return;
      }
      if (columns !== 0) {
        const to = Math.max(0, Math.min(filled.length - 1, from.column + columns));
        focusAt(to, Math.min(from.index, filled[to].tasks.length - 1));
      } else {
        focusAt(from.column, from.index + cards);
      }
    },
    focusFirst: () => focusAt(place()?.column ?? 0, 0),
    focusLast: () => {
      const column = place()?.column ?? 0;
      focusAt(column, (filled[column]?.tasks.length ?? 1) - 1);
    },
    extendSelection: (by) => {
      if (filled.length === 0) return;
      const from = place();
      const column = from?.column ?? 0;
      const tasks = filled[column].tasks;
      const to = from
        ? Math.max(0, Math.min(tasks.length - 1, from.index + by))
        : by < 0
          ? tasks.length - 1
          : 0;
      extend(from ? tasks[from.index].id : undefined, tasks[to].id);
      focusAt(column, to);
    },
    dragging: () => picked.current,
  };
}
