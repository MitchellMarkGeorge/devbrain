import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type ForwardedRef,
  type ReactElement,
  type Ref,
} from 'react';
import type { ProjectListItem } from '@common/types';
import { cn } from '../../lib/cn';
import { paddingBefore, useVirtualList } from '../../lib/virtual';
import { SIZE } from '@renderer/styles/tokens';
import { rowWithFocus } from '../../lib/roving';
import { useRangeSelection } from '../../lib/selection';
import { ScrollArea } from '../../ui/ScrollArea';
import { ProjectRow, type ProjectRowData } from '../ProjectRow';
import styles from './ProjectList.module.css';

/**
 * A row of the list: core's `ProjectListItem` as it is, or the fields a `ProjectRow` reads, its id
 * and its stats (the progress bar).
 */
export type ProjectListRow = ProjectRowData &
  Pick<ProjectListItem, 'id'> & {
    stats?: ProjectListItem['stats'];
  };

export interface ProjectListProps<Project extends ProjectListRow = ProjectListRow> extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'children'
> {
  projects: Project[];
  /** how many projects there are in all, loaded or not (`aria-rowcount`); the loaded ones by default */
  rowCount?: number;
  /** called when the last rendered row comes within `endReachedThreshold` rows of the end */
  onEndReached?: () => void;
  /** default 20 */
  endReachedThreshold?: number;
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
  /** moves focus by `by` rows, selecting the rows from where the extending began (Shift+↓) */
  extendSelection(by: number): void;
  /** selects every loaded row */
  selectAll(): void;
  toggleSelected(): void;
  clearSelection(): void;
}

/**
 * A virtualized list of `ProjectRow`s: the Projects page's list view over every project in a
 * workspace, as `NoteList` is the Notes page's. It is its own scroller, filling the height its
 * container gives it, and draws only the rows in view (and about ten either side); rows are
 * `row-height`. Rows select as `TaskList`'s do: a checkbox on hover and focus, on every row while
 * anything is selected, and selected rows next to each other join into one block. The page draws
 * the `SelectionBar`. Focus and selection are kept as project ids, so they survive a row scrolling
 * out of view, and the list is one tab stop. Each row carries `data-project-id`, for a page's
 * right-click menu to find its project.
 */
function ProjectListInner<Project extends ProjectListRow>(
  {
    projects,
    rowCount,
    onEndReached,
    endReachedThreshold,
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
  const range = useRangeSelection(rowIds, selected, setSelected);
  const isSelectedAt = (index: number) => {
    const project = projects[index];
    return project !== undefined && selected.has(project.id);
  };
  const count = projects.filter((project) => selected.has(project.id)).length;
  const indexOfId = useCallback(
    (id: string | undefined) =>
      id == null ? -1 : projects.findIndex((project) => project.id === id),
    [projects],
  );
  const wanted = focusedIdProp ?? focusedState;
  // the row focus was put on, while it is listed; with none, focus returns to the first row
  const chosenId = indexOfId(wanted) >= 0 ? wanted : undefined;
  const focusedId = chosenId ?? projects[0]?.id;

  const virtualizer = useVirtualList({
    scrollerRef: listRef,
    count: projects.length,
    estimateSize: () => SIZE['row-height'],
    getItemKey: (index) => projects[index].id,
    onEndReached,
    endReachedThreshold,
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
    const index = indexOfId(id);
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

  // tabbing into the list while its focused row is scrolled away brings that row back
  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    onFocus?.(event);
    if (event.target === event.currentTarget && focusedId) focusProject(focusedId);
  }

  const items = virtualizer.getVirtualItems();
  const focusedDrawn = items.some((item) => projects[item.index]?.id === focusedId);

  return (
    <ScrollArea
      className={cn(styles.list, className)}
      style={style}
      viewportRef={listRef}
      contentClassName={styles.viewport}
      viewportProps={{
        role: 'grid',
        'aria-multiselectable': true,
        'aria-rowcount': rowCount ?? projects.length,
        tabIndex: focusedDrawn || !focusedId ? -1 : 0,
        onFocus: handleFocus,
        ...props,
      }}
    >
      <div
        className={styles.rows}
        style={{ height: virtualizer.getTotalSize(), paddingTop: paddingBefore(items) }}
      >
        {items.map((item) => {
          const project = projects[item.index];
          if (!project) return null;
          const id = project.id;
          const on = isSelectedAt(item.index);
          return (
            <ProjectRow
              key={item.key}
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
