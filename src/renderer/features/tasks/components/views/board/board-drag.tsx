import { forwardRef, useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import {
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDndContext,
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
import styles from './TasksBoard.module.css';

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

// a card's height before it is measured, for the incoming slot
const CARD_HEIGHT = 96;

/**
 * A column that takes dropped cards; its drop target's id is its status. While a card from another
 * column is over it, an empty slot the card's height opens at the top of its cards, where the card
 * lands (it goes to the top until the columns refetch); a keyboard move scrolls the column back to
 * its top, so the slot is in view.
 */
export const DroppableColumn = forwardRef<HTMLElement, BoardColumnProps>(
  function DroppableColumn(props, ref) {
    const { setNodeRef, isOver, active } = useDroppable({ id: props.status });
    const { activatorEvent } = useDndContext();
    // the column a card would move to: not the one it's in
    const target = isOver && dragTask(active?.data.current)?.status !== props.status;
    const height = active?.rect.current.initial?.height ?? CARD_HEIGHT;
    const byKeyboard = activatorEvent?.type === 'keydown';
    const section = useRef<HTMLElement | null>(null);
    useEffect(() => {
      // the slot opens at the top of the cards: bring them back there
      if (target && byKeyboard) {
        section.current?.querySelector(CARDS)?.scrollTo({ top: 0 });
      }
    }, [target, byKeyboard]);
    return (
      <BoardColumn
        {...props}
        incoming={target ? height : undefined}
        ref={(el) => {
          setNodeRef(el);
          section.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        data-drop-target={target ? '' : undefined}
      />
    );
  },
);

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
    <BoardCard
      {...attributes}
      {...props}
      // the column's list item, not dnd-kit's button; the instructions are dnd-kit's
      role="listitem"
      task={task}
      ref={(el) => {
        setNodeRef(el);
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      className={isDragging ? `${styles.dragging} ${className ?? ''}` : className}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => listeners?.onPointerDown?.(event)}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        listeners?.onKeyDown?.(event);
        // while it's dragged, the keys are the drag's (dnd-kit's, on the document; the board's own
        // commands step aside meanwhile): the arrows don't scroll the column
        if (isDragging) event.preventDefault();
        onKeyDown?.(event);
      }}
    />
  );
});

/** The card under the pointer while one is dragged. */
export function DragPreview({ task, showProject }: { task: TaskListItem; showProject: boolean }) {
  return <BoardCard task={task} showProject={showProject} className={styles.preview} />;
}

// a column's cards' scroller (BoardColumn marks it), and the padding the cards have inside it
// (`.cards` in BoardColumn's styles)
const CARDS = '[data-board-cards]';
const CARDS_PADDING = 3;

// ← and → move a dragged card to the next column, its preview onto the slot that opens at the top
// of that column's cards, where it will land; back in its own column it returns to its place.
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
  const top = cards ? cards.getBoundingClientRect().top + CARDS_PADDING : rect.top;
  return { x: rect.left, y: top };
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
 * Each column's cards with a status change shown at once: a card whose task has moved to another
 * shown column (an optimistic drop, before the columns refetch) is drawn at the top of that column
 * instead, unless that column has it already. A failed write puts its status back, and the card
 * with it.
 */
export function placeCards<C extends { status: TaskStatus; tasks: TaskListItem[] }>(
  columns: C[],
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
  return columns.map((column) => ({
    ...column,
    tasks: [
      ...(moved.get(column.status) ?? []),
      ...column.tasks.filter((task) => task.status === column.status || !shown.has(task.status)),
    ],
  }));
}
