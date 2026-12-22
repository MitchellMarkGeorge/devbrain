// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  followRows,
  initialPresence,
  useRowPresence,
  type PresenceList,
  type RowPresence,
} from '@renderer/shared/hooks/use-row-presence';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
  id: string;
  title?: string;
}
const rows = (...ids: string[]): Row[] => ids.map((id) => ({ id }));
const list = (key: string, ids: string[], hasMore?: boolean): PresenceList<Row> => ({
  key,
  rows: rows(...ids),
  hasMore,
});
const ids = (drawn: readonly Row[] | undefined) => drawn?.map((row) => row.id);

describe('followRows', () => {
  const follow = (before: PresenceList<Row>[], after: PresenceList<Row>[]) =>
    followRows(initialPresence(before), after);

  it('keeps a row that left where it was, as leaving', () => {
    const state = follow([list('open', ['a', 'b', 'c'])], [list('open', ['a', 'c'])]);
    expect(ids(state.drawn.get('open'))).toEqual(['a', 'b', 'c']);
    expect([...state.held.keys()]).toEqual(['b']);
    expect([...state.entering]).toEqual([]);
  });

  it('keeps the first row, the last, and neighbours that left together, in their order', () => {
    const state = follow([list('open', ['a', 'b', 'c', 'd', 'e'])], [list('open', ['d'])]);
    expect(ids(state.drawn.get('open'))).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([...state.held.keys()].sort()).toEqual(['a', 'b', 'c', 'e']);
  });

  it('keeps a leaving row in place while the rows around it change', () => {
    const first = follow([list('open', ['a', 'b', 'c'])], [list('open', ['a', 'c'])]);
    const second = followRows(first, [list('open', ['c', 'd'])]);
    // b is still leaving, after where a was; a has left too; d is new
    expect(ids(second.drawn.get('open'))).toEqual(['a', 'b', 'c', 'd']);
    expect([...second.held.keys()].sort()).toEqual(['a', 'b']);
    expect([...second.entering]).toEqual(['d']);
  });

  it('makes a row that comes back a row again: not leaving, and not entering', () => {
    const left = follow([list('open', ['a', 'b', 'c'])], [list('open', ['a', 'c'])]);
    const back = followRows(left, [list('open', ['a', 'b', 'c'])]);
    expect(ids(back.drawn.get('open'))).toEqual(['a', 'b', 'c']);
    expect(back.held.size).toBe(0);
    expect(back.entering.size).toBe(0);
  });

  it('draws the row as it was last read', () => {
    const before = [{ key: 'open', rows: [{ id: 'a', title: 'done' }, { id: 'b' }] }];
    const state = follow(before, [list('open', ['b'])]);
    expect(state.drawn.get('open')?.[0]).toBe(before[0].rows[0]);
  });

  it('marks a new row as entering, wherever it sorts', () => {
    const state = follow([list('open', ['a', 'b'])], [list('open', ['a', 'new', 'b', 'last'])]);
    expect([...state.entering]).toEqual(['new', 'last']);
  });

  it('does not open a page of rows arriving at the end of a list with more to load', () => {
    const state = follow(
      [list('open', ['a', 'b'], true)],
      [list('open', ['a', 'new', 'b', 'c', 'd'])],
    );
    expect([...state.entering]).toEqual(['new']);
  });

  it('opens none when many arrive at once', () => {
    const state = follow(
      [list('open', ['a'])],
      [list('open', ['a', '1', '2', '3', '4', '5', '6'])],
    );
    expect(state.entering.size).toBe(0);
  });

  it('holds none when a great many leave at once', () => {
    const many = Array.from({ length: 60 }, (_, i) => `r${i}`);
    const state = follow([list('open', ['a', ...many])], [list('open', ['a'])]);
    expect(state.held.size).toBe(0);
    expect(ids(state.drawn.get('open'))).toEqual(['a']);
  });

  it('treats a list read with another key as another list: it changes at once', () => {
    const state = follow([list('open', ['a', 'b', 'c'])], [list('all', ['a', 'c', 'd'])]);
    expect(ids(state.drawn.get('all'))).toEqual(['a', 'c', 'd']);
    expect(state.held.size).toBe(0);
    expect(state.entering.size).toBe(0);
  });

  it('neither holds nor opens a row that moved between the lists', () => {
    const state = follow(
      [list('todo', ['a', 'b']), list('done', ['c'])],
      [list('todo', ['a']), list('done', ['b', 'c'])],
    );
    expect(ids(state.drawn.get('todo'))).toEqual(['a']);
    expect(ids(state.drawn.get('done'))).toEqual(['b', 'c']);
    expect(state.held.size).toBe(0);
    expect(state.entering.size).toBe(0);
  });

  it('drops what a list held when the list is gone', () => {
    const left = follow(
      [list('todo', ['a', 'b']), list('done', ['c'])],
      [list('todo', ['a', 'b'])],
    );
    expect(left.held.size).toBe(0);
    expect([...left.drawn.keys()]).toEqual(['todo']);
  });
});

describe('useRowPresence', () => {
  let container: HTMLDivElement;
  let root: Root;
  let latest: RowPresence<Row>;

  function Probe({ lists }: { lists: PresenceList<Row>[] }) {
    latest = useRowPresence(lists);
    return null;
  }
  const render = (lists: PresenceList<Row>[]) =>
    act(() => root.render(createElement(Probe, { lists })));

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('draws the lists as given at first, with nothing moving', () => {
    render([list('open', ['a', 'b'])]);
    expect(latest.lists.map(ids)).toEqual([['a', 'b']]);
    expect(latest.leaving).toEqual([]);
    expect(latest.entering).toEqual([]);
  });

  it('holds a row that left until the list says it has closed up', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    render([{ key: 'open', rows: [a, b] }]);
    render([{ key: 'open', rows: [b] }]);
    expect(latest.lists.map(ids)).toEqual([['a', 'b']]);
    expect(latest.leaving).toEqual(['a']);
    act(() => latest.onLeft({ id: 'a' }));
    expect(latest.lists.map(ids)).toEqual([['b']]);
    expect(latest.leaving).toEqual([]);
  });

  it('is not moved by the same rows in a new array', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    render([{ key: 'open', rows: [a, b] }]);
    const first = latest;
    render([{ key: 'open', rows: [a, b] }]);
    expect(latest).toBe(first);
  });

  it('never leaves a row stuck: one that comes back while leaving stays', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    render([{ key: 'open', rows: [a, b] }]);
    render([{ key: 'open', rows: [b] }]);
    render([{ key: 'open', rows: [{ id: 'a' }, b] }]);
    expect(latest.leaving).toEqual([]);
    // its closing ending late (or the fallback) changes nothing
    act(() => latest.onLeft({ id: 'a' }));
    act(() => vi.advanceTimersByTime(5000));
    expect(latest.lists.map(ids)).toEqual([['a', 'b']]);
  });

  it('drops a row that never reports (it was never drawn) after the longest a leave takes', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    render([{ key: 'open', rows: [a, b] }]);
    render([{ key: 'open', rows: [b] }]);
    act(() => vi.advanceTimersByTime(700));
    expect(latest.leaving).toEqual(['a']);
    act(() => vi.advanceTimersByTime(1000));
    expect(latest.leaving).toEqual([]);
    expect(latest.lists.map(ids)).toEqual([['b']]);
  });

  it('marks a new row as entering only while it opens', () => {
    const a = { id: 'a' };
    render([{ key: 'open', rows: [a] }]);
    render([{ key: 'open', rows: [{ id: 'new' }, a] }]);
    expect(latest.entering).toEqual(['new']);
    act(() => vi.advanceTimersByTime(400));
    expect(latest.entering).toEqual([]);
  });
});
