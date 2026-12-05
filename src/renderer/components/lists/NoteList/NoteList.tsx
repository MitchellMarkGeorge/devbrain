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
import type { NoteListItem } from '@common/types';
import { cn } from '../../lib/cn';
import { paddingBefore, useVirtualList } from '../../lib/virtual';
import { SIZE } from '@renderer/styles/tokens';
import { rowWithFocus } from '../../lib/roving';
import { useRangeSelection } from '../../lib/selection';
import { ScrollArea } from '../../ui/ScrollArea';
import type { OpenableEntity } from '../../entities/EntityPill';
import { NoteRow, type NoteRowData } from '../NoteRow';
import styles from './NoteList.module.css';

/** A row of the list: core's `NoteListItem` as it is, or the fields a `NoteRow` reads and its id. */
export type NoteListRow = NoteRowData & Pick<NoteListItem, 'id'>;

export interface NoteListProps<Note extends NoteListRow = NoteListRow> extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'children'
> {
  notes: Note[];
  /** how many notes there are in all, loaded or not (`aria-rowcount`); the loaded ones by default */
  rowCount?: number;
  /** called when the last rendered row comes within `endReachedThreshold` rows of the end */
  onEndReached?: () => void;
  /** default 20 */
  endReachedThreshold?: number;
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
  /** moves focus by `by` rows, selecting the rows from where the extending began (Shift+↓) */
  extendSelection(by: number): void;
  /** selects every loaded row */
  selectAll(): void;
  toggleSelected(): void;
  clearSelection(): void;
}

/**
 * A virtualized list of `NoteRow`s: the Notes page's list view over every note in a workspace. It
 * is its own scroller, filling the height its container gives it, and draws only the rows in view
 * (and about ten either side); rows are `row-height`. Rows select as `TaskList`'s do: a checkbox on
 * hover and focus, on every row while anything is selected, and selected rows next to each other
 * join into one block. The page draws the `SelectionBar`. Focus and selection are kept as note
 * ids, so they survive a row scrolling out of view, and the list is one tab stop. Each row carries
 * `data-note-id`, for a page's right-click menu to find its note.
 */
function NoteListInner<Note extends NoteListRow>(
  {
    notes,
    rowCount,
    onEndReached,
    endReachedThreshold,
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
  const range = useRangeSelection(rowIds, selected, setSelected);
  const isSelectedAt = (index: number) => {
    const note = notes[index];
    return note !== undefined && selected.has(note.id);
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

  const virtualizer = useVirtualList({
    scrollerRef: listRef,
    count: notes.length,
    estimateSize: () => SIZE['row-height'],
    getItemKey: (index) => notes[index].id,
    onEndReached,
    endReachedThreshold,
  });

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

  // tabbing into the list while its focused row is scrolled away brings that row back
  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    onFocus?.(event);
    if (event.target === event.currentTarget && focusedId) focusNote(focusedId);
  }

  const items = virtualizer.getVirtualItems();
  const focusedDrawn = items.some((item) => notes[item.index]?.id === focusedId);

  return (
    <ScrollArea
      className={cn(styles.list, className)}
      style={style}
      viewportRef={listRef}
      contentClassName={styles.viewport}
      viewportProps={{
        role: 'grid',
        'aria-multiselectable': true,
        'aria-rowcount': rowCount ?? notes.length,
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
          const note = notes[item.index];
          if (!note) return null;
          const id = note.id;
          const on = isSelectedAt(item.index);
          return (
            <NoteRow
              key={item.key}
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
          );
        })}
      </div>
    </ScrollArea>
  );
}

export const NoteList = forwardRef(NoteListInner) as <Note extends NoteListRow = NoteListRow>(
  props: NoteListProps<Note> & { ref?: Ref<NoteListHandle<Note>> },
) => ReactElement;
