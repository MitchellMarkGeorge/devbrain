// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WorkspaceShell, useWorkspaceShell } from '@renderer/components/shell/WorkspaceShell';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The shell draws one sidebar and moves it between its column and the drawer, so what the sidebar
// keeps in its own state is the same docked, hidden and docked again. (Its scroll position
// survives the move too, by `Element.moveBefore`, which only a browser shows.)

let container: HTMLDivElement;
let root: Root;
let mounts = 0;

beforeEach(() => {
  vi.useFakeTimers();
  mounts = 0;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

/** A sidebar with state of its own, saying where the shell tells it it is. */
function Sidebar() {
  const [more, setMore] = useState(false);
  const { inDrawer } = useWorkspaceShell();
  useEffect(() => {
    mounts += 1;
  }, []);
  return createElement(
    'button',
    { 'data-testid': 'sidebar', 'data-in-drawer': inDrawer, onClick: () => setMore(true) },
    more ? 'all' : 'some',
  );
}

function draw(collapsed: boolean) {
  act(() => {
    root.render(
      createElement(WorkspaceShell, { sidebar: createElement(Sidebar), size: 'wide', collapsed }),
    );
  });
  // the column's slide, after which the sidebar moves into the drawer
  act(() => {
    vi.runAllTimers();
  });
}

const sidebars = () => container.querySelectorAll<HTMLElement>('[data-testid="sidebar"]');
const inDrawer = () => sidebars()[0].closest('[role="dialog"]') !== null;

describe('the shell’s sidebar', () => {
  it('is one sidebar, kept as it hides into the drawer and docks again', () => {
    draw(false);
    expect(sidebars()).toHaveLength(1);
    expect(inDrawer()).toBe(false);
    act(() => sidebars()[0].click());
    expect(sidebars()[0].textContent).toBe('all');

    draw(true);
    expect(sidebars()).toHaveLength(1);
    expect(inDrawer()).toBe(true);
    expect(sidebars()[0].dataset.inDrawer).toBe('true');
    expect(sidebars()[0].textContent).toBe('all');

    draw(false);
    expect(sidebars()).toHaveLength(1);
    expect(inDrawer()).toBe(false);
    expect(sidebars()[0].dataset.inDrawer).toBe('false');
    expect(sidebars()[0].textContent).toBe('all');
    expect(mounts).toBe(1);
  });
});
