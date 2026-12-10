import { useLayoutEffect, useRef, useState } from 'react';
import { DndContext, DragOverlay, type DropAnimation } from '@dnd-kit/core';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { TaskId } from '@common/ids';
import { TaskStatus, type TaskListItem } from '@common/types';
import {
  Board,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  useFormat,
  type BoardColumnHandle,
} from '@renderer/components';
import { KeyScope, useBoardCommands, type BoardKeyTarget } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import {
  boardAnnouncements,
  boardCollisions,
  boardInstructions,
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
  STATUS_OF,
  taskFilterOf,
  taskSortOf,
  TASKS_PAGE_SIZE,
  type ResolvedTasksSearch,
  type TaskFilter,
  type TaskSort,
} from '../../../api/search';
import { TaskMenuItems } from '../../menus/TaskMenus';
import { SORT_LABELS } from '../TasksToolbar';
import { TasksEmptyState, TasksErrorState, TasksLoading } from '../TasksStates';
import { useCreateTask } from '../../../hooks/use-create-task';
import { useTaskActions } from '../../../hooks/use-task-actions';
import { useTasksSearch } from '../../../hooks/use-tasks-search';
import { DURATION, EASE } from '@renderer/styles/tokens';

export interface TasksBoardProps {
  resolved: ResolvedTasksSearch;
  /** shows a task in the sheet (`?sheet=tsk_…`) */
  onOpen: (id: TaskId) => void;
  /** whether rows and cards show their project pill (see `TasksView`) */
  showProjectPill: boolean;
}

/**
 * The columns the status filter shows: open tasks in Not started and In progress, all of them
 * with Completed too, and one status in a column of its own. Cancelled shows only when filtered to.
 */
export function boardStatuses(status: ResolvedTasksSearch['status']): TaskStatus[] {
  if (status === 'open') return [TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS];
  if (status === 'all') {
    return [TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED];
  }
  return [STATUS_OF[status]];
}

// one column's tasks: its own infinite query, idle while the column isn't shown
function useColumn(status: TaskStatus, base: TaskFilter, sort: TaskSort, shown: TaskStatus[]) {
  const query = useInfiniteQuery({
    ...taskListQuery({ filter: { ...base, status }, sort, limit: TASKS_PAGE_SIZE }),
    enabled: shown.includes(status),
  });
  const tasks = query.data?.pages.flatMap((page) => page.items) ?? [];
  return { status, query, tasks };
}

/**
 * The board view (Figma `7158:14338`): a virtualized `BoardColumn` per status, each its own
 * `tasks.list` infinite query with the page's other filters, loading more as it scrolls. A click
 * on a card opens it in the sheet; dragging a card to another column (`board-drag.tsx`, by pointer
 * or keyboard) sets its status, and the card moves at once, to the top of that column until the
 * columns refetch. A synced task's card can't be dragged, as its status is its provider's. A
 * right-click opens the task's menu.
 */
export function TasksBoard({ resolved, onOpen, showProjectPill }: TasksBoardProps) {
  const { now } = useFormat();
  const { search, setSearch } = useTasksSearch();
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const createTask = useCreateTask();
  const queryClient = useQueryClient();
  const shown = boardStatuses(resolved.status);
  // the page's filters other than status (each column adds its own); an overdue filter keeps its
  // "open only"
  const base = taskFilterOf({ ...resolved, status: 'all' }, now);
  const sort = taskSortOf(resolved);

  // the four, always called in the same order (hooks can't vary in number)
  const all = [
    useColumn(TaskStatus.NOT_STARTED, base, sort, shown),
    useColumn(TaskStatus.IN_PROGRESS, base, sort, shown),
    useColumn(TaskStatus.COMPLETED, base, sort, shown),
    useColumn(TaskStatus.CANCELLED, base, sort, shown),
  ];
  const columns = all.filter((column) => shown.includes(column.status));
  const placed = placeCards(columns);
  const byId = new Map<string, TaskListItem>();
  for (const column of placed) for (const task of column.tasks) byId.set(task.id, task);

  const [menuTask, setMenuTask] = useState<TaskListItem | null>(null);
  const [dragging, setDragging] = useState<TaskListItem | null>(null);
  const sensors = useBoardSensors();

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
    target.current = boardTarget(placed, columnHandles.current, lastCard, byId, picked);
  });
  const keys = useBoardCommands(target, {
    open: (task) => onOpen(task.id as TaskId),
    setStatus: (tasks, status) => actions.setStatus(tasks, status),
    toggleFavorite: (tasks) => actions.toggleFavorite(tasks),
    trash: (tasks) => {
      actions.trash(tasks);
    },
  });

  if (columns.every((column) => column.query.isPending)) return <TasksLoading />;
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
    // DndContext draws no element: the board itself is the right-click area and the key scope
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
          {placed.map(({ status, query, tasks }) => (
            <DroppableColumn
              key={status}
              status={status}
              tasks={tasks}
              // shown over the column while a card from another is dragged over it
              dropLabel={`Sorted by ${SORT_LABELS[resolved.sort]}`}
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
    dragging: () => picked.current,
  };
}
