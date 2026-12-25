import { afterEach, describe, expect, it, vi } from 'vitest';
import { TaskStatus } from '@common/types';
import { boardCommands, type BoardKeyTarget } from '@renderer/keyboard/board-commands';
import { defaultKeymap } from '@renderer/keyboard/default-keymap';
import { AMBIENT_ATTRIBUTE, SCOPE_ATTRIBUTE } from '@renderer/keyboard/scopes';
import { press, setUp } from './helpers';

// The board keys as the default keymap binds them, over a fake board in an ambient `board` scope.

interface Card {
  id: string;
}

let cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup.forEach((fn) => fn());
  cleanup = [];
  document.body.innerHTML = '';
});

function mount(actions: Parameters<typeof boardCommands<Card>>[1] = {}) {
  const calls: string[] = [];
  let dragging = false;
  const target: BoardKeyTarget<Card> = {
    focusedItem: () => ({ id: 'focused' }),
    move: (columns, cards) => calls.push(`move ${columns} ${cards}`),
    focusFirst: () => calls.push('first'),
    focusLast: () => calls.push('last'),
    dragging: () => dragging,
    extendSelection: (by) => calls.push(`extend ${by}`),
    selectAll: () => calls.push('all'),
  };
  const { registry, detach } = setUp(defaultKeymap);
  const scope = document.createElement('div');
  scope.setAttribute(SCOPE_ATTRIBUTE, 'board');
  scope.setAttribute(AMBIENT_ATTRIBUTE, '');
  const card = document.createElement('div');
  card.tabIndex = 0;
  scope.appendChild(card);
  document.body.appendChild(scope);
  cleanup.push(
    detach,
    registry.register(boardCommands({ current: target }, actions), { element: () => scope }),
  );
  card.focus();
  return {
    calls,
    card,
    pickUp: () => {
      dragging = true;
    },
  };
}

describe('board keys', () => {
  it('move through a column with ↓ ↑ Home End and across columns with → ←', () => {
    const { card, calls } = mount();
    for (const key of ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      press(card, key);
    }
    expect(calls).toEqual(['move 0 1', 'move 0 -1', 'move 1 0', 'move -1 0', 'first', 'last']);
  });

  it('extend the selection with Shift+↓ ↑ and Shift+j k, and select all with ⌘A, as a list', () => {
    const { card, calls } = mount();
    press(card, 'ArrowDown', { shift: true });
    press(card, 'ArrowUp', { shift: true });
    press(card, 'J', { shift: true });
    press(card, 'K', { shift: true });
    press(card, 'a', { meta: true });
    expect(calls).toEqual(['extend 1', 'extend -1', 'extend 1', 'extend -1', 'all']);
  });

  it('open, set the status of, favorite and trash the focused card', () => {
    const open = vi.fn();
    const setStatus = vi.fn();
    const toggleFavorite = vi.fn();
    const trash = vi.fn();
    const { card } = mount({ open, setStatus, toggleFavorite, trash });
    press(card, 'Enter');
    press(card, '3');
    press(card, 'f');
    press(card, 'Backspace', { meta: true });
    expect(open).toHaveBeenCalledWith({ id: 'focused' });
    expect(setStatus).toHaveBeenCalledWith([{ id: 'focused' }], TaskStatus.COMPLETED);
    expect(toggleFavorite).toHaveBeenCalledWith([{ id: 'focused' }]);
    expect(trash).toHaveBeenCalledWith([{ id: 'focused' }]);
  });

  it('step aside while a card is picked up, so dnd-kit has the keys', () => {
    const open = vi.fn();
    const { card, calls, pickUp } = mount({ open });
    pickUp();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'Enter', 'Home']) {
      expect(press(card, key).defaultPrevented).toBe(false);
    }
    expect(calls).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });

  it("move onto the board from outside it, but leave the card keys and a menu's arrows", () => {
    const open = vi.fn();
    const setStatus = vi.fn();
    const { calls } = mount({ open, setStatus });
    const link = document.createElement('a');
    link.href = '#';
    document.body.appendChild(link);
    link.focus();
    press(link, 'ArrowDown');
    press(link, 'ArrowRight');
    expect(calls).toEqual(['move 0 1', 'move 1 0']);
    expect(press(link, 'Enter').defaultPrevented).toBe(false);
    expect(press(link, '2').defaultPrevented).toBe(false);
    expect([open.mock.calls.length, setStatus.mock.calls.length]).toEqual([0, 0]);

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.appendChild(item);
    document.body.appendChild(menu);
    item.focus();
    expect(press(item, 'ArrowDown').defaultPrevented).toBe(false);
    expect(calls).toHaveLength(2);
  });
});
