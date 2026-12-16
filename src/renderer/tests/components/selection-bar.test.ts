import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SelectionBar } from '@renderer/components/lists/SelectionBar';
import { MotionProvider } from '@renderer/components/lib/motion';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The selection bar rises in with `open`, and on closing keeps its last count on screen while it
// fades (Motion's AnimatePresence), inert, then unmounts.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (open: boolean, count: number) =>
  act(() =>
    root.render(
      createElement(
        MotionProvider,
        null,
        createElement(SelectionBar, { open, count, floating: false }),
      ),
    ),
  );
const bar = () => container.querySelector<HTMLElement>('[role="toolbar"]');

async function until(check: () => boolean, ms = 2000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
}

describe('SelectionBar', () => {
  it('draws nothing while closed', () => {
    render(false, 0);
    expect(bar()).toBeNull();
  });

  it('shows the count while open, and only the count changes', () => {
    render(true, 2);
    expect(bar()?.textContent).toContain('2 selected');
    render(true, 3);
    expect(bar()?.textContent).toContain('3 selected');
    expect(bar()?.inert).toBe(false);
  });

  it('leaves showing its last count, inert, then unmounts', async () => {
    render(true, 3);
    render(false, 0);
    expect(bar()?.textContent).toContain('3 selected');
    // inert, not aria-hidden: it gives up focus as it leaves
    expect(bar()?.inert).toBe(true);
    expect(bar()?.hasAttribute('aria-hidden')).toBe(false);
    await until(() => bar() === null);
  });

  it('comes back if reopened while leaving', async () => {
    render(true, 1);
    render(false, 0);
    render(true, 2);
    await until(() => bar()?.textContent?.includes('2 selected') === true);
    expect(bar()?.inert).toBe(false);
  });
});
