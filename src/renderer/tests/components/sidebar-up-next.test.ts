import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SidebarFooter, SidebarUpNext } from '@renderer/components/shell/Sidebar';
import { MotionProvider } from '@renderer/components/lib/motion';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The sidebar's meeting card rises in as it is passed to the footer, and on going sinks away
// (Motion's AnimatePresence), inert so Join can't be pressed, then unmounts.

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

const render = (meeting: string | null) =>
  act(() =>
    root.render(
      createElement(
        MotionProvider,
        null,
        createElement(SidebarFooter, {
          card: meeting
            ? createElement(SidebarUpNext, {
                key: meeting,
                title: meeting,
                when: 'in 8m · 9:30 AM',
                color: 'green',
              })
            : null,
        }),
      ),
    ),
  );
const card = () =>
  [...container.querySelectorAll<HTMLElement>('div')].find((div) =>
    div.querySelector(':scope > button')?.textContent?.startsWith('Daily standup'),
  ) ?? null;

async function until(check: () => boolean, ms = 2000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
}

describe('SidebarUpNext', () => {
  it('shows while passed, and can be pressed', () => {
    render('Daily standup');
    expect(card()?.textContent).toContain('in 8m · 9:30 AM');
    expect(card()?.inert).toBe(false);
  });

  it('sinks away inert as it goes, then unmounts', async () => {
    render('Daily standup');
    render(null);
    // still drawn as it leaves, but out of reach: its Join can't be pressed
    expect(card()).not.toBeNull();
    expect(card()?.inert).toBe(true);
    await until(() => card() === null);
  });
});
