// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  PinnedShellSizesContext,
  WorkspaceShell,
  pageSizeFor,
  pageWidthBeside,
  usePageSize,
  useWindowSize,
  windowSizeFor,
  type PinnedShellSizes,
  type WorkspaceShellProps,
} from '@renderer/components/shell/WorkspaceShell';
import { SIZE, SPACING } from '@renderer/styles/tokens';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The shell's sizes: the window's, from the shell's width, and the page's, from its panel's, each
// read by a hook and the page's also as `data-page-size` on the panel. Stories and tests pin them.

describe('the size ranges', () => {
  it('splits the window at breakpoint-medium and breakpoint-wide', () => {
    expect(windowSizeFor(SIZE['breakpoint-medium'] - 1)).toBe('compact');
    expect(windowSizeFor(SIZE['breakpoint-medium'])).toBe('medium');
    expect(windowSizeFor(SIZE['breakpoint-wide'] - 1)).toBe('medium');
    expect(windowSizeFor(SIZE['breakpoint-wide'])).toBe('wide');
  });

  it('splits the page at page-wide', () => {
    expect(pageSizeFor(SIZE['page-wide'] - 1)).toBe('narrow');
    expect(pageSizeFor(SIZE['page-wide'])).toBe('wide');
  });

  it('sizes the page by where its panel is heading: less the sheet’s column while one is docked', () => {
    const column = SIZE['sheet-width'] + SPACING['space-2'];
    expect(pageWidthBeside(1200, false)).toBe(1200);
    expect(pageWidthBeside(1200, true)).toBe(1200 - column);
    // wide alone, narrow the moment a sheet docks, though the panel has not moved yet
    expect(pageSizeFor(pageWidthBeside(1200, false))).toBe('wide');
    expect(pageSizeFor(pageWidthBeside(1200, true))).toBe('narrow');
    // a window wide enough keeps the rail beside a docked sheet
    expect(pageSizeFor(pageWidthBeside(SIZE['page-wide'] + column, true))).toBe('wide');
  });
});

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

function Sizes() {
  return createElement('p', { 'data-testid': 'sizes' }, `${useWindowSize()} ${usePageSize()}`);
}

function draw(props: Partial<WorkspaceShellProps>, pinned?: PinnedShellSizes) {
  const shell = createElement(WorkspaceShell, { sidebar: null, ...props }, createElement(Sizes));
  act(() =>
    root.render(
      pinned ? createElement(PinnedShellSizesContext.Provider, { value: pinned }, shell) : shell,
    ),
  );
}

const sizes = () => container.querySelector('[data-testid="sizes"]')?.textContent;
const panel = () => container.querySelector('main');

describe('WorkspaceShell', () => {
  it('gives the page its size, and marks the panel with it', () => {
    draw({ size: 'medium', pageSize: 'narrow' });
    expect(sizes()).toBe('medium narrow');
    expect(panel()?.dataset.pageSize).toBe('narrow');
    draw({ size: 'medium', pageSize: 'wide' });
    expect(sizes()).toBe('medium wide');
    expect(panel()?.dataset.pageSize).toBe('wide');
  });

  it('takes pinned sizes from above where it is given none', () => {
    draw({}, { size: 'compact', pageSize: 'narrow' });
    expect(sizes()).toBe('compact narrow');
    // its own props win
    draw({ pageSize: 'wide' }, { size: 'compact', pageSize: 'narrow' });
    expect(sizes()).toBe('compact wide');
  });

  it('reads wide outside a shell', () => {
    act(() => root.render(createElement(Sizes)));
    expect(sizes()).toBe('wide wide');
  });
});
