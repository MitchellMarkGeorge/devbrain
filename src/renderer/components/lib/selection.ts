import { useRef } from 'react';

/**
 * The id of the drawn row that holds focus now, from a list's map of its drawn rows by id; none
 * while focus is outside them. A list reads it rather than its focused-row state when a key
 * arrives, as the key can come before that state, set as the row took focus, has rendered.
 */
export function rowWithFocus(
  rows: ReadonlyMap<string, Element>,
  focused: Element | null = document.activeElement,
): string | undefined {
  if (!focused) return undefined;
  for (const [id, row] of rows) if (row.contains(focused)) return id;
  return undefined;
}

/**
 * The ids from `a` to `b` in `ids`' order, both included, whichever comes first; none if either
 * isn't listed.
 */
export function idsBetween(ids: readonly string[], a: string, b: string): string[] {
  const from = ids.indexOf(a);
  const to = ids.indexOf(b);
  if (from < 0 || to < 0) return [];
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}

export interface RangeSelection {
  /**
   * selects or unselects one row (its checkbox, `x`). With `range` (Shift held on its checkbox),
   * every row from the one toggled last to this one takes this row's new state, as in Gmail
   */
  toggle(id: string, range?: boolean): void;
  /**
   * extends the selection from `from` (the focused row, or none) to `to` (Shift+↓, as in Linear):
   * the rows between the row the extending began on and `to` are selected, on top of what was
   * selected before it began, so going back the other way unselects them again
   */
  extend(from: string | undefined, to: string): void;
  /** ends an extending: the next one begins on the row focus is on then */
  reset(): void;
}

/**
 * Selecting rows one at a time and in ranges, over a list's ids in order and its selected ids: the
 * lists (`TaskList`, `ProjectList`, `NoteList`, Trash's) share it. It holds only where a range
 * starts; the selection itself is the list's.
 */
export function useRangeSelection(
  ids: readonly string[],
  selected: ReadonlySet<string>,
  setSelected: (next: Set<string>) => void,
): RangeSelection {
  // the row toggled last, where a Shift-click's range starts
  const lastToggled = useRef<string | null>(null);
  // where the extending with Shift+↓ began, and what was selected before it
  const extending = useRef<{ anchor: string; base: readonly string[] } | null>(null);
  return {
    toggle: (id, range = false) => {
      const next = new Set(selected);
      const on = !next.has(id);
      const last = lastToggled.current;
      const span = range && last !== null ? idsBetween(ids, last, id) : [];
      for (const each of span.length > 0 ? span : [id]) {
        if (on) next.add(each);
        else next.delete(each);
      }
      lastToggled.current = id;
      extending.current = null;
      setSelected(next);
    },
    extend: (from, to) => {
      const current = extending.current;
      if (!current || !ids.includes(current.anchor)) {
        extending.current = { anchor: from ?? to, base: [...selected] };
      }
      const { anchor, base } = extending.current!;
      lastToggled.current = to;
      setSelected(new Set([...base, ...idsBetween(ids, anchor, to)]));
    },
    reset: () => {
      extending.current = null;
    },
  };
}

/**
 * Whether Shift was held on a row's checkbox: spread `onPointerDown` on it and read `range()` in
 * its `onCheckedChange` (the change event doesn't always carry the click's keys).
 */
export function useShiftClick(): {
  onPointerDown: (event: { shiftKey: boolean }) => void;
  range: (event?: Event) => boolean;
} {
  const held = useRef(false);
  return {
    onPointerDown: (event) => {
      held.current = event.shiftKey;
    },
    range: (event) => {
      const shift = held.current || (event as MouseEvent | undefined)?.shiftKey === true;
      held.current = false;
      return shift;
    },
  };
}
