import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { TimeBlockId } from '@common/ids';
import { TaskRow } from '@renderer/components/lists/TaskRow';
import { TooltipProvider } from '@renderer/components/ui/Tooltip';
import {
  PillHoverCardsProvider,
  type PillHoverCardsProviderProps,
} from '@renderer/components/entities/EntityHoverCard/PillHoverCards';
import {
  sampleNoteLink,
  sampleParent,
  sampleProject,
  sampleTask,
} from '@renderer/components/lists/TaskRow/fixtures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A task row is one Tab stop: its pills and glyph buttons are out of the Tab order (the row's own
// keys reach what they do), so Tab leaves the list rather than walking every pill drawn.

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

const start = new Date(2026, 5, 22, 10);
const task = sampleTask({
  title: 'Implement PKCE flow',
  project: sampleProject('Auth Overhaul'),
  parentTask: sampleParent('Ship auth'),
  link: sampleNoteLink('PKCE design notes'),
  subtaskProgress: { completed: 1, total: 2 },
  scheduled: {
    id: 'tbk_1' as TimeBlockId,
    startAt: start,
    endAt: new Date(start.getTime() + 3_600_000),
    more: 0,
  },
});

const row = (onOpenEntity?: () => void) =>
  createElement(TaskRow, {
    task,
    onOpenEntity,
    onStatusChange: () => {},
    onPriorityChange: () => {},
  });

// the elements in the row that Tab stops on, the row itself included
const tabStops = () =>
  [...container.querySelectorAll<HTMLElement>('[role="row"], [role="row"] *')].filter(
    (element) =>
      element.tabIndex >= 0 &&
      (element.matches('button, a[href], input, [tabindex]') || element.isContentEditable),
  );

describe('TaskRow Tab stops', () => {
  it('are the row alone, with its pills drawn', () => {
    act(() => root.render(row(() => {})));
    expect(container.querySelector('[data-scheduled]')).not.toBeNull();
    expect(container.textContent).toContain('Auth Overhaul');
    expect(container.textContent).toContain('PKCE design notes');
    expect(tabStops()).toEqual([container.querySelector('[role="row"]')]);
  });

  it("are the row alone with the pills' hover cards around them", () => {
    act(() =>
      root.render(
        createElement(
          PillHoverCardsProvider,
          { renderCard: () => null } as unknown as PillHoverCardsProviderProps,
          row(() => {}),
        ),
      ),
    );
    expect(tabStops()).toEqual([container.querySelector('[role="row"]')]);
  });
});

describe('TaskRow glyph tooltips', () => {
  it('name the status and priority with the keys that open their menus, and still open them', async () => {
    act(() =>
      root.render(
        createElement(
          TooltipProvider,
          { delay: 0 },
          createElement(TaskRow, {
            task,
            onStatusChange: () => {},
            onPriorityChange: () => {},
            menuKeys: { status: 'S', priority: 'P' },
          }),
        ),
      ),
    );
    // the tooltip's text, once the button is pointed at, outside the row
    const tip = async (button: Element) => {
      act(() => {
        button.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
        button.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        button.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
        button.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      });
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      const text = [...document.body.children]
        .filter((element) => element !== container)
        .map((element) => element.textContent)
        .join('');
      act(() => {
        button.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
        button.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      });
      await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
      return text;
    };
    const status = container.querySelector('button[aria-label^="Status:"]')!;
    const priority = container.querySelector('button[aria-label^="Priority:"]')!;
    expect(await tip(status)).toBe('StatusS');
    expect(await tip(priority)).toBe('PriorityP');
    act(() => (priority as HTMLElement).click());
    expect(document.querySelector('[role="menu"][aria-label="Priority"]')).not.toBeNull();
  });
});
