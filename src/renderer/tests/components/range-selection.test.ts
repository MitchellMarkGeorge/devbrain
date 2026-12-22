import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement, useLayoutEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useRangeSelection, type RangeSelection } from '@renderer/components/lib/selection';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Selecting by hand (a row's checkbox, with Shift or not) and with keys (x, Shift+↓ ↑) mixed: each
// goes on from what the other selected, and no row Shift+↓ ↑ leaves behind keeps its old state.

const COLUMN = ['1', '2', '3', '4', '5', '6', '7', '8'];
const NEXT_COLUMN = ['a', 'b', 'c'];

let root: Root;
let range: RangeSelection;
let selected: ReadonlySet<string>;
let setSelected: (next: Set<string>) => void;
let focused: string | undefined;

function Probe() {
  const [state, setState] = useState<ReadonlySet<string>>(new Set());
  const selection = useRangeSelection([COLUMN, NEXT_COLUMN], state, setState);
  useLayoutEffect(() => {
    selected = state;
    setSelected = setState;
    range = selection;
  }, [state, selection]);
  return null;
}

beforeEach(() => {
  root = createRoot(document.createElement('div'));
  focused = undefined;
  act(() => root.render(createElement(Probe)));
});
afterEach(() => act(() => root.unmount()));

const shown = () => [...COLUMN, ...NEXT_COLUMN].filter((id) => selected.has(id)).join('');
// a click on a row's checkbox, or x on it: focus is on the row after
function tick(...ids: string[]) {
  for (const id of ids) {
    act(() => range.toggle(id));
    focused = id;
  }
}
function shiftTick(id: string) {
  act(() => range.toggle(id, true));
  focused = id;
}
// Shift+↓ or Shift+↑, `times` times: what is selected after each
function extend(by: 1 | -1, times = 1): string[] {
  return Array.from({ length: times }, () => {
    const ids = NEXT_COLUMN.includes(focused ?? '') ? NEXT_COLUMN : COLUMN;
    const at = focused === undefined ? -1 : ids.indexOf(focused);
    const to = ids[Math.max(0, Math.min(ids.length - 1, at + by))];
    act(() => range.extend(focused, to));
    focused = to;
    return shown();
  });
}
function focus(id: string) {
  act(() => range.reset());
  focused = id;
}

describe('extending the selection', () => {
  it('grows from the focused row, shrinks going back, and grows the other way past it', () => {
    focus('4');
    expect(extend(1, 2)).toEqual(['45', '456']);
    expect(extend(-1, 3)).toEqual(['45', '4', '34']);
  });

  it('unselects rows ticked by hand one by one, going back over them', () => {
    tick('2', '3', '4', '5');
    expect(extend(-1, 4)).toEqual(['234', '23', '2', '12']);
  });

  it('unselects them the other way too, when the top one was ticked last', () => {
    tick('5', '4', '3');
    expect(extend(1, 3)).toEqual(['45', '5', '56']);
  });

  it('unselects a range ticked with Shift', () => {
    tick('2');
    shiftTick('5');
    expect(extend(-1, 2)).toEqual(['234', '23']);
  });

  it('grows a block ticked by hand, then goes back through all of it', () => {
    tick('3', '4');
    expect(extend(1)).toEqual(['345']);
    expect(extend(-1, 3)).toEqual(['34', '3', '23']);
  });

  it('skips no ticked row it passed when going back', () => {
    tick('4');
    focus('1');
    expect(extend(1, 4)).toEqual(['124', '1234', '1234', '12345']);
    expect(extend(-1, 4)).toEqual(['1234', '123', '12', '1']);
  });

  it('leaves ticked rows it does not reach alone', () => {
    tick('8', '2', '3');
    expect(extend(1)).toEqual(['2348']);
    expect(extend(-1, 2)).toEqual(['238', '28']);
  });

  it('goes on unselecting from a row just unticked, and selects again going back', () => {
    tick('2', '3', '4', '5', '5');
    expect(shown()).toBe('234');
    expect(extend(-1, 2)).toEqual(['23', '2']);
    expect(extend(1, 2)).toEqual(['23', '234']);
  });

  it('selects from an unticked row once focus has moved', () => {
    tick('2', '3', '3');
    focus('3');
    expect(extend(1)).toEqual(['234']);
  });

  it('goes on from a selection changed in the middle of extending', () => {
    focus('1');
    extend(1, 3);
    act(() => setSelected(new Set()));
    expect(extend(1)).toEqual(['45']);
  });

  it('changes nothing at the end of the list', () => {
    tick('7', '8');
    expect(extend(1, 2)).toEqual(['78', '78']);
    expect(extend(-1)).toEqual(['7']);
    tick('8', '8');
    expect(extend(1)).toEqual(['7']);
  });

  it('gives Shift on a checkbox the row the keys reached last', () => {
    focus('1');
    extend(1);
    shiftTick('5');
    expect(shown()).toBe('12345');
  });

  it('keeps a range in its column', () => {
    tick('7', '8', 'a', 'b');
    expect(extend(-1)).toEqual(['78a']);
    shiftTick('6');
    expect(shown()).toBe('678a');
  });
});
