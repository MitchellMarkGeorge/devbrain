import type { RefObject } from 'react';
import type { TaskStatus } from '@common/types';
import type { Command, CommandContext, CommandResult } from './commands';
import type { ListPicker } from './list-commands';
import { inArrowWidget } from './widgets';

/**
 * What a board does for the keyboard (the tasks board is one): it binds no keys itself, and these
 * commands drive it.
 */
export interface BoardKeyTarget<Item> {
  /** the card that holds focus now; none while focus is elsewhere (a column's "+", outside) */
  focusedItem(): Item | undefined;
  /**
   * moves focus `columns` columns across (skipping empty ones, to the card at the same place, or
   * the last) or `cards` cards down its column (negative for left or up), stopping at the ends.
   * From no card (none focused yet, or the one that was has gone), it lands on the first card of
   * the first column, or the last card for up
   */
  move(columns: number, cards: number): void;
  /** focuses the first or last card of the focused card's column */
  focusFirst(): void;
  focusLast(): void;
  /** whether a card is picked up (dnd-kit's keyboard drag): the board's keys are the drag's then */
  dragging(): boolean;
  /** the selected cards; a board that selects has these three */
  selectedItems?(): Item[];
  /** toggles the focused card's selection */
  toggleSelected?(): void;
  clearSelection?(): void;
  /**
   * moves focus `by` cards down its column (negative for up), selecting the cards between the one
   * the extending began on and the one it lands on, as a list's Shift+↓ does
   */
  extendSelection?(by: number): void;
  /** selects every loaded card */
  selectAll?(): void;
}

/**
 * What the page does with a board's cards: each acts on the focused card. An action left out
 * registers no command.
 */
export interface BoardCommandActions<Item> {
  /** ↵ */
  open?: (item: Item) => void;
  /** `1`–`3`: the card moves to that status's column */
  setStatus?: (items: Item[], status: TaskStatus) => void;
  /** `f` */
  toggleFavorite?: (items: Item[]) => void;
  /** ⌘⌫: returns (or resolves to) the `Undoable` that restores it, for the undo stack */
  trash?: (items: Item[]) => CommandResult;
  /**
   * `s` `p` `d` `m`: opens the selection bar's picker for that property, as the list's do. With no
   * card selected, the focused card is selected first
   */
  openPicker?: (picker: ListPicker) => void;
}

/**
 * The board keys' commands (`board.*`, and the `row.*` the lists' rows use), in the `board` scope.
 * Give them to the board's key scope, which binds them to its element:
 * `<KeyScope name="board" ambient commands={useBoardCommands(ref, actions)}>`.
 *
 * ↓ ↑ move between a column's cards, → ← between columns, Home End to a column's ends. In an
 * ambient scope they also work while focus is in no key scope (`ctx.ambient`), moving focus onto
 * the board, unless a widget that moves focus with arrows has it, as do Shift+↓ ↑ (which select as
 * they move) and ⌘A. The keys on a card (↵, `1`–`3`, `f`, ⌘⌫) need focus on one.
 *
 * While a card is picked up, every one of them steps aside, so dnd-kit's keys (← → to another
 * column, Space or ↵ to drop, Esc) reach it.
 */
export function boardCommands<Item>(
  target: RefObject<BoardKeyTarget<Item> | null>,
  actions: BoardCommandActions<Item>,
): Command[] {
  const board = () => target.current;
  const free = () => board()?.dragging() !== true;
  // keys that move focus: from outside the board too, but not out of a widget that takes them
  const moves = (ctx: CommandContext) =>
    free() && (!ctx.ambient || !inArrowWidget(document.activeElement));
  // the focused card, while focus is on one and no card is picked up
  const card = (ctx: CommandContext) =>
    free() && !ctx.ambient ? board()?.focusedItem() : undefined;
  const onCard = (ctx: CommandContext) => card(ctx) !== undefined;
  const command = (
    id: string,
    title: string,
    run: Command['run'],
    enabled: Command['enabled'],
  ): Command => ({ id, title, scope: 'board', run, enabled });
  const step = (id: string, title: string, columns: number, cards: number) =>
    command(id, title, () => board()?.move(columns, cards), moves);
  const commands: Command[] = [
    step('board.down', 'Next card', 0, 1),
    step('board.up', 'Previous card', 0, -1),
    step('board.right', 'Next column', 1, 0),
    step('board.left', 'Previous column', -1, 0),
    command('board.first', 'First card', () => board()?.focusFirst(), moves),
    command('board.last', 'Last card', () => board()?.focusLast(), moves),
  ];
  const { open, setStatus, toggleFavorite, trash, openPicker } = actions;
  const selection = () => board()?.selectedItems?.() ?? [];
  commands.push(
    command(
      'board.toggleSelect',
      'Select',
      () => board()?.toggleSelected?.(),
      (ctx) => onCard(ctx) && board()?.toggleSelected !== undefined,
    ),
    command(
      'board.extendDown',
      'Extend the selection down',
      () => board()?.extendSelection?.(1),
      (ctx) => moves(ctx) && board()?.extendSelection !== undefined,
    ),
    command(
      'board.extendUp',
      'Extend the selection up',
      () => board()?.extendSelection?.(-1),
      (ctx) => moves(ctx) && board()?.extendSelection !== undefined,
    ),
    command(
      'board.selectAll',
      'Select all',
      () => board()?.selectAll?.(),
      () => free() && board()?.selectAll !== undefined,
    ),
    command(
      'board.clearSelection',
      'Clear selection',
      () => board()?.clearSelection?.(),
      (ctx) => free() && !ctx.ambient && selection().length > 0,
    ),
  );
  if (openPicker) {
    const picker = (id: string, title: string, kind: ListPicker) =>
      command(
        id,
        title,
        (ctx) => {
          if (selection().length === 0) {
            if (card(ctx) === undefined) return;
            board()?.toggleSelected?.();
          }
          openPicker(kind);
        },
        (ctx) => free() && (selection().length > 0 || onCard(ctx)),
      );
    commands.push(
      picker('row.openStatusMenu', 'Change status', 'status'),
      picker('row.openPriorityMenu', 'Change priority', 'priority'),
      picker('row.openDueMenu', 'Change due date', 'due'),
      picker('row.openProjectMenu', 'Move to project', 'project'),
    );
  }
  if (open) {
    commands.push(
      command(
        'row.open',
        'Open',
        (ctx) => {
          const item = card(ctx);
          if (item !== undefined) open(item);
        },
        onCard,
      ),
    );
  }
  if (setStatus) {
    commands.push(
      command(
        'row.setStatus',
        'Set status',
        (ctx, args) => {
          const item = card(ctx);
          if (item !== undefined && typeof args.status === 'number') {
            setStatus([item], args.status as TaskStatus);
          }
        },
        onCard,
      ),
    );
  }
  if (toggleFavorite) {
    commands.push(
      command(
        'row.favorite',
        'Favorite',
        (ctx) => {
          const item = card(ctx);
          if (item !== undefined) toggleFavorite([item]);
        },
        onCard,
      ),
    );
  }
  if (trash) {
    commands.push(
      command(
        'row.trash',
        'Move to trash',
        (ctx) => {
          const item = card(ctx);
          return item !== undefined ? trash([item]) : undefined;
        },
        onCard,
      ),
    );
  }
  return commands;
}

/**
 * `boardCommands(target, actions)`, for the board's key scope. A hook, as it takes the board's ref
 * while rendering (and reads it only when a key runs).
 */
export function useBoardCommands<Item>(
  target: RefObject<BoardKeyTarget<Item> | null>,
  actions: BoardCommandActions<Item>,
): Command[] {
  return boardCommands(target, actions);
}
