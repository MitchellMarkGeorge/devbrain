import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ListRow } from '@renderer/components/lists/ListRow';
import { useFocusOffLeavingRow } from '@renderer/components/lib/use-leaving';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A leaving row closes up in a CSS transition of its height, and reports once it has (`onLeft`,
// `useLeaving`). Where no transition will run it reports at once, so no row is ever left waiting.

let container: HTMLDivElement;
let root: Root;

// the tokens' stylesheet isn't loaded in a test: set the one duration `useLeaving` reads
const setMotion = (on: boolean) =>
  document.documentElement.style.setProperty('--duration-medium', on ? '200ms' : '0ms');

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.documentElement.style.removeProperty('--duration-medium');
});

const render = (leaving: boolean, onLeft: () => void) =>
  act(() => root.render(createElement(ListRow, { title: 'A note', leaving, onLeft })));
const row = () => container.querySelector<HTMLElement>('[role="row"]')!;
const endTransition = (propertyName: string) =>
  act(() => {
    const event = new Event('transitionend', { bubbles: true });
    Object.defineProperty(event, 'propertyName', { value: propertyName });
    row().dispatchEvent(event);
  });

describe('a leaving row', () => {
  it('reports once its height has closed, not when another property ends', () => {
    setMotion(true);
    const onLeft = vi.fn();
    render(false, onLeft);
    render(true, onLeft);
    expect(row().hasAttribute('data-leaving')).toBe(true);
    // out of reach, with `inert`: `aria-hidden` may not hide a row that holds focus
    expect(row().hasAttribute('inert')).toBe(true);
    expect(row().hasAttribute('aria-hidden')).toBe(false);
    expect(onLeft).not.toHaveBeenCalled();
    endTransition('opacity');
    expect(onLeft).not.toHaveBeenCalled();
    endTransition('height');
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it('that stops leaving (an undo) is a row again, and never reports', () => {
    setMotion(true);
    const onLeft = vi.fn();
    render(false, onLeft);
    render(true, onLeft);
    render(false, onLeft);
    expect(row().hasAttribute('data-leaving')).toBe(false);
    // the transition back to its height ending
    endTransition('height');
    expect(onLeft).not.toHaveBeenCalled();
  });

  it('reports at once with motion off: nothing waits', () => {
    setMotion(false);
    const onLeft = vi.fn();
    render(false, onLeft);
    render(true, onLeft);
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it('reports at once when drawn already leaving (scrolled back into view mid-way)', () => {
    setMotion(true);
    const onLeft = vi.fn();
    render(true, onLeft);
    expect(onLeft).toHaveBeenCalled();
  });
});

describe('a list whose focused row starts leaving', () => {
  const IDS = ['a', 'b', 'c'];
  function List({ leaving, current }: { leaving: string[]; current?: string }) {
    const rows = useRef(new Map<string, HTMLElement>());
    useFocusOffLeavingRow(leaving, IDS, rows, (id) => rows.current.get(id)?.focus(), current);
    return createElement(
      'div',
      null,
      IDS.map((id) =>
        createElement(
          'div',
          {
            key: id,
            id,
            tabIndex: -1,
            ref: (el: HTMLElement | null): void => {
              if (el) rows.current.set(id, el);
              else rows.current.delete(id);
            },
          },
          createElement('button', { id: `${id}-status` }),
        ),
      ),
    );
  }
  const draw = (leaving: string[], current?: string) =>
    act(() => root.render(createElement(List, { leaving, current })));
  const focused = () => document.activeElement?.id;

  it('moves focus from a control in the row to the next row that stays', () => {
    draw([]);
    document.getElementById('b-status')!.focus();
    draw(['b']);
    expect(focused()).toBe('c');
  });

  it('goes to the row before when none follows', () => {
    draw([]);
    document.getElementById('c')!.focus();
    draw(['b', 'c']);
    expect(focused()).toBe('a');
  });

  it('leaves focus alone when it is on a row that stays', () => {
    draw([]);
    document.getElementById('a')!.focus();
    draw(['b']);
    expect(focused()).toBe('a');
  });

  // a status picked with the pointer: focus is in the row's menu as the row starts to leave, and
  // the menu can't give it back to an inert row
  describe('while focus is in a popup opened from it', () => {
    let menu: HTMLElement;
    beforeEach(() => {
      vi.useFakeTimers();
      menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      menu.tabIndex = -1;
      document.body.append(menu);
    });
    afterEach(() => {
      menu.remove();
      vi.useRealTimers();
    });
    const closeMenu = () =>
      act(() => {
        menu.blur();
        vi.runAllTimers();
      });

    it('takes focus on to the next row once the popup lets go of it', () => {
      draw([], 'b');
      menu.focus();
      draw(['b'], 'b');
      expect(document.activeElement).toBe(menu);
      closeMenu();
      expect(focused()).toBe('c');
    });

    it('leaves focus alone when the leaving row is not the one focus was last on', () => {
      draw([], 'a');
      menu.focus();
      draw(['b'], 'a');
      closeMenu();
      expect(document.activeElement).toBe(document.body);
    });

    it('leaves focus alone when it went somewhere else', () => {
      const field = document.createElement('input');
      document.body.append(field);
      draw([], 'b');
      menu.focus();
      draw(['b'], 'b');
      act(() => {
        field.focus();
        vi.runAllTimers();
      });
      expect(document.activeElement).toBe(field);
      field.remove();
    });
  });

  it('takes focus that is nowhere when the row it was last on leaves', () => {
    draw([], 'b');
    (document.activeElement as HTMLElement | null)?.blur();
    draw(['b'], 'b');
    expect(focused()).toBe('c');
  });
});
