import { afterEach, describe, expect, it, vi } from 'vitest';
import { TaskStatus } from '@common/types';
import { defaultKeymap } from '@renderer/keyboard/default-keymap';
import { listCommands, type ListKeyTarget } from '@renderer/keyboard/list-commands';
import { SCOPE_ATTRIBUTE } from '@renderer/keyboard/scopes';
import { press, setUp } from './helpers';

// The list keys as the default keymap binds them, over a fake list in a `list` scope.

interface Row {
  id: string;
}

function fakeList(selected: Row[] = []) {
  const calls: string[] = [];
  const target: ListKeyTarget<Row> = {
    focusedItem: () => ({ id: 'focused' }),
    selectedItems: () => selected,
    moveFocus: (by) => calls.push(`move ${by}`),
    focusFirst: () => calls.push('first'),
    focusLast: () => calls.push('last'),
    toggleSelected: () => calls.push('toggle'),
    extendSelection: (by) => calls.push(`extend ${by}`),
    selectAll: () => calls.push('all'),
    clearSelection: () => calls.push('clear'),
    openStatusMenu: () => calls.push('menu'),
  };
  return { target, calls };
}

let cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup.forEach((fn) => fn());
  cleanup = [];
  document.body.innerHTML = '';
});

// a focused row inside a list scope
function focusedRow() {
  const scope = document.createElement('div');
  scope.setAttribute(SCOPE_ATTRIBUTE, 'list');
  const row = document.createElement('div');
  row.tabIndex = 0;
  scope.appendChild(row);
  document.body.appendChild(scope);
  row.focus();
  return row;
}

function mount(selected: Row[] = [], actions: Parameters<typeof listCommands<Row>>[1] = {}) {
  const list = fakeList(selected);
  const { registry, detach, undoStack } = setUp(defaultKeymap);
  cleanup.push(detach, registry.register(listCommands({ current: list.target }, actions)));
  return { ...list, row: focusedRow(), undoStack };
}

describe('list keys', () => {
  it('move focus, select and open the status menu', () => {
    const { row, calls } = mount();
    press(row, 'ArrowDown');
    press(row, 'ArrowUp');
    press(row, 'Home');
    press(row, 'End');
    press(row, 'x');
    press(row, 's');
    expect(calls).toEqual(['move 1', 'move -1', 'first', 'last', 'toggle', 'menu']);
  });

  it('clear the selection with Esc only while something is selected', () => {
    expect(mount().calls).toEqual([]);
    const empty = mount();
    press(empty.row, 'Escape');
    expect(empty.calls).toEqual([]);
    const some = mount([{ id: 'a' }]);
    press(some.row, 'Escape');
    expect(some.calls).toEqual(['clear']);
  });

  it('act on the selection, or the focused row', () => {
    const setStatus = vi.fn();
    const toggleFavorite = vi.fn();
    const open = vi.fn();
    const one = mount([], { setStatus, toggleFavorite, open });
    press(one.row, '2');
    press(one.row, 'f');
    press(one.row, 'Enter');
    expect(setStatus).toHaveBeenCalledWith([{ id: 'focused' }], TaskStatus.IN_PROGRESS);
    expect(toggleFavorite).toHaveBeenCalledWith([{ id: 'focused' }]);
    expect(open).toHaveBeenCalledWith({ id: 'focused' });

    cleanup.forEach((fn) => fn());
    cleanup = [];
    const many = mount([{ id: 'a' }, { id: 'b' }], { setStatus });
    press(many.row, '3');
    expect(setStatus).toHaveBeenLastCalledWith([{ id: 'a' }, { id: 'b' }], TaskStatus.COMPLETED);
  });

  it('move to trash with ⌘⌫, putting what it returns on the undo stack', async () => {
    const undo = vi.fn();
    const trash = vi.fn(() => ({ label: 'Moved', undo }));
    const { row, undoStack } = mount([], { trash });
    press(row, 'Backspace', { meta: true });
    await vi.waitFor(() => expect(undoStack.size).toBe(1));
    expect(trash).toHaveBeenCalledWith([{ id: 'focused' }]);
  });

  it('leave keys whose action the page has not given to the page', () => {
    const { row } = mount();
    const event = press(row, 'f');
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('→ and ←', () => {
  it('show and hide the focused row’s subtasks, and go through on a row with none', () => {
    const setSubtasksShown = vi.fn();
    const parent = mount([], { setSubtasksShown, hasSubtasks: () => true });
    press(parent.row, 'ArrowRight');
    press(parent.row, 'ArrowLeft');
    expect(setSubtasksShown.mock.calls).toEqual([
      [{ id: 'focused' }, true],
      [{ id: 'focused' }, false],
    ]);
    cleanup.forEach((fn) => fn());
    cleanup = [];
    document.body.innerHTML = '';

    const leaf = mount([], { setSubtasksShown, hasSubtasks: () => false });
    expect(press(leaf.row, 'ArrowRight').defaultPrevented).toBe(false);
    expect(setSubtasksShown).toHaveBeenCalledTimes(2);
  });
});

describe('list keys from an ambient list', () => {
  // the page's list, ambient, with focus outside every key scope: on the sidebar's link
  function mountAmbient(
    selected: Row[] = [],
    actions: Parameters<typeof listCommands<Row>>[1] = {},
  ) {
    const list = fakeList(selected);
    const { registry, detach } = setUp(defaultKeymap);
    const scope = document.createElement('div');
    scope.setAttribute(SCOPE_ATTRIBUTE, 'list');
    scope.setAttribute('data-key-ambient', '');
    document.body.appendChild(scope);
    cleanup.push(
      detach,
      registry.register(listCommands({ current: list.target }, actions), {
        element: () => scope,
      }),
    );
    const link = document.createElement('a');
    link.href = '#';
    document.body.appendChild(link);
    link.focus();
    return { ...list, link };
  }

  it('move focus into the list with ↓ ↑ Home End', () => {
    const { link, calls } = mountAmbient();
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
      expect(press(link, key).defaultPrevented).toBe(true);
    }
    expect(calls).toEqual(['move 1', 'move -1', 'first', 'last']);
  });

  it('leave arrows to a widget that moves focus with them, such as a menu', () => {
    const { calls } = mountAmbient();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.appendChild(item);
    document.body.appendChild(menu);
    item.focus();
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
      expect(press(item, key).defaultPrevented).toBe(false);
    }
    expect(calls).toEqual([]);
  });

  it('leave ↵, x, s and Esc to what has focus, as no row has it', () => {
    const open = vi.fn();
    const { link, calls } = mountAmbient([{ id: 'a' }], { open });
    for (const key of ['Enter', 'x', 's', 'Escape']) {
      expect(press(link, key).defaultPrevented).toBe(false);
    }
    expect(calls).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });

  it('act on the selection alone, and do nothing without one', () => {
    const setStatus = vi.fn();
    const toggleFavorite = vi.fn();
    const trash = vi.fn();
    const none = mountAmbient([], { setStatus, toggleFavorite, trash });
    expect(press(none.link, '2').defaultPrevented).toBe(false);
    press(none.link, 'f');
    press(none.link, 'Backspace', { meta: true });
    expect([setStatus, toggleFavorite, trash].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
    cleanup.forEach((fn) => fn());
    cleanup = [];
    document.body.innerHTML = '';

    const some = mountAmbient([{ id: 'a' }], { setStatus, toggleFavorite, trash });
    press(some.link, '2');
    press(some.link, 'f');
    press(some.link, 'Backspace', { meta: true });
    expect(setStatus).toHaveBeenCalledWith([{ id: 'a' }], TaskStatus.IN_PROGRESS);
    expect(toggleFavorite).toHaveBeenCalledWith([{ id: 'a' }]);
    expect(trash).toHaveBeenCalledWith([{ id: 'a' }]);
  });
});

describe('selecting with the keys', () => {
  it('extends the selection with Shift+↓ ↑, selects all with ⌘A, and moves with j k', () => {
    const { row, calls } = mount();
    press(row, 'ArrowDown', { shift: true });
    press(row, 'ArrowUp', { shift: true });
    press(row, 'a', { meta: true });
    press(row, 'j');
    press(row, 'k');
    // and Shift+j k, as Shift+↓ ↑
    press(row, 'J', { shift: true });
    press(row, 'K', { shift: true });
    expect(calls).toEqual([
      'extend 1',
      'extend -1',
      'all',
      'move 1',
      'move -1',
      'extend 1',
      'extend -1',
    ]);
  });

  it('opens with o as with ↵', () => {
    const open = vi.fn();
    const { row } = mount([], { open });
    press(row, 'o');
    expect(open).toHaveBeenCalledWith({ id: 'focused' });
  });
});

describe('a list’s pickers', () => {
  it('registers the keys of the pickers it has alone', () => {
    const opened: string[] = [];
    const { row } = mount([{ id: 'a' }], {
      openPicker: (picker) => opened.push(picker),
      pickers: ['project'],
    });
    press(row, 's');
    press(row, 'd');
    press(row, 'm');
    expect(opened).toEqual(['project']);
  });
});
