import { type ComponentPropsWithoutRef, type ReactNode } from 'react';
import type { PickableStatus } from '../../entities/StatusMenu';
import type { SettablePriority } from '@common/types';
import type { OpenableEntity } from '../../entities/EntityPill';
import { type TaskRowData, type TaskRowProps } from '../TaskRow';

/** One group of a grouped list: its heading, then its rows (none while `collapsed`). */
export interface TaskListGroup {
  /** identifies the group (its status, project id, date bucket) */
  id: string;
  /** the heading row: a `GroupHeading` */
  heading: ReactNode;
  tasks: TaskRowData[];
  /** leaves the group's rows out of the list; the heading stays */
  collapsed?: boolean;
  /** a row after the group's tasks while it has more to load: "Show more" */
  footer?: ReactNode;
}

/** A flat list: core's tasks as they are (`TaskListItem`s). */
export interface FlatTaskListProps {
  tasks: TaskRowData[];
  groups?: never;
}

/**
 * A grouped list: each group's heading, then its rows, in one virtualized list whose current
 * heading sticks to the top.
 */
export interface GroupedTaskListProps {
  groups: TaskListGroup[];
  tasks?: never;
}

/** What a flat and a grouped list both take. */
export interface TaskListBaseProps extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'children' | 'onSelect'
> {
  /**
   * how many rows the list has in all, loaded or not (`aria-rowcount`), when a count says so;
   * the loaded rows by default
   */
  rowCount?: number;
  /** called when the last rendered row comes within `endReachedThreshold` rows of the end */
  onEndReached?: () => void;
  /** default 20 */
  endReachedThreshold?: number;
  /**
   * space after the last row, in pixels: a list that fills a page ends this far above the page's
   * foot once scrolled to the end, rather than flush with it. `SPACING['space-2']` (8px) by
   * default; 0 for a list drawn inside a page (a task's subtasks)
   */
  endSpace?: number;
  /** the selected rows' ids, when controlled */
  selected?: string[];
  /** the rows selected at first, when uncontrolled */
  defaultSelected?: string[];
  onSelectedChange?: (selected: string[]) => void;
  /** the focused row's id, when controlled; the first row by default */
  focusedId?: string;
  onFocusedIdChange?: (id: string) => void;
  /** static hover or focus states by task index, for pictures of the list */
  states?: Record<number, 'hover' | 'focus'>;
  /** the task index whose status menu is open at first (the list keeps which row's menu is open) */
  menuOpenAt?: number;
  /**
   * every row shows its checkbox, as while something is selected; for a grouped list, where a
   * selection in one group shows the checkboxes in all of them
   */
  selecting?: boolean;

  /**
   * Makes every rendered `TaskRow` compact
   */
  compact?: boolean;
  /**
   * draws the rows as a tree: each indented by its `depth` and joined to its parent by guide lines.
   * Give the rows in tree order with their depths, as core's `tasks.tree` does. Each group is its
   * own tree.
   */
  nested?: boolean;
  /**
   * whether a task's subtasks are drawn under it, or `undefined` for a row with none to show or
   * hide; with `onSubtasksShownChange`, that row's subtask count is the button that toggles them
   */
  subtasksShown?: (task: TaskRowData) => boolean | undefined;
  onSubtasksShownChange?: (task: TaskRowData, shown: boolean) => void;
  /**
   * shows each row's project pill (the default); `false` for a list of one project's tasks, or a
   * function saying which rows show theirs (a task's Subtasks: those not in their parent's)
   */
  showProject?: boolean | ((task: TaskRowData) => boolean);
  /** shows a subtask's parent pill (the default); `false` for a task's own Subtasks section */
  showParent?: boolean;
  /**
   * shows each row's linked event or note pill (the default); `false` in the sheet's Subtasks, or
   * a function saying which rows show theirs
   */
  showLink?: boolean | ((task: TaskRowData) => boolean);
  /** shows a synced task's key on each row (the default); `false` in a task sheet's Subtasks */
  showKey?: boolean;
  /** shows the SelectionBar while rows are selected; `false` leaves it to the page */
  selectionBar?: boolean;
  /** the bar sticks to the bottom of the scrolling list (default); `false` puts it under the rows */
  floatingBar?: boolean;
  /** the list's actions in the SelectionBar (`SelectionBarAction`s: Status, Priority, Due, Move) */
  selectionActions?: ReactNode;
  /** the "more" menu's items in the SelectionBar */
  selectionMenu?: ReactNode;
  onStatusChange?: (task: TaskRowData, status: PickableStatus) => void;
  /** sets a task's priority from its row's `PriorityMenu`; left out, rows draw the icon alone */
  onPriorityChange?: (task: TaskRowData, priority: SettablePriority) => void;
  /** the keys that open a row's status and priority menus ("S", "P"), for its glyphs' tooltips */
  menuKeys?: TaskRowProps['menuKeys'];
  /**
   * the items of a row's right-click menu (`ContextMenuItem`s), drawn only while it is open; each
   * row is its own trigger, so the space between and below them has none
   */
  rowMenu?: (task: TaskRowData) => ReactNode;
  /** opens a task: a click on its row, or Enter */
  onOpen?: (task: TaskRowData) => void;
  /** opens what a row's pill points at: its parent task, linked event or note, or project */
  onOpenEntity?: (entity: OpenableEntity) => void;
  /** sets a due date on a task without one (its row's "Set due date") */
  onDueDateChange?: (task: TaskRowData, date: Date) => void;
}

/** `tasks` for a flat list or `groups` for a grouped one: one of the two, never both. */
export type TaskListProps = TaskListBaseProps & (FlatTaskListProps | GroupedTaskListProps);

/**
 * What the list can do, for the app's keyboard commands (`ref`): the list binds no keys itself, so
 * a keymap (the default's ↑/↓, `X`, `S`; later Vim's `j`/`k`, `v`) drives it through these.
 */
export interface TaskListHandle {
  /** the focused row's task: the row with keyboard focus, or the one focus returns to */
  focusedItem(): TaskRowData | undefined;
  /** the selected tasks among the loaded rows, in list order */
  selectedItems(): TaskRowData[];
  /**
   * moves focus by `by` rows (negative for up), stopping at the ends; scrolls the row into view.
   * From no row (none focused yet, or the one that was has left the list), down lands on the first
   * row and up on the last
   */
  moveFocus(by: number): void;
  /** focuses the first or last loaded row */
  focusFirst(): void;
  focusLast(): void;
  /**
   * moves focus by `by` rows, as `moveFocus` does, taking the selection with it: it grows onto
   * unselected rows and shrinks back over selected ones (Shift+↓ and Shift+↑)
   */
  extendSelection(by: number): void;
  /** selects every loaded row */
  selectAll(): void;
  /** toggles the focused row's selection */
  toggleSelected(): void;
  /** selects nothing */
  clearSelection(): void;
  /** opens the focused row's status menu; a synced task's status has none */
  openStatusMenu(): void;
  /** opens the focused row's priority menu; a synced task's priority has none */
  openPriorityMenu(): void;
}
