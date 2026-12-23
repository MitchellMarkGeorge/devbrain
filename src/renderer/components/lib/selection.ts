import { useLayoutEffect, useRef } from 'react';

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
 * Keeps focus on a row that is drawn anew. A grouped list draws each group's rows in the group's
 * own box, so a row that changes group (its status set, in a list grouped by status) is removed
 * and drawn again in the other box, which would leave focus on the window's body, out of reach of
 * the list's keys. `rows` is the list's map of its drawn rows by id. Returns what the list calls
 * as focus arrives in it, with the event's target.
 */
export function useFocusFollowsRow(rows: {
  readonly current: ReadonlyMap<string, HTMLElement>;
}): (focused: Element) => void {
  // the row that took focus last: its id, and the element it was then
  const held = useRef<{ id: string; row: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    const last = held.current;
    if (!last) return;
    const active = document.activeElement;
    if (last.row.isConnected) {
      // focus has since gone elsewhere
      if (!last.row.contains(active)) held.current = null;
      return;
    }
    const row = rows.current.get(last.id);
    // not drawn again: it has left the list, or scrolled out of view
    if (!row) held.current = null;
    else if (!active || active === document.body) row.focus({ preventScroll: true });
  });
  return (focused) => {
    const id = rowWithFocus(rows.current, focused);
    const row = id === undefined ? undefined : rows.current.get(id);
    held.current = id !== undefined && row ? { id, row } : null;
  };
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
   * takes the selection from `from` (the focused row, or none) to `to` (Shift+↓). However the rows
   * were selected, by hand or with keys, it goes on from them:
   * - onto an unselected row, it selects it, growing the block of selected rows `from` ends;
   * - from a selected row onto another, it unselects the one it leaves, shrinking the block;
   * - from a row just unselected onto a selected one, it unselects that too.
   *
   * Going back the other way takes each step back, and never leaves a row it passed selected
   */
  extend(from: string | undefined, to: string): void;
  /** ends an extending: the next one begins on the row focus is on then */
  reset(): void;
}

/** An extending with Shift+↓ under way. */
interface Extending {
  /** the end that stays put: the rows from it to `at` are the ones being selected (or not) */
  anchor: string;
  /** the row it has reached */
  at: string;
  /** set while it unselects: what was selected before, so going back selects those rows again */
  unselecting?: ReadonlySet<string>;
  /** the selection it made; one changed since (cleared, a row ticked) ends it */
  made: ReadonlySet<string>;
}

const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((id) => b.has(id));

/** The last of the selected rows next to each other from `id` towards `step`, or `id` itself. */
function endOfBlock(
  ids: readonly string[],
  selected: ReadonlySet<string>,
  id: string,
  step: 1 | -1,
): string {
  let index = ids.indexOf(id);
  while (index + step >= 0 && index + step < ids.length && selected.has(ids[index + step])) {
    index += step;
  }
  return ids[index];
}

/**
 * Selecting rows one at a time and in ranges, over the rows' ids in order and the selected ids: the
 * lists (`TaskList`, `ProjectList`, `NoteList`, Trash's) and the tasks board share it. `runs` is
 * the ids a range can span: one run for a list, one per column for a board, as a range stays in
 * its column. It holds only where a range starts; the selection itself is the list's.
 */
export function useRangeSelection(
  runs: readonly (readonly string[])[],
  selected: ReadonlySet<string>,
  setSelected: (next: Set<string>) => void,
): RangeSelection {
  // the row toggled last, where a Shift-click's range starts
  const lastToggled = useRef<string | null>(null);
  // the row just unselected, until focus moves on: extending from it unselects
  const unselected = useRef<string | null>(null);
  const extending = useRef<Extending | null>(null);
  const runOf = (id: string) => runs.find((ids) => ids.includes(id)) ?? [];

  // where an extending from `from` to `to`, another row of `ids`, starts
  const begin = (ids: readonly string[], from: string, to: string): Extending => {
    const start = { at: from, made: selected };
    if (unselected.current === from && !selected.has(from) && selected.has(to)) {
      return { ...start, anchor: from, unselecting: selected };
    }
    const ahead = ids.indexOf(to) > ids.indexOf(from) ? 1 : -1;
    const behind = ahead === 1 ? -1 : 1;
    const shrinking = selected.has(from) && selected.has(to);
    return { ...start, anchor: endOfBlock(ids, selected, from, shrinking ? ahead : behind) };
  };

  return {
    toggle: (id, range = false) => {
      const next = new Set(selected);
      const on = !next.has(id);
      const last = lastToggled.current;
      const span = range && last !== null ? idsBetween(runOf(id), last, id) : [];
      for (const each of span.length > 0 ? span : [id]) {
        if (on) next.add(each);
        else next.delete(each);
      }
      lastToggled.current = id;
      unselected.current = on ? null : id;
      extending.current = null;
      setSelected(next);
    },
    extend: (from, to) => {
      const ids = runOf(to);
      const next = new Set(selected);
      if (from === undefined || from === to || !ids.includes(from)) {
        // from no row, or at the list's end: only the row itself, unless it was just unselected
        if (selected.has(to) || unselected.current === to) return;
        lastToggled.current = to;
        setSelected(next.add(to));
        return;
      }
      const current = extending.current;
      const going =
        current?.at === from && ids.includes(current.anchor) && sameIds(current.made, selected);
      const { anchor, at, unselecting } = going ? current : begin(ids, from, to);
      const passed = idsBetween(ids, anchor, at);
      const span = idsBetween(ids, anchor, to);
      if (unselecting) {
        for (const id of passed) if (unselecting.has(id)) next.add(id);
        for (const id of span) next.delete(id);
      } else {
        for (const id of passed) next.delete(id);
        for (const id of span) next.add(id);
      }
      extending.current = { anchor, at: to, unselecting, made: next };
      lastToggled.current = to;
      setSelected(next);
    },
    reset: () => {
      unselected.current = null;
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
