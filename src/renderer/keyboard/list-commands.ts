import type { RefObject } from 'react';
import type { TaskStatus } from '@common/types';
import type { Command, CommandContext, CommandResult } from './commands';
import { inArrowWidget } from './widgets';

/**
 * What a list component does for the keyboard (`TaskList`'s `TaskListHandle` is one): it binds no
 * keys itself, and these commands drive it.
 */
export interface ListKeyTarget<Item> {
  /** the row focus is on, or returns to on tabbing in */
  focusedItem(): Item | undefined;
  selectedItems(): Item[];
  /**
   * moves focus by `by` rows (negative for up), stopping at the ends. From no row (none focused
   * yet, or the one that was has gone), down lands on the first row and up on the last
   */
  moveFocus(by: number): void;
  focusFirst(): void;
  focusLast(): void;
  /**
   * moves focus by `by` rows as `moveFocus` does, taking the selection with it: it grows onto
   * unselected rows and shrinks back over selected ones (Shift+↓ and Shift+↑); a list that selects
   * has it
   */
  extendSelection?(by: number): void;
  /** selects every loaded row (⌘A); a list that selects has it */
  selectAll?(): void;
  toggleSelected(): void;
  clearSelection(): void;
  /** a list whose rows have a status menu (tasks) */
  openStatusMenu?(): void;
  /** a list whose rows have a priority menu (tasks) */
  openPriorityMenu?(): void;
}

/** A property the S, P, D and M keys pick a value of. */
export type ListPicker = 'status' | 'priority' | 'due' | 'project';

/**
 * What the page does with a list's rows. A row command acts on the selected rows, or on the
 * focused row when none is selected. An action left out registers no command, so its keys go
 * through and the shortcuts dialog leaves them out.
 */
export interface ListCommandActions<Item> {
  /** ↵: opens the focused row */
  open?: (item: Item) => void;
  /** `1`–`3` */
  setStatus?: (items: Item[], status: TaskStatus) => void;
  /** `f` */
  toggleFavorite?: (items: Item[]) => void;
  /** ⌘⌫: returns (or resolves to) the `Undoable` that restores them, for the undo stack */
  trash?: (items: Item[]) => CommandResult;
  /** → and ←: shows or hides the focused row's subtasks under it */
  setSubtasksShown?: (item: Item, shown: boolean) => void;
  /** whether a row has subtasks to show or hide; → and ← go through on one that hasn't */
  hasSubtasks?: (item: Item) => boolean;
  /**
   * `s` `p` `d` `m` with rows selected: opens the selection bar's picker for that property, the
   * one its button opens. With none, `s` and `p` open the focused row's own menu, and `d` and `m`
   * select the focused row first.
   */
  openPicker?: (picker: ListPicker) => void;
  /**
   * the properties the list's rows have a picker for, with `openPicker`: every one by default (a
   * task's); a project has a status and a due date, so its list registers only those keys
   */
  pickers?: readonly ListPicker[];
}

/**
 * The list keys' commands (`list.*`, `row.*`), in the `list` scope. Give them to the list's key
 * scope, which binds them to its element, so each list mounted runs its own:
 * `<KeyScope name="list" commands={useListCommands(ref, actions)}>`. `target` is the list's ref.
 *
 * In an ambient scope (`<KeyScope name="list" ambient>`) they also run while focus is in no key
 * scope (`ctx.ambient`): ↓ ↑ Home End (and Shift+↓ ↑, ⌘A) then move focus into the list (unless a widget that moves
 * focus with arrows has it: a menu, a toolbar), and the keys for the selected rows act on them, as
 * the selection shows. The keys that act on the focused row (↵, `x`, `s`, → ←, and those for the
 * selection when none is made) and Esc do nothing then: no row has focus, and Esc is for whatever
 * else is open.
 */
export function listCommands<Item>(
  target: RefObject<ListKeyTarget<Item> | null>,
  actions: ListCommandActions<Item>,
): Command[] {
  const list = () => target.current;
  const selection = () => list()?.selectedItems() ?? [];
  // the selected rows, or the focused one while focus is in the list
  const rows = (ctx: CommandContext): Item[] => {
    const selected = selection();
    if (selected.length > 0 || ctx.ambient) return selected;
    const focused = list()?.focusedItem();
    return focused ? [focused] : [];
  };
  // keys on the focused row: only while focus is in the list
  const inList = (ctx: CommandContext) => !ctx.ambient;
  // keys that move focus: from outside the list too, but not out of a widget that takes them
  const moves = (ctx: CommandContext) => !ctx.ambient || !inArrowWidget(document.activeElement);
  // keys on the selection, or on the focused row while focus is in the list
  const onRows = (ctx: CommandContext) => !ctx.ambient || selection().length > 0;
  const command = (
    id: string,
    title: string,
    run: Command['run'],
    enabled?: Command['enabled'],
  ): Command => ({ id, title, scope: 'list', run, enabled });
  const { open, setStatus, toggleFavorite, trash, setSubtasksShown, hasSubtasks, openPicker } =
    actions;
  const hasPicker = (kind: ListPicker) => !actions.pickers || actions.pickers.includes(kind);
  // a picker key: the bar's picker for the selection; with none, the focused row's own menu where
  // it has one (`rowMenu`, read when the key runs), or the focused row selected and the bar's picker
  const picker = (
    id: string,
    title: string,
    kind: ListPicker,
    rowMenu: () => (() => void) | undefined = () => undefined,
  ): Command =>
    command(
      id,
      title,
      () => {
        if (selection().length > 0 && openPicker) return openPicker(kind);
        const menu = rowMenu();
        if (menu) return menu();
        if (!openPicker || !list()?.focusedItem()) return;
        list()?.toggleSelected();
        openPicker(kind);
      },
      (ctx) => {
        if (selection().length > 0 && openPicker) return true;
        if (!inList(ctx)) return false;
        return rowMenu() !== undefined || (openPicker !== undefined && !!list()?.focusedItem());
      },
    );
  const commands: Command[] = [
    command('list.down', 'Next row', (_, { count = 1 }) => list()?.moveFocus(count), moves),
    command('list.up', 'Previous row', (_, { count = 1 }) => list()?.moveFocus(-count), moves),
    command('list.first', 'First row', () => list()?.focusFirst(), moves),
    command('list.last', 'Last row', () => list()?.focusLast(), moves),
    command(
      'list.extendDown',
      'Extend the selection down',
      (_, { count = 1 }) => list()?.extendSelection?.(count),
      (ctx) => moves(ctx) && list()?.extendSelection !== undefined,
    ),
    command(
      'list.extendUp',
      'Extend the selection up',
      (_, { count = 1 }) => list()?.extendSelection?.(-count),
      (ctx) => moves(ctx) && list()?.extendSelection !== undefined,
    ),
    command(
      'list.selectAll',
      'Select all',
      () => list()?.selectAll?.(),
      () => list()?.selectAll !== undefined,
    ),
    command('list.toggleSelect', 'Select', () => list()?.toggleSelected(), inList),
    command(
      'list.clearSelection',
      'Clear selection',
      () => list()?.clearSelection(),
      (ctx) => inList(ctx) && selection().length > 0,
    ),
  ];
  const statusMenu = () => list()?.openStatusMenu?.bind(list());
  const priorityMenu = () => list()?.openPriorityMenu?.bind(list());
  if (openPicker) {
    const pickers = [
      picker('row.openStatusMenu', 'Change status', 'status', statusMenu),
      picker('row.openPriorityMenu', 'Change priority', 'priority', priorityMenu),
      picker('row.openDueMenu', 'Change due date', 'due'),
      picker('row.openProjectMenu', 'Change project', 'project'),
    ];
    const kinds: ListPicker[] = ['status', 'priority', 'due', 'project'];
    commands.push(...pickers.filter((_, i) => hasPicker(kinds[i])));
  } else {
    commands.push(
      command(
        'row.openStatusMenu',
        'Change status',
        () => list()?.openStatusMenu?.(),
        (ctx) => inList(ctx) && list()?.openStatusMenu !== undefined,
      ),
    );
  }
  if (open) {
    commands.push(
      command(
        'row.open',
        'Open',
        () => {
          const focused = list()?.focusedItem();
          if (focused) open(focused);
        },
        // with no row to open, ↵ is for what has focus: a button beside the rows, in their scope
        (ctx) => inList(ctx) && list()?.focusedItem() !== undefined,
      ),
    );
  }
  if (setStatus) {
    commands.push(
      command(
        'row.setStatus',
        'Set status',
        (ctx, args) => {
          const items = rows(ctx);
          if (items.length > 0 && typeof args.status === 'number') {
            setStatus(items, args.status as TaskStatus);
          }
        },
        onRows,
      ),
    );
  }
  if (toggleFavorite) {
    commands.push(
      command(
        'row.favorite',
        'Favorite',
        (ctx) => {
          const items = rows(ctx);
          if (items.length > 0) toggleFavorite(items);
        },
        onRows,
      ),
    );
  }
  if (trash) {
    commands.push(
      command(
        'row.trash',
        'Move to trash',
        (ctx) => {
          const items = rows(ctx);
          return items.length > 0 ? trash(items) : undefined;
        },
        onRows,
      ),
    );
  }
  if (setSubtasksShown) {
    // the focused row, while focus is in the list and it has subtasks to show or hide
    const parent = (ctx: CommandContext) => {
      const focused = inList(ctx) ? list()?.focusedItem() : undefined;
      return focused !== undefined && (hasSubtasks?.(focused) ?? true) ? focused : undefined;
    };
    const subtasks = (id: string, title: string, shown: boolean) =>
      command(
        id,
        title,
        (ctx) => {
          const item = parent(ctx);
          if (item !== undefined) setSubtasksShown(item, shown);
        },
        (ctx) => parent(ctx) !== undefined,
      );
    commands.push(
      subtasks('row.expand', 'Show subtasks', true),
      subtasks('row.collapse', 'Hide subtasks', false),
    );
  }
  return commands;
}

/**
 * `listCommands(target, actions)`, for the list's key scope:
 * `<KeyScope name="list" commands={useListCommands(ref, actions)}>`. A hook, as it takes the list's
 * ref while rendering (and reads it only when a key runs).
 */
export function useListCommands<Item>(
  target: RefObject<ListKeyTarget<Item> | null>,
  actions: ListCommandActions<Item>,
): Command[] {
  return listCommands(target, actions);
}
