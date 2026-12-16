import {
  forwardRef,
  Fragment,
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
  type Ref,
  type RefCallback,
} from 'react';
import { Add, More, SortOrder } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { paddingBefore, useVirtualList } from '../../lib/virtual';
import { BoardCard, type BoardCardData, type BoardCardProps } from '../BoardCard';
import { IconButton } from '../../ui/IconButton';
import { Icon } from '../../ui/Icon';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/DropdownMenu';
import { StatusIcon } from '../../entities/StatusIcon';
import type { TaskStatus } from '@common/types';
import { TASK_STATUS_LABELS } from '../../types';
import { SIZE } from '@renderer/styles/tokens';
import { ScrollArea } from '../../ui/ScrollArea';
import styles from './BoardColumn.module.css';

export type BoardProps = ComponentPropsWithoutRef<'div'>;

/**
 * The board: its lanes side by side, 8px apart, each sharing the width between
 * `board-column-min-width` and `board-column-max-width` (a folded one is a 44px strip); a board
 * narrower than that scrolls sideways.
 */
export const Board = forwardRef<HTMLDivElement, BoardProps>(function Board(
  { className, ...props },
  ref,
) {
  return (
    <ScrollArea
      orientation="horizontal"
      className={styles.scroller}
      contentClassName={styles.viewport}
    >
      <div ref={ref} className={cn(styles.board, className)} {...props} />
    </ScrollArea>
  );
});

/** A task on the board: what a card draws, and the id it is kept by. */
export type BoardColumnTask = BoardCardData & { id: string };

/**
 * What a column does for the keyboard (its `handle`): it binds no keys itself, and the app's board
 * commands move focus through the columns with these.
 */
export interface BoardColumnHandle {
  /** how many cards are loaded */
  count(): number;
  /** the index of the card that holds focus now; -1 while focus is elsewhere */
  focusedIndex(): number;
  /** focuses the card at `index` (clamped to the loaded cards), scrolling it into view first */
  focusAt(index: number): void;
}

/** What the column gives a card: the `BoardCard`'s props, with the ref it measures the card by. */
export type BoardColumnCardProps = BoardCardProps & { ref: RefCallback<HTMLDivElement> };

export interface BoardColumnProps extends Omit<ComponentPropsWithoutRef<'section'>, 'children'> {
  /** the column's status: its icon, and its name unless `name` is given */
  status: TaskStatus;
  /** the heading; the status's name ("In progress") by default */
  name?: string;
  /** a count after the name: how many tasks the column holds */
  count?: number;
  /** end the column with the "+ Add task" row, and a "+" in its header; false for Completed */
  add?: boolean;
  /** the header's "+" and the "+ Add task" row */
  onAdd?: () => void;
  /** the header's "…" menu items (`DropdownMenuItem`s: fold the column, its sort); none: no "…" */
  menu?: ReactNode;
  /**
   * the column is folded to a 44px strip (its glyph, count and upright name), as Completed is by
   * default; with `onFoldedChange`, a click on the strip unfolds it
   */
  folded?: boolean;
  onFoldedChange?: (folded: boolean) => void;
  /** core's tasks for this status, as they are (`TaskListItem`s) */
  tasks: BoardColumnTask[];
  /** how many tasks the column has in all, loaded or not (each card's `aria-setsize`); the loaded ones by default */
  rowCount?: number;
  /** a click on a card (the board's ↵ opens one through its commands) */
  onOpen?: (task: BoardColumnTask) => void;
  /** sets a due date on a task without one (its card's "Set due date") */
  onDueDateChange?: (task: BoardColumnTask, date: Date) => void;
  /**
   * more props for a task's `BoardCard` (a static `state` for pictures, a drag handle's props);
   * the column's own (its ref, role and position) are added to them
   */
  cardProps?: (task: BoardColumnTask, index: number) => Omit<BoardCardProps, 'task'>;
  /**
   * draws a card from the props the column gives it (spread them, `ref` included, onto a
   * `BoardCard`): for a page that wraps each card in a hook of its own, such as dragging. A
   * `BoardCard` by default
   */
  renderCard?: (props: BoardColumnCardProps, task: BoardColumnTask) => ReactNode;
  /** called when the last drawn card comes within `endReachedThreshold` cards of the end */
  onEndReached?: () => void;
  /** default 20 */
  endReachedThreshold?: number;
  /** what the column does for the keyboard: move focus between its cards (`BoardColumnHandle`) */
  handle?: Ref<BoardColumnHandle>;
  /**
   * while a card from another column is dragged over this one: what decides where it will go
   * ("Moves to In progress, by due date"), as a chip at the top of the tinted lane. The column's
   * order is the page's sort, so the chip names it rather than suggesting a place among the cards
   */
  dropLabel?: ReactNode;
}

// a card's height before it is measured: the title, one line of pills and the meta line
const CARD_ESTIMATE = 96;
// the space between cards (board-card-gap): the virtualizer counts it into each card's offset, and
// the list draws it as its gap, since the cards flow rather than being placed at those offsets
const CARD_GAP = SIZE['board-card-gap'];

/**
 * A status column as a lane (a faint step off the panel, 12px corners): a 40px header (status
 * icon, name, count; "+" and "…" at its end), its cards 6px apart, and a "+ Add task" ghost row
 * closing it. The column fills the board's height and its cards scroll under the header, each
 * column on its own; they are virtualized, so only those in view (and about ten either side) are
 * drawn, each measured as it draws, since pills can wrap. It binds no keys: the board's commands
 * move focus between cards through its `handle`, which scrolls a card into view before focusing
 * it. While a card from another column is dragged over it, the lane takes the accent's tint and a
 * chip at its top says how the column is ordered (`dropLabel`). Folded (`folded`), it closes to a
 * 44px strip.
 */
export const BoardColumn = forwardRef<HTMLElement, BoardColumnProps>(function BoardColumn(
  {
    name: nameProp,
    status,
    count,
    add = true,
    onAdd,
    menu,
    folded = false,
    onFoldedChange,
    tasks,
    rowCount,
    onOpen,
    onDueDateChange,
    cardProps,
    renderCard = (card) => <BoardCard {...card} />,
    onEndReached,
    endReachedThreshold,
    handle,
    dropLabel,
    className,
    ...props
  },
  ref,
) {
  const name = nameProp ?? TASK_STATUS_LABELS[status];
  // the cards area scrolls under the column's header; the board does not scroll
  const scrollerRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualList({
    scrollerRef,
    count: tasks.length,
    estimateSize: () => CARD_ESTIMATE,
    gap: CARD_GAP,
    getItemKey: (index) => tasks[index].id,
    onEndReached,
    endReachedThreshold,
  });
  const items = virtualizer.getVirtualItems();

  // The cards drawn right now, by task id (each adds itself as it mounts and removes itself as it
  // scrolls out), for moving focus between them
  const drawn = useRef(new Map<string, HTMLElement>());
  const cardOf = (id: string) => drawn.current.get(id);
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingFocus.current;
    const card = id ? cardOf(id) : undefined;
    if (card) {
      pendingFocus.current = null;
      card.focus({ preventScroll: true });
    }
  });

  useImperativeHandle(handle, () => ({
    count: () => tasks.length,
    focusedIndex: () => {
      const card = document.activeElement?.closest<HTMLElement>('[data-task-id]');
      return card && cardOf(card.dataset.taskId ?? '') === card
        ? tasks.findIndex((task) => task.id === card.dataset.taskId)
        : -1;
    },
    focusAt: (index) => {
      if (tasks.length === 0) return;
      const to = Math.min(tasks.length - 1, Math.max(0, index));
      const id = tasks[to].id;
      virtualizer.scrollToIndex(to, { align: 'auto' });
      const card = cardOf(id);
      if (card) card.focus({ preventScroll: true });
      else pendingFocus.current = id;
    },
  }));

  const cards = (
    <>
      {dropLabel != null && (
        // the announcement says where the card went, so the chip is hidden from screen readers
        <span className={styles.dropChip} data-drop="" aria-hidden>
          <Icon icon={SortOrder} size={12} />
          {dropLabel}
        </span>
      )}
      {/* a ScrollArea: the scrollbar is drawn over the column's edge, taking no width */}
      <ScrollArea
        className={styles.cardsArea}
        viewportRef={scrollerRef}
        contentClassName={styles.cards}
        // the cards' scroller, for a page to find where they start (a card moved by keyboard is
        // drawn at their top)
        viewportProps={{ 'data-board-cards': '' } as object}
      >
        {tasks.length === 0 && <span className={styles.empty}>No tasks {name.toLowerCase()}.</span>}
        {/*
         * The whole column's height, so the scrollbar is the whole column's; the drawn cards flow
         * inside it, in order, after the space the cards above them would take (paddingBefore),
         * CARD_GAP apart. The column is a grid of one column, each card a row of it (selected or
         * not, as a list's rows are), measured as it draws, and counted for screen readers
         * ("row 212 of 340").
         */}
        <div
          role="grid"
          aria-label={name}
          aria-multiselectable
          aria-rowcount={rowCount ?? tasks.length}
          className={styles.list}
          style={{
            height: virtualizer.getTotalSize(),
            paddingTop: paddingBefore(items),
            gap: CARD_GAP,
          }}
        >
          {items.map((item) => {
            const task = tasks[item.index];
            if (!task) return null;
            const card: BoardColumnCardProps = {
              task,
              onClick: onOpen && (() => onOpen(task)),
              onDueDateChange: onDueDateChange && ((date) => onDueDateChange(task, date)),
              ...cardProps?.(task, item.index),
              ref: (el) => {
                virtualizer.measureElement(el);
                if (el) drawn.current.set(task.id, el);
                else drawn.current.delete(task.id);
              },
              ...({
                'data-index': item.index,
                'data-task-id': task.id,
                'aria-rowindex': item.index + 1,
              } as object),
            };
            return <Fragment key={item.key}>{renderCard(card, task)}</Fragment>;
          })}
        </div>
      </ScrollArea>
      {add && (
        <button type="button" className={styles.addRow} onClick={onAdd}>
          <Icon icon={Add} size={14} />
          Add task
        </button>
      )}
    </>
  );

  return (
    <section
      ref={ref}
      aria-label={folded ? `${name}, folded` : name}
      data-folded={folded ? '' : undefined}
      data-target={dropLabel != null ? '' : undefined}
      className={cn(styles.column, className)}
      {...props}
    >
      {folded ? (
        // the strip: its glyph, count and upright name; a click unfolds it
        <button
          type="button"
          className={styles.strip}
          // what it shows first, then what it does ("Completed, 12, unfold"), so a voice command
          // saying the shown words reaches it
          aria-label={count != null ? `${name}, ${count}, unfold` : `${name}, unfold`}
          aria-expanded={false}
          disabled={!onFoldedChange}
          onClick={() => onFoldedChange?.(false)}
        >
          <StatusIcon status={status} size={14} />
          {count != null && <span className={styles.count}>{count}</span>}
          <span className={styles.stripName}>{name}</span>
        </button>
      ) : (
        <div className={styles.header}>
          <StatusIcon status={status} size={14} />
          <span className={styles.name}>{name}</span>
          {count != null && <span className={styles.count}>{count}</span>}
          <span className={styles.spacer} />
          {add && (
            <IconButton
              size="sm"
              tone="muted"
              icon={Add}
              label={`Add task to ${name}`}
              onClick={onAdd}
            />
          )}
          {menu != null && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<IconButton size="sm" tone="muted" icon={More} label={`${name}: more`} />}
              />
              <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      {/* folded, the cards stay mounted (the lane's width closes over them) but unseen */}
      <div
        className={styles.body}
        aria-hidden={folded || undefined}
        // React 18 has no `inert` prop: set as an attribute, out of the tab order while folded
        {...(folded ? { inert: '' } : {})}
      >
        {cards}
      </div>
    </section>
  );
});
