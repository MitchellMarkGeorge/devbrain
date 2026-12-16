// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement, type MouseEvent as ReactMouseEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@renderer/components/ui/ContextMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// An area over many items opens the menu on an item, and not at all on the space between them,
// where its `onContextMenu` calls `preventDefault`.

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

function draw() {
  act(() =>
    root.render(
      createElement(
        ContextMenu,
        null,
        createElement(
          ContextMenuTrigger,
          {
            render: createElement('div', { 'data-testid': 'region' }),
            onContextMenu: (event: ReactMouseEvent) => {
              if (!(event.target as Element).closest('[data-row]')) event.preventDefault();
            },
          },
          createElement('div', { 'data-row': '' }, 'Row'),
        ),
        createElement(ContextMenuContent, null, createElement(ContextMenuItem, null, 'Open')),
      ),
    ),
  );
}

const rightClick = (element: Element) =>
  act(() => {
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    );
  });

const menu = () => document.body.querySelector('[role="menu"]');

describe('ContextMenuTrigger', () => {
  it('opens the menu on an item', async () => {
    draw();
    rightClick(container.querySelector('[data-row]')!);
    await act(async () => {});
    expect(menu()).not.toBeNull();
  });

  it("doesn't open where its onContextMenu called preventDefault", async () => {
    draw();
    rightClick(container.querySelector('[data-testid="region"]')!);
    await act(async () => {});
    expect(menu()).toBeNull();
  });
});
