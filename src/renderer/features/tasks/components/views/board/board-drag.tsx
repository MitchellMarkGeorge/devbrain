import { forwardRef, type KeyboardEvent, type PointerEvent } from 'react';
import { m } from 'motion/react';
import {
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { TaskStatus, type TaskListItem } from '@common/types';
import {
  BoardCard,
  BoardColumn,
  TASK_STATUS_LABELS,
  type BoardCardProps,
  type BoardColumnProps,
} from '@renderer/components';
import { isSynced } from '../../../api/queries';
import type { TaskSort } from '../../../api/search';
import { DURATION, EASE, SIZE, SPACING } from '@renderer/styles/tokens';

// Dragging a card to another column on the board, with dnd-kit: by pointer, or from the keyboard
// (Space picks the focused card up, ← and → move it between columns, Space or Enter drops it, Esc
// puts it back). The columns are the drop targets, each by its status.

/** What a drag carries: the task, so the drop and the overlay don't look it up again. */
interface DragData {
  task: TaskListItem;
}

export function dragTask(data: unknown): TaskListItem | undefined {
  return (data as DragData | undefined)?.task;
}

/**
 * A column that takes dropped cards; its drop target's id is its status. While a card from another
 * column is over it, its cards dim under a panel saying how the column is ordered (`dropLabel`,
 * "Sorted by Due date"): the card goes where the page's sort puts it, not to a place the pointer
 * picks.
 */
export const DroppableColumn = forwardRef<HTMLElement, BoardColumnProps>(function DroppableColumn(
  { dropLabel, ...props },
  ref,
) {
  const { setNodeRef, isOver, active } = useDroppable({ id: props.status });
  // the column a card would move to: not the one it's in
  const target = isOver && dragTask(active?.data.current)?.status !== props.status;
  return (
    <BoardColumn
      {...props}
      dropLabel={target ? dropLabel : undefined}
      ref={(el) => {
        setNodeRef(el);
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      data-drop-target={target ? '' : undefined}
    />
  );
});

/**
 * A card that can be dragged: the column's props, with dnd-kit's. A synced task's can't be, as its
 * status is its provider's.
 */
export const DraggableCard = forwardRef<HTMLDivElement, BoardCardProps>(function DraggableCard(
  { task, onKeyDown, className, ...props },
  ref,
) {
  const full = task as TaskListItem & { id: string };
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({
    id: full.id,
    data: { task: full } satisfies DragData,
    disabled: isSynced(full),
  });
  return (
    // the cards move over together when one arrives or leaves (a drop, a refetch): Motion's
    // layout move on each drawn card, in `duration-medium` on `ease-move` (none under reduced
    // motion). The wrapper is no row of its own: the card is
    // measured again only when the card's place in its column changes, so a scroll (which redraws
    // the virtualized cards) moves nothing
    <m.div
      layout="position"
      layoutDependency={(props as { 'data-index'?: number })['data-index']}
      transition={CARD_MOVE}
      role="none"
    >
      <BoardCard
        {...attributes}
        // a row has no pressed state: dnd-kit's live region announces the drag
        aria-pressed={undefined}
        {...props}
        // a row of the column's grid, not dnd-kit's button; the instructions are dnd-kit's
        role="row"
        task={task}
        ref={(el) => {
          setNodeRef(el);
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        className={className}
        // its place while it's dragged: a faint copy
        placeholder={isDragging}
        onPointerDown={(event: PointerEvent<HTMLDivElement>) => listeners?.onPointerDown?.(event)}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          listeners?.onKeyDown?.(event);
          // while it's dragged, the keys are the drag's (dnd-kit's, on the document; the board's own
          // commands step aside meanwhile): the arrows don't scroll the column
          if (isDragging) event.preventDefault();
          onKeyDown?.(event);
        }}
      />
    </m.div>
  );
});

const CARD_MOVE = { duration: DURATION['duration-medium'], ease: EASE['ease-move'] };

/**
 * The card under the pointer while one is dragged: a picture of the card, which keeps its place
 * (and the focus, in a keyboard drag) in its column as the placeholder. So assistive technology
 * hears the card once, the copy is hidden from it and out of the tab order.
 */
export function DragPreview({ task, showProject }: { task: TaskListItem; showProject: boolean }) {
  return <BoardCard task={task} showProject={showProject} lifted aria-hidden tabIndex={-1} />;
}

// a column's cards' scroller (BoardColumn marks it), and the padding the cards have inside it
// (`.cards` in BoardColumn's styles: space-1 above, board-card-gap at the sides): a card moved by
// keyboard is drawn where they start
const CARDS = '[data-board-cards]';
const CARDS_PADDING_TOP = SPACING['space-1'];
const CARDS_PADDING_SIDE = SIZE['board-card-gap'];

// ← and → move a dragged card to the next column, its preview to the top of that column's cards
// (whose panel says where it will go); back in its own column it returns to its place.
// ↑ and ↓ do nothing (a column's order is the page's sort)
const toNextColumn: KeyboardCoordinateGetter = (event, { context }) => {
  const step = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
  if (event.code === 'ArrowUp' || event.code === 'ArrowDown') event.preventDefault();
  if (step === 0) return undefined;
  event.preventDefault();
  const columns = [...context.droppableRects.entries()].sort(([, a], [, b]) => a.left - b.left);
  const at = context.over ? columns.findIndex(([id]) => id === context.over?.id) : -1;
  const next = columns[at + step];
  if (!next) return undefined;
  const [id, rect] = next;
  if (id === dragTask(context.active?.data.current)?.status && context.activeNode) {
    const home = context.activeNode.getBoundingClientRect();
    return { x: home.left, y: home.top };
  }
  const cards = context.droppableContainers.get(id)?.node.current?.querySelector(CARDS);
  const top = cards ? cards.getBoundingClientRect().top + CARDS_PADDING_TOP : rect.top;
  return { x: rect.left + CARDS_PADDING_SIDE, y: top };
};

/** Pointer and keyboard; a press becomes a drag once the pointer moves 4px, so a click opens. */
export function useBoardSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: toNextColumn,
      // Enter opens a card, so only Space picks one up
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );
}

/** The column under the pointer; from the keyboard, the column the card overlaps most. */
export const boardCollisions: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : rectIntersection(args);
};

const columnName = (id: unknown) => TASK_STATUS_LABELS[id as TaskStatus] ?? 'a column';
const titleOf = (data: unknown) => dragTask(data)?.title ?? 'The task';

/** What a screen reader hears, in the tasks' and columns' names. */
export const boardAnnouncements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${titleOf(active.data.current)}.`,
  onDragOver: ({ active, over }) =>
    over
      ? `${titleOf(active.data.current)} is over ${columnName(over.id)}.`
      : `${titleOf(active.data.current)} is no longer over a column.`,
  onDragEnd: ({ active, over }) =>
    over
      ? `${titleOf(active.data.current)} was moved to ${columnName(over.id)}.`
      : `${titleOf(active.data.current)} was put back.`,
  onDragCancel: ({ active }) => `${titleOf(active.data.current)} was put back.`,
};

export const boardInstructions = {
  draggable:
    'To move a task to another column, press Space to pick it up, then the left and right ' +
    'arrow keys. Press Space or Enter to drop it, or Escape to put it back.',
};

/**
 * The order of `sort` over loaded tasks, as core reads them (`compareTasks` in core's
 * tasks/filter.ts): by the sort's field in its direction, an undated task after every dated one,
 * then by id the same way.
 */
export function compareBySort(sort: TaskSort): (a: TaskListItem, b: TaskListItem) => number {
  const sign = sort.direction === 'asc' ? 1 : -1;
  const valueOf = (task: TaskListItem): number | string | null => {
    const value = task[sort.sortBy] as Date | number | string | null;
    return value instanceof Date ? value.getTime() : value;
  };
  return (a, b) => {
    const x = valueOf(a);
    const y = valueOf(b);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * sign;
    }
    return a.id === b.id ? 0 : (a.id < b.id ? -1 : 1) * sign;
  };
}

/**
 * Each column's cards with a status change shown at once: a card whose task has moved to another
 * shown column (an optimistic drop, before the columns refetch) is drawn in that column instead,
 * where `compare` (the page's sort) puts it among the cards loaded, or at the top without one,
 * unless that column has it already. A failed write puts its status back, and the card with it.
 */
export function placeCards<C extends { status: TaskStatus; tasks: TaskListItem[] }>(
  columns: C[],
  compare?: (a: TaskListItem, b: TaskListItem) => number,
): C[] {
  const shown = new Set(columns.map((column) => column.status));
  const home = new Set<string>();
  for (const column of columns) {
    for (const task of column.tasks) if (task.status === column.status) home.add(task.id);
  }
  const moved = new Map<TaskStatus, TaskListItem[]>();
  for (const column of columns) {
    for (const task of column.tasks) {
      if (task.status === column.status || !shown.has(task.status) || home.has(task.id)) continue;
      moved.set(task.status, [...(moved.get(task.status) ?? []), task]);
    }
  }
  return columns.map((column) => {
    const arrived = moved.get(column.status) ?? [];
    const stayed = column.tasks.filter(
      (task) => task.status === column.status || !shown.has(task.status),
    );
    return {
      ...column,
      tasks: compare ? insertSorted(stayed, arrived, compare) : [...arrived, ...stayed],
    };
  });
}

// `cards` (in order) with each of `arrived` placed where `compare` puts it
function insertSorted(
  cards: TaskListItem[],
  arrived: TaskListItem[],
  compare: (a: TaskListItem, b: TaskListItem) => number,
): TaskListItem[] {
  const result = [...cards];
  for (const task of arrived) {
    const at = result.findIndex((card) => compare(task, card) < 0);
    result.splice(at < 0 ? result.length : at, 0, task);
  }
  return result;
}
