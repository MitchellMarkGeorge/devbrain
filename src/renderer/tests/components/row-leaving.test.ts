import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ListRow } from '@renderer/components/lists/ListRow';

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
    expect(row().getAttribute('aria-hidden')).toBe('true');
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
