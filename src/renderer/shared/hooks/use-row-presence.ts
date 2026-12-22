import { useCallback, useEffect, useMemo, useState } from 'react';
import { DURATION } from '@renderer/styles/tokens';

/** One list a page draws: its rows as they were read, and what they were read with. */
export interface PresenceList<Row> {
  /**
   * What the rows were read with (the query's input): rows are followed only while it stays the
   * same. Under another key the list is another list (a view or a filter changed), and it changes
   * at once.
   */
  key: string;
  rows: readonly Row[];
  /**
   * More pages are still to load: rows that arrive after the last one drawn are the next page,
   * not new rows, and don't open
   */
  hasMore?: boolean;
}

export interface RowPresence<Row> {
  /** each list's rows to draw, in the order given: its own, with those that left still in place */
  lists: readonly (readonly Row[])[];
  /** the ids of the rows that have left the data and are closing up (`TaskList`'s `leaving`) */
  leaving: string[];
  /** the ids of the rows just added, which open (`entering`) */
  entering: string[];
  /** a row has closed up: it is dropped (`onLeft`) */
  onLeft: (row: { id: string }) => void;
}

/** What the hook remembers between renders. Exported for its tests, with `followRows`. */
export interface PresenceState<Row> {
  source: readonly PresenceList<Row>[];
  /** the rows drawn for each list, by its key */
  drawn: ReadonlyMap<string, readonly Row[]>;
  /** the rows that have left, by id, each with its list's key */
  held: ReadonlyMap<string, string>;
  entering: ReadonlySet<string>;
}

// More rows than this arriving at once aren't someone adding a row (a sync, a restore of many):
// they are simply there, as a page of rows is. Nothing staggers, and nothing opens by the dozen.
const MOST_ENTERING = 5;
// More rows than this leaving at once (a sync, a bulk delete from elsewhere) go at once: rows
// outside the window are never drawn, so they would only wait to be dropped.
const MOST_LEAVING = 50;
// A leaving row calls `onLeft` when it has closed. One that was never drawn (outside the window)
// can't, so whatever is still held after the longest a leave takes (the beat, then the closing)
// is dropped. With motion off rows report at once, and nothing waits on this.
const HELD_FOR_MS = (DURATION['duration-beat'] + DURATION['duration-medium']) * 1000 + 400;
// how long a new row is marked: its opening, and a little. Then it is a row like any other, so
// scrolling it out and back doesn't open it again
const ENTERING_FOR_MS = DURATION['duration-normal'] * 1000 + 100;

export function initialPresence<Row>(lists: readonly PresenceList<Row>[]): PresenceState<Row> {
  return {
    source: lists,
    drawn: new Map(lists.map((list) => [list.key, list.rows])),
    held: new Map(),
    entering: new Set(),
  };
}

function sameIds(a: Iterable<string>, b: ReadonlySet<string> | ReadonlyMap<string, unknown>) {
  let count = 0;
  for (const id of a) {
    if (!b.has(id)) return false;
    count += 1;
  }
  return count === b.size;
}

/**
 * The state after the lists changed: a row gone from a list read with the same key is kept where
 * it was, as leaving; a row new to it is entering. Neither applies to a row that moved between
 * the lists given (a group view's row changing group is simply in its new place), to a list read
 * with a new key, or to a page of rows arriving at a list's end.
 */
export function followRows<Row extends { id: string }>(
  state: PresenceState<Row>,
  lists: readonly PresenceList<Row>[],
): PresenceState<Row> {
  // every id some list holds now, and every id some list drew before
  const listed = new Set(lists.flatMap((list) => list.rows.map((row) => row.id)));
  const drawnBefore = new Set<string>();
  for (const rows of state.drawn.values()) for (const row of rows) drawnBefore.add(row.id);
  const hadMore = new Map(state.source.map((list) => [list.key, list.hasMore === true]));

  const drawn = new Map<string, readonly Row[]>();
  const held = new Map<string, string>();
  const entering = new Set<string>();
  for (const list of lists) {
    const before = state.drawn.get(list.key);
    if (!before) {
      drawn.set(list.key, list.rows);
      continue;
    }
    const now = new Set(list.rows.map((row) => row.id));
    // the rows that left, each after the row still listed that it followed ('' for the start)
    const leftAfter = new Map<string, Row[]>();
    let anchor = '';
    let left = 0;
    for (const row of before) {
      if (now.has(row.id)) anchor = row.id;
      else if (!listed.has(row.id)) {
        const rows = leftAfter.get(anchor);
        if (rows) rows.push(row);
        else leftAfter.set(anchor, [row]);
        left += 1;
      }
    }
    if (left === 0 || left > MOST_LEAVING) {
      drawn.set(list.key, list.rows);
    } else {
      const rows: Row[] = [...(leftAfter.get('') ?? [])];
      for (const row of list.rows) rows.push(row, ...(leftAfter.get(row.id) ?? []));
      drawn.set(list.key, rows);
      for (const gone of leftAfter.values()) for (const row of gone) held.set(row.id, list.key);
    }

    // new rows: not drawn before in any list. Those after the last row drawn before are the next
    // page when the list had more to load
    let lastBefore: string | undefined;
    for (const row of before) if (now.has(row.id)) lastBefore = row.id;
    let pastLast = lastBefore === undefined;
    const added: string[] = [];
    for (const row of list.rows) {
      if (!drawnBefore.has(row.id) && !(pastLast && hadMore.get(list.key))) added.push(row.id);
      if (row.id === lastBefore) pastLast = true;
    }
    if (added.length <= MOST_ENTERING) for (const id of added) entering.add(id);
  }
  // a row still marked as new stays so while it is listed
  for (const id of state.entering) if (listed.has(id)) entering.add(id);

  return {
    source: lists,
    drawn,
    // the same objects while nothing changed, so their timers below aren't restarted
    held: sameIds(held.keys(), state.held) ? state.held : held,
    entering: sameIds(entering, state.entering) ? state.entering : entering,
  };
}

// whether the lists hold other rows than before: compared row by row, so a caller needn't keep
// its arrays the same between renders, only its rows (as React Query does for data unchanged)
function listsChanged<Row>(a: readonly PresenceList<Row>[], b: readonly PresenceList<Row>[]) {
  if (a === b) return false;
  if (a.length !== b.length) return true;
  return a.some((list, i) => {
    const other = b[i];
    if (list.key !== other.key || list.hasMore !== other.hasMore) return true;
    if (list.rows === other.rows) return false;
    return (
      list.rows.length !== other.rows.length || list.rows.some((row, j) => row !== other.rows[j])
    );
  });
}

function withoutRows<Row extends { id: string }>(
  state: PresenceState<Row>,
  ids: readonly string[],
): PresenceState<Row> {
  const gone = ids.filter((id) => state.held.has(id));
  if (gone.length === 0) return state;
  const held = new Map(state.held);
  const drawn = new Map(state.drawn);
  for (const id of gone) {
    const key = held.get(id)!;
    held.delete(id);
    drawn.set(key, drawn.get(key)?.filter((row) => row.id !== id) ?? []);
  }
  return { ...state, held, drawn };
}

/**
 * Keeps a list's rows on screen while they leave, and marks the ones that arrive: the motion a
 * virtualized list plays when a row is completed, moved to trash, restored, filtered out by an
 * edit, or added (docs/design-system/proposals/quiet/motion.md, "Rows in the virtualized lists").
 *
 * A page reads its rows from core, and a row that leaves is gone from the next read. This holds
 * it: give it the lists as read, draw `lists` in their place, and hand `leaving`, `entering` and
 * `onLeft` to the list (`TaskList`, `NoteList`, `ProjectList`). A row gone from the data stays
 * where it was, leaving, until the list reports it has closed up (`onLeft`). A row that comes
 * back meanwhile (Undo) is simply a row again, and opens from where it is. Nothing needs to be
 * told what was done to the row.
 *
 * Several lists (a group view's groups) are followed together, so a row that changes group is
 * not held in the one it left.
 */
export function useRowPresence<Row extends { id: string }>(
  lists: readonly PresenceList<Row>[],
): RowPresence<Row> {
  const [stored, setState] = useState(() => initialPresence(lists));
  // adjusted while rendering, as React suggests for state that follows props: the row that left
  // is drawn leaving in the same frame its list lost it, never missing for one
  let state = stored;
  if (listsChanged(stored.source, lists)) {
    state = followRows(stored, lists);
    setState(state);
  }

  const { held, entering } = state;
  useEffect(() => {
    if (held.size === 0) return;
    const ids = [...held.keys()];
    const timer = setTimeout(() => setState((current) => withoutRows(current, ids)), HELD_FOR_MS);
    return () => clearTimeout(timer);
  }, [held]);
  useEffect(() => {
    if (entering.size === 0) return;
    const timer = setTimeout(
      () =>
        setState((current) =>
          current.entering === entering ? { ...current, entering: new Set() } : current,
        ),
      ENTERING_FOR_MS,
    );
    return () => clearTimeout(timer);
  }, [entering]);

  const onLeft = useCallback(
    (row: { id: string }) => setState((current) => withoutRows(current, [row.id])),
    [],
  );
  const { drawn, source } = state;
  return useMemo(
    () => ({
      lists: source.map((list) => drawn.get(list.key) ?? list.rows),
      leaving: [...held.keys()],
      entering: [...entering],
      onLeft,
    }),
    [source, drawn, held, entering, onLeft],
  );
}
