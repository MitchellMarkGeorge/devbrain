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
  type FocusEvent,
} from 'react';
import { defaultRangeExtractor, type Range } from '@tanstack/react-virtual';
import { cn } from '../../lib/cn';
import { drawnGroups, paddingBefore, useVirtualList } from '../../lib/virtual';
import { SIZE, SPACING } from '@renderer/styles/tokens';
import { SelectionBar } from '../SelectionBar';
import { rowWithFocus, useFocusFollowsRow, useRangeSelection } from '../../lib/selection';
import { ScrollArea } from '../../ui/ScrollArea';
import { isSynced } from '../../types';
import { TaskRow } from '../TaskRow';
import { ItemContextMenu } from '../../ui/ContextMenu';
import styles from './TaskList.module.css';
import { TaskListHandle, TaskListProps } from './types';
import { Entry, entriesOf, idOf } from './entries';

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
    if (event.target === event.currentTarget && focusedId) focusTask(focusedId);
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
