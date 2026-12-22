import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Restore, Open, Delete } from '@renderer/components/ui/icons';
import type { ArchivedEntity, ExternalRef, ProjectSummary } from '@common/types';
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ItemContextMenu,
  EntityPill,
  PROJECT_STATUS_LABELS,
  ProjectStatusIcon,
  isDetached,
  providerOf,
  ScrollArea,
  SourcePill,
  TrashRow,
  type TrashRowData,
} from '@renderer/components';
import { rowWithFocus, useRangeSelection } from '@renderer/components/lib/selection';
import { useFocusOffLeavingRow } from '@renderer/components/lib/use-leaving';
import { paddingBefore, useVirtualList } from '@renderer/components/lib/virtual';
import type { ListKeyTarget } from '@renderer/keyboard';
import { SIZE, SPACING } from '@renderer/styles/tokens';
import type { TrashActions } from '../hooks/use-trash-actions';
import styles from './TrashPage.module.css';

export interface TrashListProps {
  items: readonly ArchivedEntity[];
  actions: TrashActions;
  /** asks for the next page, once the rows drawn come near the end of those loaded */
  onEndReached?: () => void;
  /**
   * the ids of rows leaving the list (restored, deleted for good): each stays listed while its
   * height closes up, then `onLeft` is called for the page to drop it
   */
  leaving?: readonly string[];
  onLeft?: (item: ArchivedEntity) => void;
  /** the ids of rows just moved to the trash: each opens to its height as it fades in */
  entering?: readonly string[];
  /** a footnote after the last row */
  footer?: React.ReactNode;
  /** the selected rows' ids */
  selected?: ReadonlySet<string>;
  /**
   * the rows selected now: one toggled (its checkbox, `x`), a range (Shift on a checkbox,
   * Shift+↓), every row (⌘A) or none (Esc). Without it the rows have no checkbox
   */
  onSelectedChange?: (ids: Set<string>) => void;
}

const NO_ROWS: ReadonlySet<string> = new Set();

/** What the list does for the list keys (`listCommands`): it binds none itself. */
export type TrashListHandle = ListKeyTarget<ArchivedEntity>;

/**
 * Trash's rows (Figma `7159:11875`): virtualized, 48px each, in their own scroller. A row opens
 * its item; pointing at it shows Restore and Delete, and a right-click opens Open / Restore /
 * Delete forever (`7175:29207`). Rows select as the other lists' do (a checkbox, X), and
 * selected rows next to each other join into one block; the page draws the selection bar.
 *
 * One row is a tab stop, the one focus is on or returns to (the first, until another is); the
 * list keys move it through the ref (`TrashListHandle`), as the other lists' do.
 */
export const TrashList = forwardRef<TrashListHandle, TrashListProps>(function TrashList(
  {
    items,
    actions,
    onEndReached,
    leaving,
    onLeft,
    entering,
    footer,
    selected = NO_ROWS,
    onSelectedChange,
  },
  ref,
) {
  const isSelectedAt = (index: number) => {
    const item = items[index];
    return item !== undefined && selected.has(item.id);
  };
  const scroller = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualList({
    scrollerRef: scroller,
    count: items.length,
    estimateSize: () => SIZE['row-height'],
    getItemKey: (index) => items[index].id,
    // it fills the Trash page: its last row ends 8px above the page's foot
    paddingEnd: SPACING['space-2'],
    onEndReached,
  });
  const drawn = virtualizer.getVirtualItems();

  // the row focus was put on, while it is listed; with none, focus returns to the first row
  const [focusedState, setFocusedState] = useState<string | undefined>(undefined);
  const indexOfId = useCallback(
    (id: string | undefined) => (id == null ? -1 : items.findIndex((item) => item.id === id)),
    [items],
  );
  const chosenId = indexOfId(focusedState) >= 0 ? focusedState : undefined;
  const focusedId = chosenId ?? items[0]?.id;
  const focusedDrawn = drawn.some((virtual) => items[virtual.index]?.id === focusedId);

  // the rows drawn right now, by id; a row asked to take focus before it is drawn waits in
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

  function focusRow(id: string) {
    setFocusedState(id);
    const index = indexOfId(id);
    const row = rows.current.get(id);
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' });
    if (row) row.focus({ preventScroll: true });
    else pendingFocus.current = id;
  }

  // a row that starts leaving with focus on it hands focus to the nearest row that stays
  useFocusOffLeavingRow(
    leaving,
    items.map((item) => item.id),
    rows,
    focusRow,
    chosenId,
  );

  // the row with focus now, read from the DOM, as a key can come before its focus has rendered;
  // else the row chosen before
  const currentId = () => rowWithFocus(rows.current) ?? chosenId;

  // the rows' ids in order, for selecting ranges (a Shift-click, Shift+↓)
  const rowIds = items.map((item) => item.id as string);
  const range = useRangeSelection([rowIds], selected, (next) => onSelectedChange?.(next));

  useImperativeHandle(ref, () => {
    const current = () => currentId() ?? focusedId;
    const clampIndex = (index: number) => Math.max(0, Math.min(items.length - 1, index));
    // the index `by` rows from the focused row; from no row, down is the first and up the last
    const targetOf = (by: number) => {
      const from = indexOfId(currentId());
      return from >= 0 ? from + by : by < 0 ? items.length - 1 : 0;
    };
    const focusAt = (index: number) => {
      if (items.length === 0) return;
      focusRow(items[clampIndex(index)].id);
    };
    return {
      focusedItem: () => items[indexOfId(current())],
      selectedItems: () => items.filter((item) => selected.has(item.id)),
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
        focusAt(items.length - 1);
      },
      extendSelection: (by) => {
        if (items.length === 0 || !onSelectedChange) return;
        const from = currentId();
        const to = items[clampIndex(targetOf(by))].id;
        focusRow(to);
        range.extend(from, to);
      },
      selectAll: () => onSelectedChange?.(new Set(rowIds)),
      toggleSelected: () => {
        const id = current();
        if (id && onSelectedChange) range.toggle(id);
      },
      clearSelection: () => {
        range.reset();
        onSelectedChange?.(new Set());
      },
    };
  });

  return (
    <ScrollArea
      className={styles.list}
      viewportRef={scroller}
      contentClassName={styles.viewport}
      viewportProps={{
        role: 'grid',
        'aria-label': 'Trash',
        'aria-multiselectable': true,
        'aria-rowcount': items.length,
        // one tab stop: the focused row, or the list while that row is scrolled away
        tabIndex: focusedDrawn || !focusedId ? -1 : 0,
        // tabbing into the list while its focused row is scrolled away brings that row back
        onFocus: (event) => {
          if (event.target === event.currentTarget && focusedId) focusRow(focusedId);
        },
      }}
    >
      <div
        className={styles.rows}
        style={{ height: virtualizer.getTotalSize(), paddingTop: paddingBefore(drawn) }}
      >
        {drawn.map((virtual) => {
          const item = items[virtual.index];
          if (!item) return null;
          const { data, titlePills, pills } = rowOf(item);
          return (
            <ItemContextMenu
              key={virtual.key}
              width="sm"
              menu={
                <>
                  <ContextMenuItem icon={Open} shortcut="↵" onClick={() => actions.open(item)}>
                    Open
                  </ContextMenuItem>
                  <ContextMenuItem icon={Restore} onClick={() => actions.restore(item)}>
                    Restore
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    icon={Delete}
                    variant="destructive"
                    onClick={() => actions.remove(item)}
                  >
                    Delete forever
                  </ContextMenuItem>
                </>
              }
              render={
                <TrashRow
                  ref={(el) => {
                    virtualizer.measureElement(el);
                    if (el) rows.current.set(item.id, el);
                    else rows.current.delete(item.id);
                  }}
                  data-index={virtual.index}
                  data-trash-id={item.id}
                  tabIndex={item.id === focusedId ? 0 : -1}
                  onFocus={() => {
                    if (item.id !== chosenId) setFocusedState(item.id);
                  }}
                  aria-rowindex={virtual.index + 1}
                  item={data}
                  titlePills={titlePills}
                  selected={isSelectedAt(virtual.index)}
                  selecting={selected.size > 0}
                  joinPrev={isSelectedAt(virtual.index) && isSelectedAt(virtual.index - 1)}
                  joinNext={isSelectedAt(virtual.index) && isSelectedAt(virtual.index + 1)}
                  onSelect={onSelectedChange && ((shift) => range.toggle(item.id, shift))}
                  onOpen={() => actions.open(item)}
                  onRestore={() => actions.restore(item)}
                  leaving={leaving?.includes(item.id)}
                  onLeft={onLeft && (() => onLeft(item))}
                  entering={entering?.includes(item.id)}
                  onDelete={() => actions.remove(item)}
                >
                  {pills}
                </TrashRow>
              }
            />
          );
        })}
      </div>
      {footer}
    </ScrollArea>
  );
});

/**
 * What a row draws of its item, from the row `archive.listArchived` returned: a task's status, its
 * key (a synced task's, straight after the title) and project; a project's colour, key and status;
 * a note's first line and project. Colours go to the components as they came: they parse them.
 */
function rowOf(item: ArchivedEntity): {
  data: TrashRowData;
  titlePills?: ReactNode;
  pills?: ReactNode;
} {
  const { entityType, title, archivedAt } = item;
  switch (item.entityType) {
    case 'tasks':
      return {
        data: { entityType, title, archivedAt, status: item.status },
        titlePills: keyPill(item.external),
        pills: projectPill(item.project),
      };
    case 'projects':
      return {
        data: { entityType, title, archivedAt, color: item.color },
        titlePills: keyPill(item.external),
        pills: (
          <EntityPill glyph={<ProjectStatusIcon status={item.status} size={12} decorative />}>
            {PROJECT_STATUS_LABELS[item.status]}
          </EntityPill>
        ),
      };
    case 'notes':
      return {
        data: { entityType, title, archivedAt, preview: item.preview },
        pills: projectPill(item.project),
      };
  }
}

// a synced item's key ("ENG-124") as its source pill; none for a local one or one with no key
function keyPill(external: ExternalRef | null): ReactNode {
  if (!external?.key) return undefined;
  return (
    <SourcePill provider={providerOf(external)} detached={isDetached({ external })}>
      {external.key}
    </SourcePill>
  );
}

function projectPill(project: ProjectSummary | null): ReactNode {
  if (!project) return undefined;
  return <EntityPill entity={{ type: 'project', title: project.title, color: project.color }} />;
}
