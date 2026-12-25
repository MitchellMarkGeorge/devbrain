import {
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type ForwardedRef,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { defaultRangeExtractor, type Range } from '@tanstack/react-virtual';
import type { ProjectListItem } from '@common/types';
import { cn } from '../../lib/cn';
import { drawnGroups, paddingBefore, useVirtualList } from '../../lib/virtual';
import { SIZE, SPACING } from '@renderer/styles/tokens';
import { rowWithFocus, useFocusFollowsRow, useRangeSelection } from '../../lib/selection';
import { ScrollArea } from '../../ui/ScrollArea';
import { ProjectRow, type ProjectRowData } from '../ProjectRow';
import { ItemContextMenu } from '../../ui/ContextMenu';
import styles from './ProjectList.module.css';

/**
 * A row of the list: core's `ProjectListItem` as it is, or the fields a `ProjectRow` reads, its id
 * and its stats (the progress bar).
 */
export type ProjectListRow = ProjectRowData &
  Pick<ProjectListItem, 'id'> & {
    stats?: ProjectListItem['stats'];
  };

/** One group of a grouped list: its heading, then its rows. */
export interface ProjectListGroup<Project extends ProjectListRow = ProjectListRow> {
  /** identifies the group (its status) */
  id: string;
  /** the heading row: a `GroupHeading` */
  heading: ReactNode;
  projects: Project[];
  /** a row after the group's projects while it has more to load: "Show more", or a skeleton */
  footer?: ReactNode;
}

export interface ProjectListProps<Project extends ProjectListRow = ProjectListRow> extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'children'
> {
  /** the rows of a flat list; with `groups`, leave it out */
  projects?: Project[];
  /**
   * the groups of a grouped list (the All view, by status): each heading, then its rows, in the one
   * virtualized list, the current group's heading stuck to its top
   */
  groups?: ProjectListGroup<Project>[];
  /** leaves each row's status pill out: a list grouped by status, whose headings name it */
  showStatus?: boolean;
  /** how many projects there are in all, loaded or not (`aria-rowcount`); the loaded ones by default */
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
  /**
   * the items of a row's right-click menu (`ContextMenuItem`s), drawn only while it is open; each
   * row is its own trigger, so the space between and below them has none
   */
  rowMenu?: (project: Project) => ReactNode;
  /** opens a project: a click on its row, or Enter */
  onOpen?: (project: Project) => void;
  /** the selected rows' ids, when controlled */
  selected?: string[];
  /** the rows selected at first, when uncontrolled */
  defaultSelected?: string[];
  onSelectedChange?: (selected: string[]) => void;
  /** the focused row's id, when controlled; the first row by default */
  focusedId?: string;
  onFocusedIdChange?: (id: string) => void;
}

/**
 * What the list can do, for the app's keyboard commands (`ref`): it binds no keys itself beyond a
 * row's Enter and X, so a keymap moves focus and selects through these.
 */
export interface ProjectListHandle<Project extends ProjectListRow = ProjectListRow> {
  focusedItem(): Project | undefined;
  selectedItems(): Project[];
  moveFocus(by: number): void;
  focusFirst(): void;
  focusLast(): void;
  /** moves focus by `by` rows, growing or shrinking the selection with it (Shift+↓ and Shift+↑) */
  extendSelection(by: number): void;
  /** selects every loaded row */
  selectAll(): void;
  toggleSelected(): void;
  clearSelection(): void;
}

// One entry of the list: a project's row, or a group's heading or footer, each with an `id` unique
// in the list (a project's own id; `group:…` and `footer:…` for a group's)
type Entry<Project> =
  | { kind: 'project'; id: string; project: Project }
  | { kind: 'heading'; id: string; node: ReactNode; first: boolean }
  | { kind: 'footer'; id: string; node: ReactNode };

function entriesOf<Project extends ProjectListRow>(
  projects: Project[] | undefined,
  groups: ProjectListGroup<Project>[] | undefined,
): Entry<Project>[] {
  const rows = (list: Project[]): Entry<Project>[] =>
    list.map((project) => ({ kind: 'project', id: project.id as string, project }));
  if (!groups) return rows(projects ?? []);
  return groups.flatMap((group, i): Entry<Project>[] => [
    { kind: 'heading', id: `group:${group.id}`, node: group.heading, first: i === 0 },
    ...rows(group.projects),
    ...(group.footer != null
      ? [{ kind: 'footer' as const, id: `footer:${group.id}`, node: group.footer }]
      : []),
  ]);
}

/**
 * A virtualized list of `ProjectRow`s: the Projects page's list view over every project in a
 * workspace, as `NoteList` is the Notes page's. It is its own scroller, filling the height its
 * container gives it, and draws only the rows in view (and about ten either side); rows are
 * `row-height`. With `groups` (the All view, by status), each group's `GroupHeading` comes before
 * its rows in the one list and sticks to the top as `TaskList`'s do. Rows select as `TaskList`'s do: a checkbox on hover and focus, on every row while
 * anything is selected, and selected rows next to each other join into one block. The page draws
 * the `SelectionBar`. Focus and selection are kept as project ids, so they survive a row scrolling
 * out of view, and the list is one tab stop. Each row carries `data-project-id`, and is the
 * trigger of its own right-click menu (`rowMenu`).
 */
function ProjectListInner<Project extends ProjectListRow>(
  {
    projects: flatProjects,
    groups,
    showStatus,
    rowCount,
    onEndReached,
    endReachedThreshold,
    endSpace = SPACING['space-2'],
    rowMenu,
    onOpen,
    focusedId: focusedIdProp,
    onFocusedIdChange,
    selected: selectedProp,
    defaultSelected = [],
    onSelectedChange,
    className,
    style,
    onFocus,
    ...props
  }: ProjectListProps<Project>,
  ref: ForwardedRef<ProjectListHandle<Project>>,
) {
  const listRef = useRef<HTMLDivElement>(null);
  const entries = useMemo(() => entriesOf(flatProjects, groups), [flatProjects, groups]);
  // the projects in list order, every group's
  const projects = useMemo(
    () => entries.flatMap((entry) => (entry.kind === 'project' ? [entry.project] : [])),
    [entries],
  );
  const headingIndexes = useMemo(
    () => entries.flatMap((entry, i) => (entry.kind === 'heading' ? [i] : [])),
    [entries],
  );
  const [focusedState, setFocusedState] = useState<string | undefined>(undefined);
  const [selectedState, setSelectedState] = useState<string[]>(defaultSelected);
  const selected = new Set(selectedProp ?? selectedState);
  const setSelected = (next: Set<string>) => {
    const ids = [...next];
    setSelectedState(ids);
    onSelectedChange?.(ids);
  };
  // the rows' ids in order, for selecting ranges (a Shift-click, Shift+↓)
  const rowIds = projects.map((item) => item.id as string);
  const range = useRangeSelection([rowIds], selected, setSelected);
  const isSelectedAt = (index: number) => {
    const entry = entries[index];
    return entry?.kind === 'project' && selected.has(entry.id);
  };
  const count = projects.filter((project) => selected.has(project.id)).length;
  const indexOfId = useCallback(
    (id: string | undefined) =>
      id == null ? -1 : projects.findIndex((project) => project.id === id),
    [projects],
  );
  const entryIndexOfId = useCallback(
    (id: string) => entries.findIndex((entry) => entry.kind === 'project' && entry.id === id),
    [entries],
  );
  const wanted = focusedIdProp ?? focusedState;
  // the row focus was put on, while it is listed; with none, focus returns to the first row
  const chosenId = indexOfId(wanted) >= 0 ? wanted : undefined;
  const focusedId = chosenId ?? projects[0]?.id;

  // Every heading sticks to the top while its group is there, and leaves with it as the next one
  // arrives. The heading of the group at the top of the view stays drawn, ahead of the drawn rows,
  // so it stays stuck even once its own place has scrolled far above them.
  const rangeExtractor = useCallback(
    (range: Range) => {
      let active = -1;
      for (const index of headingIndexes) if (index <= range.startIndex) active = index;
      const indexes = defaultRangeExtractor(range);
      return active >= 0 && !indexes.includes(active) ? [active, ...indexes] : indexes;
    },
    [headingIndexes],
  );

  const virtualizer = useVirtualList({
    scrollerRef: listRef,
    count: entries.length,
    // a row is row-height; a heading is group-height and the space-0-5 under it, with the
    // group-gap above all but the first. Each is measured as it draws all the same
    estimateSize: (index) => {
      const entry = entries[index];
      if (entry.kind !== 'heading') return SIZE['row-height'];
      const heading = SIZE['group-height'] + SPACING['space-0-5'];
      return entry.first ? heading : heading + SIZE['group-gap'];
    },
    getItemKey: (index) => entries[index].id,
    rangeExtractor: groups ? rangeExtractor : undefined,
    // the stuck heading covers the list's top, so a row focused with ↑ is brought in below it
    scrollPaddingStart: groups ? SIZE['group-height'] + SPACING['space-0-5'] : 0,
    onEndReached,
    endReachedThreshold,
    paddingEnd: endSpace,
  });

  // the rows drawn right now, by project id; a row asked to take focus before it is drawn waits in
  // pendingFocus until scrollToIndex brings it in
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

  function focusProject(id: string) {
    setFocused(id);
    const index = entryIndexOfId(id);
    const row = rows.current.get(id);
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' });
    if (row) row.focus({ preventScroll: true });
    else pendingFocus.current = id;
  }

  // the row with focus now, read from the DOM, as a key can come before its focus has rendered;
  // else the row chosen before
  const currentId = () => rowWithFocus(rows.current) ?? chosenId;

  useImperativeHandle(ref, () => {
    const current = () => currentId() ?? focusedId;
    const clampIndex = (index: number) => Math.max(0, Math.min(projects.length - 1, index));
    // the index `by` rows from the focused row; from no row, down is the first and up the last
    const targetOf = (by: number) => {
      const from = indexOfId(currentId());
      return from >= 0 ? from + by : by < 0 ? projects.length - 1 : 0;
    };
    const focusAt = (index: number) => {
      if (projects.length === 0) return;
      focusProject(projects[clampIndex(index)].id);
    };
    return {
      focusedItem: () => projects[indexOfId(current())],
      selectedItems: () => projects.filter((project) => selected.has(project.id)),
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
        focusAt(projects.length - 1);
      },
      extendSelection: (by) => {
        if (projects.length === 0) return;
        const from = currentId();
        const to = projects[clampIndex(targetOf(by))].id;
        focusProject(to);
        range.extend(from, to);
      },
      selectAll: () => setSelected(new Set(rowIds)),
      toggleSelected: () => {
        const id = current();
        if (id) range.toggle(id);
      },
      clearSelection: () => {
        range.reset();
        setSelected(new Set());
      },
    };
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
    if (tabbedInto && focusedId) focusProject(focusedId);
  }

  const isHeadingAt = (index: number) => entries[index]?.kind === 'heading';
  const items = virtualizer.getVirtualItems();
  const focusedDrawn = items.some((item) => entries[item.index]?.id === focusedId);

  return (
    <ScrollArea
      className={cn(styles.list, className)}
      style={style}
      viewportRef={listRef}
      contentClassName={styles.viewport}
      viewportProps={{
        role: 'grid',
        'aria-multiselectable': true,
        'aria-rowcount': rowCount ?? entries.length,
        tabIndex: focusedDrawn || !focusedId ? -1 : 0,
        onFocus: handleFocus,
        ...props,
      }}
    >
      <div
        className={styles.rows}
        style={{ height: virtualizer.getTotalSize(), paddingTop: paddingBefore(items) }}
      >
        {drawnGroups(items, isHeadingAt).map((group) => {
          const drawn = group.map((item) => {
            const entry = entries[item.index];
            if (!entry) return null;
            if (entry.kind !== 'project') {
              return (
                <div
                  key={item.key}
                  ref={virtualizer.measureElement}
                  data-index={item.index}
                  role="row"
                  aria-rowindex={item.index + 1}
                  data-gap={entry.kind === 'heading' && !entry.first ? '' : undefined}
                  className={entry.kind === 'heading' ? styles.heading : styles.footer}
                >
                  <div role="gridcell">{entry.node}</div>
                </div>
              );
            }
            const { project, id } = entry;
            const on = isSelectedAt(item.index);
            return (
              <ItemContextMenu
                key={item.key}
                menu={rowMenu?.(project)}
                render={
                  <ProjectRow
                    ref={(el) => {
                      virtualizer.measureElement(el);
                      if (el) rows.current.set(id, el);
                      else rows.current.delete(id);
                    }}
                    data-index={item.index}
                    data-project-id={id}
                    aria-rowindex={item.index + 1}
                    project={project}
                    stats={project.stats}
                    showStatus={showStatus}
                    tabIndex={id === focusedId ? 0 : -1}
                    onFocus={() => {
                      if (id !== chosenId) setFocused(id);
                    }}
                    selected={on}
                    selecting={count > 0}
                    joinPrev={on && isSelectedAt(item.index - 1)}
                    joinNext={on && isSelectedAt(item.index + 1)}
                    onSelect={(shift) => range.toggle(id, shift)}
                    onOpen={onOpen && (() => onOpen(project))}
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
    </ScrollArea>
  );
}

export const ProjectList = forwardRef(ProjectListInner) as <
  Project extends ProjectListRow = ProjectListRow,
>(
  props: ProjectListProps<Project> & { ref?: Ref<ProjectListHandle<Project>> },
) => ReactElement;
