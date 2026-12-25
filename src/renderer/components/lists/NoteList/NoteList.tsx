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
import type { NoteListItem } from '@common/types';
import { cn } from '../../lib/cn';
import { drawnGroups, paddingBefore, useVirtualList } from '../../lib/virtual';
import { SIZE, SPACING } from '@renderer/styles/tokens';
import { rowWithFocus, useFocusFollowsRow, useRangeSelection } from '../../lib/selection';
import { ScrollArea } from '../../ui/ScrollArea';
import type { OpenableEntity } from '../../entities/EntityPill';
import { NoteRow, type NoteRowData } from '../NoteRow';
import { ItemContextMenu } from '../../ui/ContextMenu';
import styles from './NoteList.module.css';

/** A row of the list: core's `NoteListItem` as it is, or the fields a `NoteRow` reads and its id. */
export type NoteListRow = NoteRowData & Pick<NoteListItem, 'id'>;

/** One group of a grouped list: its heading, then its notes (none while `collapsed`). */
export interface NoteListGroup<Note extends NoteListRow = NoteListRow> {
  /** identifies the group (its date bucket) */
  id: string;
  /** the heading row: a `GroupHeading` */
  heading: ReactNode;
  notes: Note[];
  /** leaves the group's rows out of the list; the heading stays */
  collapsed?: boolean;
  /** a row after the group's notes while it has more to load: "Show more" */
  footer?: ReactNode;
}

export interface NoteListProps<Note extends NoteListRow = NoteListRow> extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'children'
> {
  /** the rows of a flat list; leave out for a grouped one */
  notes?: Note[];
  /**
   * the groups of a grouped list, each its heading then its rows, in the one virtualized list,
   * the current group's heading stuck to the top; give `notes` or `groups`, not both
   */
  groups?: NoteListGroup<Note>[];
  /** how many notes there are in all, loaded or not (`aria-rowcount`); the loaded ones by default */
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
  rowMenu?: (note: Note) => ReactNode;
  /** opens a note: a click on its row, or Enter */
  onOpen?: (note: Note) => void;
  /** opens what a row's pill points at: its linked task or event, or its project */
  onOpenEntity?: (entity: OpenableEntity) => void;
  /** the selected rows' ids, when controlled */
  selected?: string[];
  /** the rows selected at first, when uncontrolled */
  defaultSelected?: string[];
  onSelectedChange?: (selected: string[]) => void;
  /** the focused row's id, when controlled; the first row by default */
  focusedId?: string;
  onFocusedIdChange?: (id: string) => void;
}

// One row of the list, with an `id` unique in it: a note's own id, or its group's id for a heading
// (`group:…`) and a footer (`footer:…`)
type Entry<Note> =
  | { kind: 'note'; id: string; note: Note }
  | { kind: 'heading'; id: string; group: NoteListGroup<Note & NoteListRow>; first: boolean }
  | { kind: 'footer'; id: string; group: NoteListGroup<Note & NoteListRow> };

// the list's rows: the flat list's notes, or each group's heading, its notes unless collapsed, and
// its footer
function entriesOf<Note extends NoteListRow>(
  notes: Note[] | undefined,
  groups: NoteListGroup<Note>[] | undefined,
): Entry<Note>[] {
  const rows = (list: Note[]): Entry<Note>[] =>
    list.map((note) => ({ kind: 'note', id: note.id as string, note }));
  if (!groups) return rows(notes ?? []);
  return groups.flatMap((group, i) => [
    { kind: 'heading', id: `group:${group.id}`, group, first: i === 0 } as Entry<Note>,
    ...(group.collapsed ? [] : rows(group.notes)),
    ...(group.footer != null && !group.collapsed
      ? [{ kind: 'footer', id: `footer:${group.id}`, group } as Entry<Note>]
      : []),
  ]);
}

/**
 * What the list can do, for the app's keyboard commands (`ref`): it binds no keys itself beyond a
 * row's Enter and X, so a keymap moves focus and selects through these.
 */
export interface NoteListHandle<Note extends NoteListRow = NoteListRow> {
  focusedItem(): Note | undefined;
  selectedItems(): Note[];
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

/**
 * A virtualized list of `NoteRow`s: the Notes page's list view over every note in a workspace. It
 * is its own scroller, filling the height its container gives it, and draws only the rows in view
 * (and about ten either side); rows are `row-height`. With `groups`, headings and rows share the
 * one list and the current group's heading sticks to the top, as in a grouped `TaskList`. Rows select as `TaskList`'s do: a checkbox on
 * hover and focus, on every row while anything is selected, and selected rows next to each other
 * join into one block. The page draws the `SelectionBar`. Focus and selection are kept as note
 * ids, so they survive a row scrolling out of view, and the list is one tab stop. Each row carries
 * `data-note-id`, and is the trigger of its own right-click menu (`rowMenu`).
 */
function NoteListInner<Note extends NoteListRow>(
  {
    notes: flatNotes,
    groups,
    rowCount,
    onEndReached,
    endReachedThreshold,
    endSpace = SPACING['space-2'],
    rowMenu,
    onOpen,
    onOpenEntity,
    focusedId: focusedIdProp,
    onFocusedIdChange,
    selected: selectedProp,
    defaultSelected = [],
    onSelectedChange,
    className,
    style,
    onFocus,
    ...props
  }: NoteListProps<Note>,
  ref: ForwardedRef<NoteListHandle<Note>>,
) {
  const entries = useMemo(() => entriesOf(flatNotes, groups), [flatNotes, groups]);
  // the notes, in list order: the rows focus moves over and a range selects across
  const notes = useMemo(
    () => entries.flatMap((entry) => (entry.kind === 'note' ? [entry.note] : [])),
    [entries],
  );
  const headingIndexes = useMemo(
    () => entries.flatMap((entry, i) => (entry.kind === 'heading' ? [i] : [])),
    [entries],
  );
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
  const rowIds = notes.map((item) => item.id as string);
  const range = useRangeSelection([rowIds], selected, setSelected);
  // whether the entry at `index` is a selected note's row
  const isSelectedAt = (index: number) => {
    const entry = entries[index];
    return entry?.kind === 'note' && selected.has(entry.id);
  };
  const count = notes.filter((note) => selected.has(note.id)).length;
  const indexOfId = useCallback(
    (id: string | undefined) => (id == null ? -1 : notes.findIndex((note) => note.id === id)),
    [notes],
  );
  const wanted = focusedIdProp ?? focusedState;
  // the row focus was put on, while it is listed; with none, focus returns to the first row
  const chosenId = indexOfId(wanted) >= 0 ? wanted : undefined;
  const focusedId = chosenId ?? notes[0]?.id;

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
    // group-gap above all but the first; each is measured as it draws all the same
    estimateSize: (index) => {
      const entry = entries[index];
      if (entry.kind !== 'heading') return SIZE['row-height'];
      const heading = SIZE['group-height'] + SPACING['space-0-5'];
      return entry.first ? heading : heading + SIZE['group-gap'];
    },
    getItemKey: (index) => entries[index].id,
    rangeExtractor: groups ? rangeExtractor : undefined,
    // the stuck heading covers the list's top, so a row focused with ↑ comes in below it
    scrollPaddingStart: groups ? SIZE['group-height'] + SPACING['space-0-5'] : 0,
    onEndReached,
    endReachedThreshold,
    paddingEnd: endSpace,
  });
  const entryIndexOf = (id: string) => entries.findIndex((entry) => entry.id === id);

  // the rows drawn right now, by note id; a row asked to take focus before it is drawn waits in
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

  function focusNote(id: string) {
    setFocused(id);
    const index = entryIndexOf(id);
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
    const clampIndex = (index: number) => Math.max(0, Math.min(notes.length - 1, index));
    // the index `by` rows from the focused row; from no row, down is the first and up the last
    const targetOf = (by: number) => {
      const from = indexOfId(currentId());
      return from >= 0 ? from + by : by < 0 ? notes.length - 1 : 0;
    };
    const focusAt = (index: number) => {
      if (notes.length === 0) return;
      focusNote(notes[clampIndex(index)].id);
    };
    return {
      focusedItem: () => notes[indexOfId(current())],
      selectedItems: () => notes.filter((note) => selected.has(note.id)),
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
        focusAt(notes.length - 1);
      },
      extendSelection: (by) => {
        if (notes.length === 0) return;
        const from = currentId();
        const to = notes[clampIndex(targetOf(by))].id;
        focusNote(to);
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
    if (tabbedInto && focusedId) focusNote(focusedId);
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
            if (entry.kind !== 'note') {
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
                  <div role="gridcell">
                    {entry.kind === 'heading' ? entry.group.heading : entry.group.footer}
                  </div>
                </div>
              );
            }
            const { note } = entry;
            const id = note.id;
            const on = isSelectedAt(item.index);
            return (
              <ItemContextMenu
                key={item.key}
                menu={rowMenu?.(note)}
                render={
                  <NoteRow
                    ref={(el) => {
                      virtualizer.measureElement(el);
                      if (el) rows.current.set(id, el);
                      else rows.current.delete(id);
                    }}
                    data-index={item.index}
                    data-note-id={id}
                    aria-rowindex={item.index + 1}
                    note={note}
                    tabIndex={id === focusedId ? 0 : -1}
                    onFocus={() => {
                      if (id !== chosenId) setFocused(id);
                    }}
                    selected={on}
                    selecting={count > 0}
                    joinPrev={on && isSelectedAt(item.index - 1)}
                    joinNext={on && isSelectedAt(item.index + 1)}
                    onSelect={(shift) => range.toggle(id, shift)}
                    onOpen={onOpen && (() => onOpen(note))}
                    onOpenEntity={onOpenEntity}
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

export const NoteList = forwardRef(NoteListInner) as <Note extends NoteListRow = NoteListRow>(
  props: NoteListProps<Note> & { ref?: Ref<NoteListHandle<Note>> },
) => ReactElement;
