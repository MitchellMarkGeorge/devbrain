// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ContextMenuItem, ItemContextMenu } from '@renderer/components/ui/ContextMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Each item of a list is its own trigger: a right-click on a row opens that row's menu, and one on
// the space around the rows opens none.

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

function draw(rows: { name: string; menu: boolean }[]) {
  act(() =>
    root.render(
      createElement(
        'div',
        { 'data-testid': 'list', style: { height: 400 } },
        rows.map(({ name, menu }) =>
          createElement(ItemContextMenu, {
            key: name,
            render: createElement('div', { 'data-row': name }, name),
            menu: menu ? createElement(ContextMenuItem, null, `Open ${name}`) : undefined,
          }),
        ),
      ),
    ),
  );
}

async function rightClick(element: Element) {
  act(() => {
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    );
  });
  await act(async () => {});
}

const menu = () => document.body.querySelector('[role="menu"]');
const row = (name: string) => container.querySelector(`[data-row="${name}"]`)!;

describe('ItemContextMenu', () => {
  it("opens the right-clicked item's own menu", async () => {
    draw([
      { name: 'First', menu: true },
      { name: 'Second', menu: true },
    ]);
    await rightClick(row('Second'));
    const items = [...menu()!.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
    expect(items).toEqual(['Open Second']);
  });

  // the rows and cards draw their hover on `data-popup-open` too, so the item the menu acts on stays
  // marked while the menu, opened under the pointer, takes the hover from it
  it('marks the right-clicked item, and only it, while its menu is open', async () => {
    draw([
      { name: 'First', menu: true },
      { name: 'Second', menu: true },
    ]);
    await rightClick(row('Second'));
    expect(row('Second').hasAttribute('data-popup-open')).toBe(true);
    expect(row('First').hasAttribute('data-popup-open')).toBe(false);
  });

  it('opens nothing on the space around the items', async () => {
    draw([{ name: 'First', menu: true }]);
    await rightClick(container.querySelector('[data-testid="list"]')!);
    expect(menu()).toBeNull();
  });

  it('draws an item with no menu as it is', async () => {
    draw([{ name: 'First', menu: false }]);
    expect(row('First').parentElement?.dataset.testid).toBe('list');
    await rightClick(row('First'));
    expect(menu()).toBeNull();
  });
});
