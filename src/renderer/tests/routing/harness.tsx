import { createRoot, type Root } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { expect, vi } from 'vitest';
import type { InitialLoadContext } from '@common/ipc/types';
import { WindowFrameProvider, type Platform } from '@renderer/components/lib/platform';
import { PinnedShellSizesContext, type PageSize, type WindowSize } from '@renderer/components';
import {
  events,
  ipc,
  nameWorkspaceOfCalls,
  queryClient,
  queryInvalidator,
  trpc,
} from '@renderer/ipc';
import { seedQueryCache } from '@renderer/ipc/initial-load-context';
import { createAppRouter, followOutsideChanges, type AppRouter } from '@renderer/app/router';
import { workspaceOfCalls } from '@renderer/app/workspace-route';
import { AppWindow } from '@renderer/app/AppWindow';
import type { FakeMain } from './fake-main';
import { fakeNavigation } from './fake-navigation';

// The app as main.tsx starts it, over a fake main (fake-main.ts) and memory history: the real
// route tree, IPC client, query cache and invalidator. The window's first URL is the one main
// would give it.

export interface StartOptions {
  /** the window's first URL (its hash) */
  url: string;
  /** the pages the window showed before it, oldest first: its history after a reload; none by default */
  earlier?: string[];
  /** what the preload read; the fake main's own by default, null for none */
  initialLoadContext?: InitialLoadContext | null;
  /** the splash's minimum; 0 by default, so tests don't wait for it */
  splashMinimumMs?: number;
  /** the window's platform, macOS by default */
  platform?: Platform;
  /**
   * The page's size, pinned in the shell; measured by default, which every box answers 1024 wide
   * (below), so `wide`
   */
  pageSize?: PageSize;
  /**
   * The window's size, pinned in the shell; measured by default, which makes it `compact` (a
   * sheet floats over the page). `wide` docks a sheet beside the page.
   */
  windowSize?: WindowSize;
}

export interface App {
  router: AppRouter;
  container: HTMLElement;
  /** the window's current path, with search */
  path(): string;
  text(): string;
  stop(): void;
}

// the tests wait for the page rather than wrapping updates in act()
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

// happy-dom lays nothing out, so every box measures 0×0 and a virtualized list (TaskList, a
// board column) draws no rows. Every element measures as a 1024×768 window instead: the lists
// draw the rows in view, the window is compact, as it was at 0 wide, and the page is wide
// (`startApp`'s `pageSize` pins it).
const WINDOW = { x: 0, y: 0, top: 0, left: 0, width: 1024, height: 768, right: 1024, bottom: 768 };
for (const prototype of [Element.prototype, HTMLElement.prototype]) {
  prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { ...WINDOW, toJSON: () => WINDOW } as DOMRect;
  };
}
for (const [name, value] of [
  ['offsetWidth', WINDOW.width],
  ['offsetHeight', WINDOW.height],
  ['clientWidth', WINDOW.width],
  ['clientHeight', WINDOW.height],
] as const) {
  Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
}

let mounted: (() => void)[] = [];

export function startApp(main: FakeMain, options: StartOptions): App {
  const initialLoadContext =
    options.initialLoadContext === undefined
      ? main.initialLoadContext()
      : options.initialLoadContext;
  window.ipcBridge = main.bridge(initialLoadContext);
  queryClient.clear();
  seedQueryCache(queryClient, initialLoadContext);
  const stopInvalidator = queryInvalidator.listen(events);

  const pages = [...(options.earlier ?? []), options.url];
  const history = createMemoryHistory({ initialEntries: [...pages] });
  // the window's history as the browser would hold it, which the window bar's arrows read
  Object.defineProperty(window, 'navigation', {
    configurable: true,
    value: fakeNavigation(history, pages),
  });
  const router = createAppRouter({
    history,
    context: {
      queryClient,
      trpc,
      ipc,
      splashMinimumMs: options.splashMinimumMs ?? 0,
    },
  });
  nameWorkspaceOfCalls(() => workspaceOfCalls(router));
  const stopFollowing = followOutsideChanges(router, events);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  // no act(): the router and React Query update the page on their own schedule, and the tests
  // wait for what they expect to see (eventually)
  {
    root.render(
      <QueryClientProvider client={queryClient}>
        <WindowFrameProvider value={{ platform: options.platform ?? 'macos', controls: 'system' }}>
          <PinnedShellSizesContext.Provider
            value={{ pageSize: options.pageSize, size: options.windowSize }}
          >
            <AppWindow
              router={router}
              devBrainAvailable={initialLoadContext?.devBrainAvailable ?? true}
            />
          </PinnedShellSizesContext.Provider>
        </WindowFrameProvider>
      </QueryClientProvider>,
    );
  }

  const stop = () => {
    root.unmount();
    container.remove();
    stopInvalidator();
    stopFollowing();
    nameWorkspaceOfCalls(() => null);
    delete window.ipcBridge;
    delete (window as { navigation?: unknown }).navigation;
  };
  mounted.push(stop);
  return {
    router,
    container,
    path: () => router.state.location.href,
    text: () => container.textContent ?? '',
    stop,
  };
}

/** Unmounts every app a test started. */
export function stopApps(): void {
  for (const stop of mounted) stop();
  mounted = [];
}

/** Waits for `assertion` to hold, as the app settles. */
export function eventually(assertion: () => void, timeout = 3000): Promise<void> {
  return vi.waitFor(assertion, { timeout, interval: 5 });
}

/** The splash, when it is on screen. */
export function splashOf(container: HTMLElement): HTMLElement | null {
  return container.querySelector('[data-testid="splash"]');
}

/** The text a user sees: what isn't inside an element React has hidden (`display: none`). */
export function visibleText(element: Element): string {
  if (element instanceof HTMLElement && element.style.display === 'none') return '';
  return [...element.childNodes]
    .map((node) =>
      node instanceof Element ? visibleText(node) : node.nodeType === 3 ? node.textContent : '',
    )
    .join('');
}

/**
 * Watches the window for text: records, in order, each time a node with any of `texts` is added,
 * and when the splash appears and goes. For "never drawn" checks.
 */
export function watchDom(container: HTMLElement, texts: string[]) {
  const log: { at: number; what: string }[] = [];
  const check = (node: Node) => {
    if (!(node instanceof HTMLElement || node instanceof Text)) return;
    if (node instanceof HTMLElement) {
      if (node.matches('[data-testid="splash"]') || node.querySelector('[data-testid="splash"]'))
        log.push({ at: Date.now(), what: 'splash+' });
    }
    const content = node.textContent ?? '';
    for (const text of texts) if (content.includes(text)) log.push({ at: Date.now(), what: text });
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach(check);
      record.removedNodes.forEach((node) => {
        if (
          node instanceof HTMLElement &&
          (node.matches('[data-testid="splash"]') || node.querySelector('[data-testid="splash"]'))
        )
          log.push({ at: Date.now(), what: 'splash-' });
      });
    }
  });
  observer.observe(container, { childList: true, subtree: true, characterData: true });
  return {
    log,
    /** what was recorded after the first entry for `what` */
    after: (what: string) => log.slice(log.findIndex((entry) => entry.what === what) + 1),
    stop: () => observer.disconnect(),
    flush: () => {
      for (const record of observer.takeRecords()) record.addedNodes.forEach(check);
    },
  };
}

/**
 * The log shows the splash first, and `page` drawn only once the splash has gone for good (the
 * first load hands the splash from the root's pending view to the root itself, so it can be
 * added twice).
 */
export function expectSplashThenPage(log: { what: string }[], page: string): void {
  const whats = log.map((entry) => entry.what);
  expect(whats[0]).toBe('splash+');
  const lastSplash = whats.lastIndexOf('splash-');
  expect(lastSplash).toBeGreaterThan(0);
  expect(whats.indexOf(page)).toBeGreaterThan(lastSplash);
  expect(whats.slice(lastSplash).filter((what) => what === 'splash+')).toEqual([]);
}

/** Clicks an element as a user would, in act. */
/** A right-click on `element`, as a context menu trigger hears it. */
export function rightClick(element: Element | null): void {
  if (!element) throw new Error('Nothing to right-click');
  element.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
  );
}

/** The menu item named `name`, once the open menu shows it. */
export async function menuItem(name: string): Promise<HTMLElement> {
  let item: HTMLElement | null = null;
  await eventually(() => {
    item = byText(document.body, '[role="menuitem"]', name);
    expect(item).not.toBeNull();
  });
  return item!;
}

export function click(element: Element | null): void {
  if (!element) throw new Error('Nothing to click');
  element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  element.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
  element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

/** The first element matching `selector` whose text includes `text`. */
export function byText(root: ParentNode, selector: string, text: string): HTMLElement | null {
  return (
    [...root.querySelectorAll<HTMLElement>(selector)].find((element) =>
      (element.textContent ?? '').includes(text),
    ) ?? null
  );
}

/** A list toolbar's Filter button, at its end beside Display. */
export function filterButton(root: ParentNode): HTMLElement | null {
  return root.querySelector<HTMLElement>('button[aria-label="Filter"]');
}

/** How many filters a list toolbar shows as set: its chips, hidden ones included. */
export function filterCount(root: ParentNode): number {
  return root.querySelectorAll('[data-chip]').length;
}
