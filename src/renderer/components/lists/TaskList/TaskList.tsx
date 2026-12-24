import {
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type ReactNode,
} from 'react';
import { defaultRangeExtractor, type Range } from '@tanstack/react-virtual';
import { cn } from '../../lib/cn';
import { drawnGroups, paddingBefore, useVirtualList } from '../../lib/virtual';
import { SIZE, SPACING } from '@renderer/styles/tokens';
import { SelectionBar } from '../SelectionBar';
import { rowWithFocus, useFocusFollowsRow, useRangeSelection } from '../../lib/selection';
import { ScrollArea } from '../../ui/ScrollArea';
import type { PickableStatus } from '../../entities/StatusMenu';
import type { SettablePriority } from '@common/types';
import type { OpenableEntity } from '../../entities/EntityPill';
import { isSynced } from '../../types';
import { TaskRow, treeOf, type TaskRowData, type TaskRowProps, type TaskRowTree } from '../TaskRow';
import { ItemContextMenu } from '../../ui/ContextMenu';
import styles from './TaskList.module.css';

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

// One row of the flat list, with an `id` unique in the list: a task's own id, or its group's id
// for a heading (`group:…`) and a footer (`footer:…`)
type Entry =
  | { kind: 'task'; id: string; task: TaskRowData; taskIndex: number; tree?: TaskRowTree }
  | { kind: 'heading'; id: string; group: TaskListGroup; first: boolean }
  | { kind: 'footer'; id: string; group: TaskListGroup };

const idOf = (task: TaskRowData) => task.id as string;

// the flat list: each group's heading, its rows unless collapsed, and its footer
function entriesOf(
  tasks: TaskRowData[] | undefined,
  groups: TaskListGroup[] | undefined,
  nested: boolean,
): Entry[] {
  let taskIndex = 0;
  const rows = (list: TaskRowData[]): Entry[] => {
    const trees = nested ? treeOf(list) : undefined;
    return list.map((task, i) => ({
      kind: 'task',
      id: idOf(task),
      task,
      taskIndex: taskIndex++,
      tree: trees?.[i],
    }));
  };
  if (!groups) return rows(tasks ?? []);
  return groups.flatMap((group, i) => [
    { kind: 'heading', id: `group:${group.id}`, group, first: i === 0 } as Entry,
    ...(group.collapsed ? [] : rows(group.tasks)),
    ...(group.footer != null && !group.collapsed
      ? [{ kind: 'footer', id: `footer:${group.id}`, group } as Entry]
      : []),
  ]);
}

/**
 * A virtualized list of `TaskRow`s that handles selection. It is its own scroller: it fills the
 * height its container gives it (`flex: 1` in a column, or a set height) and scrolls its rows
 * there, under the page's header, drawing only the rows in view (and about ten either side). With
 * no height to fill it grows to its rows and draws them all, which suits a short list. Rows
 * selected next to each other join into one block, every row shows its checkbox while anything is
 * selected, and the `SelectionBar` floats over the bottom of the list. Focus and selection are kept as task ids, so they survive a row scrolling out of view.
 * It binds no keys: the app's keymap moves focus, selects and opens the status menu through its
 * `ref` (`TaskListHandle`), so the list is one tab stop and a row scrolled away is brought into
 * view before it takes focus. With `groups`, headings and rows share the one list and the current
 * group's heading sticks to the top.
 */
export const TaskList = forwardRef<TaskListHandle, TaskListProps>(function TaskList(
  {
    tasks,
    groups,
    rowCount,
    onEndReached,
    endReachedThreshold,
    endSpace = SPACING['space-2'],
    selected: selectedProp,
    defaultSelected = [],
    onSelectedChange,
    focusedId: focusedIdProp,
    onFocusedIdChange,
    states,
    menuOpenAt,
    selecting,
    nested = false,
    subtasksShown,
    onSubtasksShownChange,
    showProject,
    showParent,
    showLink,
    showKey,
    selectionBar = true,
    floatingBar = true,
    compact = false,
    selectionActions,
    selectionMenu,
    onStatusChange,
    onPriorityChange,
    menuKeys,
    rowMenu,
    onOpen,
    onOpenEntity,
    onDueDateChange,
    className,
    style,
    onFocus,
    onBlur,
    ...props
  },
  ref,
) {
  const entries = useMemo(() => entriesOf(tasks, groups, nested), [tasks, groups, nested]);
  const taskEntries = useMemo(
    () => entries.flatMap((entry, i) => (entry.kind === 'task' ? [i] : [])),
    [entries],
  );
  const headingIndexes = useMemo(
    () => entries.flatMap((entry, i) => (entry.kind === 'heading' ? [i] : [])),
    [entries],
  );

  const [selectedState, setSelectedState] = useState<string[]>(defaultSelected);
  const selected = new Set(selectedProp ?? selectedState);
  const [focusedState, setFocusedState] = useState<string | undefined>(undefined);
  const firstId = taskEntries.length
    ? idOf((entries[taskEntries[0]] as Extract<Entry, { kind: 'task' }>).task)
    : undefined;
  const indexOfId = useCallback(
    (id: string | undefined) => (id == null ? -1 : entries.findIndex((e) => e.id === id)),
    [entries],
  );
  const wanted = focusedIdProp ?? focusedState;
  // the row focus was put on, while it is listed; with none, focus returns to the first row
  const chosenId = indexOfId(wanted) >= 0 ? wanted : undefined;
  const focusedId = chosenId ?? firstId;

  const listRef = useRef<HTMLDivElement>(null);
  // the row whose status menu is open, by task id
  const [menuOpenId, setMenuOpenId] = useState<string | null>(() => {
    if (menuOpenAt == null) return null;
    const entry = entries[taskEntries[menuOpenAt]];
    return entry?.kind === 'task' ? entry.id : null;
  });

  // the row whose priority menu is open (the P key), by task id
  const [priorityMenuOpenId, setPriorityMenuOpenId] = useState<string | null>(null);

  // Every heading sticks to the top while its group is there, and leaves with it as the next one
  // arrives. The heading of the group at the top of the view stays drawn, ahead of the drawn rows,
  // so it stays stuck even once its own place has scrolled far above them.
  const headingAt = useCallback(
    (start: number) => {
      let active = -1;
      for (const index of headingIndexes) if (index <= start) active = index;
      return active;
    },
    [headingIndexes],
  );
  const rangeExtractor = useCallback(
    (range: Range) => {
      const active = headingAt(range.startIndex);
      const indexes = defaultRangeExtractor(range);
      return active >= 0 && !indexes.includes(active) ? [active, ...indexes] : indexes;
    },
    [headingAt],
  );

  const virtualizer = useVirtualList({
    scrollerRef: listRef,
    count: entries.length,
    // A row is row-height; a heading is group-height and the space-0-5 under it, with the
    // group-gap above all but the first. Each is measured as it draws all the same, so a heading
    // that holds more (an event row under it) is placed right once drawn.
    estimateSize: (index) => {
      const entry = entries[index];
      if (entry.kind !== 'heading') return SIZE['row-height'];
      const heading = SIZE['group-height'] + SPACING['space-0-5'];
      return entry.first ? heading : heading + SIZE['group-gap'];
    },
    getItemKey: (index) => entries[index].id,
    rangeExtractor: groups ? rangeExtractor : undefined,
    // the stuck heading covers the list's top (its group-gap scrolls away above it), so a row
    // focused with ↑ is brought in below the heading, not under it
    scrollPaddingStart: groups ? SIZE['group-height'] + SPACING['space-0-5'] : 0,
    onEndReached,
    endReachedThreshold,
    paddingEnd: endSpace,
  });

  // The task rows drawn right now, by task id: each row adds itself when it mounts and removes
  // itself when it scrolls out and unmounts, so this holds about the 30 rows in view, never the
  // whole list. Focus uses it to reach a row; a row asked to take focus before it is drawn (after
  // scrollToIndex brings it into range) waits in pendingFocus.
  const rows = useRef(new Map<string, HTMLDivElement>());
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingFocus.current;
    const row = id ? rows.current.get(id) : undefined;
    if (row) {
      pendingFocus.current = null;
      row.focus({ preventScroll: true });
    }
  });

  function setFocused(id: string) {
    setFocusedState(id);
    onFocusedIdChange?.(id);
  }

  function focusTask(id: string) {
    setFocused(id);
    const index = indexOfId(id);
    const row = rows.current.get(id);
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' });
    if (row) row.focus({ preventScroll: true });
    else pendingFocus.current = id;
  }

  function setSelected(next: Set<string>) {
    const list = [...next];
    setSelectedState(list);
    onSelectedChange?.(list);
  }

  // the task rows' ids in order, for selecting ranges (a Shift-click, Shift+↓)
  const taskIds = taskEntries.map((index) => entries[index].id);
  const range = useRangeSelection([taskIds], selected, setSelected);

  const taskAt = (index: number) => {
    const entry = entries[index];
    return entry?.kind === 'task' ? entry.task : undefined;
  };

  // the row with focus now, read from the DOM, as a key can come before its focus has rendered;
  // else the row chosen before
  const currentId = () => rowWithFocus(rows.current) ?? chosenId;

  useImperativeHandle(ref, () => {
    const current = () => currentId() ?? focusedId;
    const chosenPosition = () => taskEntries.indexOf(indexOfId(currentId()));
    const clampPosition = (position: number) =>
      Math.max(0, Math.min(taskEntries.length - 1, position));
    // the position `by` rows from the focused row; from no row, down is the first and up the last
    const targetOf = (by: number) => {
      const from = chosenPosition();
      return from >= 0 ? from + by : by < 0 ? taskEntries.length - 1 : 0;
    };
    const focusAt = (position: number) => {
      if (taskEntries.length === 0) return;
      focusTask(entries[taskEntries[clampPosition(position)]].id);
    };
    return {
      focusedItem: () => {
        const id = current();
        return id ? taskAt(indexOfId(id)) : undefined;
      },
      selectedItems: () =>
        taskEntries.flatMap((index) => {
          const task = taskAt(index);
          return task && selected.has(idOf(task)) ? [task] : [];
        }),
      // from no row, down lands on the first and up on the last
      moveFocus: (by) => {
        range.reset();
        focusAt(targetOf(by));
      },
      focusFirst: () => {
        range.reset();
        focusAt(0);
      },
      focusLast: () => {
        range.reset();
        focusAt(taskEntries.length - 1);
      },
      extendSelection: (by) => {
        if (taskEntries.length === 0) return;
        const from = currentId();
        const to = entries[taskEntries[clampPosition(targetOf(by))]].id;
        focusTask(to);
        range.extend(from, to);
      },
      selectAll: () => setSelected(new Set(taskIds)),
      toggleSelected: () => {
        const id = current();
        if (id) range.toggle(id);
      },
      clearSelection: () => {
        range.reset();
        setSelected(new Set());
      },
      openStatusMenu: () => {
        const id = current();
        const task = id ? taskAt(indexOfId(id)) : undefined;
        if (id && task && !isSynced(task)) setMenuOpenId(id);
      },
      openPriorityMenu: () => {
        const id = current();
        const task = id ? taskAt(indexOfId(id)) : undefined;
        if (id && task && !isSynced(task)) setPriorityMenuOpenId(id);
      },
    };
  });

  // The row that has focus, and its place among the rows. When it leaves the list with focus
  // still on it (trashed, moved out by a filter), focus goes on to the row now in its place,
  // rather than to the window's body, where the list's keys and a screen reader lose it.
  const withFocus = useRef<{ id: string; position: number } | null>(null);
  useLayoutEffect(() => {
    const last = withFocus.current;
    if (!last) return;
    const position = taskEntries.indexOf(indexOfId(last.id));
    if (position >= 0) {
      last.position = position;
      return;
    }
    const active = document.activeElement;
    if (active && active !== document.body) return;
    withFocus.current = null;
    if (taskEntries.length === 0) return;
    focusTask(entries[taskEntries[Math.min(last.position, taskEntries.length - 1)]].id);
  });

  // a row that changes group is drawn anew in its new group's box: focus goes with it
  const rowTookFocus = useFocusFollowsRow(rows);

  // tabbing into the list while its focused row is scrolled away brings that row back
  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    onFocus?.(event);
    rowTookFocus(event.target);
    // not after a click on the list's own ground (a group's heading, the gap under the rows),
    // which focuses the viewport too (ScrollArea marks it): that would scroll back to the row
    const tabbedInto =
      event.target === event.currentTarget && event.currentTarget.dataset.pointerFocus == null;
    if (tabbedInto && focusedId) focusTask(focusedId);
    const id = rowWithFocus(rows.current, event.target);
    withFocus.current = id ? { id, position: taskEntries.indexOf(indexOfId(id)) } : null;
  }

  // Focus leaving for somewhere else forgets the row. Leaving for nowhere is a click on nothing,
  // unless the row has gone from the page: then it was removed with focus on it
  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    onBlur?.(event);
    const left = event.target;
    if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
    if (event.relatedTarget) withFocus.current = null;
    else {
      setTimeout(() => {
        if (left.isConnected) withFocus.current = null;
      });
    }
  }

  const isSelectedAt = (index: number) => {
    const entry = entries[index];
    return entry?.kind === 'task' && selected.has(idOf(entry.task));
  };
  const count = entries.filter((e) => e.kind === 'task' && selected.has(idOf(e.task))).length;
  const isHeadingAt = (index: number) => entries[index]?.kind === 'heading';
  const items = virtualizer.getVirtualItems();
  const focusedDrawn = items.some((item) => entries[item.index]?.id === focusedId);

  return (
    // the list scrolls in a ScrollArea, whose scrollbar is drawn over its edge and takes no width
    <ScrollArea
      className={cn(styles.list, className)}
      style={style}
      viewportRef={listRef}
      contentClassName={styles.viewport}
      viewportProps={{
        role: 'grid',
        'aria-multiselectable': true,
        'aria-rowcount': rowCount ?? entries.length,
        // one tab stop: the focused row, or the list while that row is scrolled away
        tabIndex: focusedDrawn || !focusedId ? -1 : 0,
        onFocus: handleFocus,
        onBlur: handleBlur,
        ...props,
      }}
    >
      {/*
       * The whole list's height, so the scrollbar is the whole list's; the drawn rows flow inside
       * it, in index order, after the space above them (paddingBefore).
       */}
      <div
        className={styles.rows}
        style={{ height: virtualizer.getTotalSize(), paddingTop: paddingBefore(items) }}
      >
        {drawnGroups(items, isHeadingAt).map((group) => {
          const drawn = group.map((item) => {
            const entry = entries[item.index];
            if (!entry) return null;
            const rowIndex = item.index + 1;
            if (entry.kind !== 'task') {
              return (
                <div
                  key={item.key}
                  ref={virtualizer.measureElement}
                  data-index={item.index}
                  role="row"
                  aria-rowindex={rowIndex}
                  data-gap={entry.kind === 'heading' && !entry.first ? '' : undefined}
                  className={entry.kind === 'heading' ? styles.heading : styles.footer}
                >
                  <div role="gridcell">
                    {entry.kind === 'heading' ? entry.group.heading : entry.group.footer}
                  </div>
                </div>
              );
            }
            const { task, taskIndex, tree } = entry;
            const id = idOf(task);
            const on = isSelectedAt(item.index);
            return (
              <ItemContextMenu
                key={item.key}
                menu={rowMenu?.(task)}
                render={
                  <TaskRow
                    ref={(el) => {
                      virtualizer.measureElement(el);
                      if (el) rows.current.set(id, el);
                      else rows.current.delete(id);
                    }}
                    data-index={item.index}
                    data-task-id={id}
                    aria-rowindex={rowIndex}
                    compact={compact}
                    task={task}
                    tabIndex={id === focusedId ? 0 : -1}
                    onFocus={() => {
                      if (id !== chosenId) setFocused(id);
                    }}
                    selected={on}
                    selecting={selecting ?? count > 0}
                    joinPrev={on && isSelectedAt(item.index - 1)}
                    joinNext={on && isSelectedAt(item.index + 1)}
                    state={states?.[taskIndex]}
                    menuOpen={menuOpenId === id}
                    onMenuOpenChange={(open) => setMenuOpenId(open ? id : null)}
                    priorityMenuOpen={priorityMenuOpenId === id}
                    onPriorityMenuOpenChange={(open) => setPriorityMenuOpenId(open ? id : null)}
                    tree={tree}
                    subtasksShown={subtasksShown?.(task)}
                    onSubtasksShownChange={
                      onSubtasksShownChange && ((shown) => onSubtasksShownChange(task, shown))
                    }
                    showProject={
                      typeof showProject === 'function' ? showProject(task) : showProject
                    }
                    showParent={showParent}
                    showLink={typeof showLink === 'function' ? showLink(task) : showLink}
                    showKey={showKey}
                    onSelect={(shift) => range.toggle(id, shift)}
                    onStatusChange={onStatusChange && ((status) => onStatusChange(task, status))}
                    menuKeys={menuKeys}
                    onPriorityChange={
                      onPriorityChange && ((priority) => onPriorityChange(task, priority))
                    }
                    onOpen={onOpen && (() => onOpen(task))}
                    onOpenEntity={onOpenEntity}
                    onDueDateChange={onDueDateChange && ((date) => onDueDateChange(task, date))}
                  />
                }
              />
            );
          });
          // a group's heading and rows share a box, which the heading sticks within
          return isHeadingAt(group[0].index) ? (
            <div key={group[0].key} role="rowgroup">
              {drawn}
            </div>
          ) : (
            <Fragment key={group[0].key}>{drawn}</Fragment>
          );
        })}
      </div>
      {selectionBar && (
        <SelectionBar
          open={count > 0}
          count={count}
          floating={floatingBar}
          className={styles.bar}
          actions={selectionActions}
          more={selectionMenu}
          onClear={() => {
            setSelected(new Set());
            // the bar is going: focus back to the list's row
            if (focusedId) focusTask(focusedId);
          }}
        />
      )}
    </ScrollArea>
  );
});
