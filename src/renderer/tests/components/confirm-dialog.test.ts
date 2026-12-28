import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ConfirmDialog } from '@renderer/components';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A confirmation's tone: a primary one (an action that loses nothing) opens on its action and takes
// Enter; a destructive one opens on Cancel and never fires from Enter.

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

async function open(tone: 'primary' | 'destructive', onConfirm: () => void) {
  await act(async () => {
    root.render(
      createElement(ConfirmDialog, {
        open: true,
        title: 'Restore as a local copy?',
        description: 'Restored, it becomes a local copy.',
        actionLabel: 'Restore',
        tone,
        onConfirm,
      }),
    );
  });
  // Base UI moves focus once the popup is drawn
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

const popup = () => document.querySelector<HTMLElement>('[role="alertdialog"]')!;
const button = (name: string) =>
  [...popup().querySelectorAll('button')].find((b) => b.textContent?.startsWith(name))!;
const enter = (target: Element) =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });

describe('ConfirmDialog', () => {
  it('focuses a primary action, with Enter as its key and no hint drawn, and Enter on the dialog confirms it', async () => {
    const onConfirm = vi.fn();
    await open('primary', onConfirm);
    const action = button('Restore');
    expect(action.textContent).toBe('Restore');
    expect(action.getAttribute('aria-keyshortcuts')).toBe('Enter');
    expect(document.activeElement).toBe(action);
    // on the focused action itself: pressed once, as the app's key handling may swallow the
    // button's own Enter
    await enter(action);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('confirms a primary one with Enter on the dialog, outside its buttons', async () => {
    const onConfirm = vi.fn();
    await open('primary', onConfirm);
    await enter(popup());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('opens a destructive one on Cancel, and Enter on the dialog confirms nothing', async () => {
    const onConfirm = vi.fn();
    await open('destructive', onConfirm);
    expect(button('Restore').textContent).not.toContain('↵');
    expect(document.activeElement).not.toBe(button('Restore'));
    await enter(popup());
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
