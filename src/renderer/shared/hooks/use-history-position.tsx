import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { WorkspaceId } from '@common/ids';
import { workspaceIdOfPage } from '@common/types';

/**
 * The part of the browser's Navigation API (`window.navigation`) the position is read from: the
 * window's history entries as Chromium holds them, the one shown, and an event when either
 * changes. TypeScript's DOM types don't include the API yet.
 */
export interface NavigationEntries {
  /** every entry of the window's history, oldest first; a URL is null only when hidden by a referrer policy */
  entries(): { url: string | null }[];
  currentEntry: { index: number } | null;
  addEventListener(type: 'currententrychange', listener: () => void): void;
  removeEventListener(type: 'currententrychange', listener: () => void): void;
}

/** The window's own Navigation API, for `AppWindow`. */
export function navigationOf(window: Window): NavigationEntries {
  return (window as unknown as { navigation: NavigationEntries }).navigation;
}

const NavigationContext = createContext<NavigationEntries | null>(null);

/**
 * Gives `useHistoryPosition` below it the history to read: `AppWindow` holds it around the router,
 * with the window's own (`navigationOf(window)`), and the routing tests with a fake one over
 * their memory history.
 */
export function HistoryPositionProvider({
  navigation,
  children,
}: {
  navigation: NavigationEntries;
  children: ReactNode;
}) {
  return <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>;
}

/**
 * The workspace a history entry shows: null for a page outside one (onboarding, Create
 * workspace), undefined when there is no such entry or its URL is hidden. The router keeps the
 * page in the URL's hash (hash history), and the page names its workspace.
 */
function workspaceOfEntry(
  entry: { url: string | null } | undefined,
): WorkspaceId | null | undefined {
  if (!entry?.url) return undefined;
  return workspaceIdOfPage(new URL(entry.url).hash.slice(1));
}

const CAN_GO_BACK = 1;
const CAN_GO_FORWARD = 2;

/** Which way the history can go from the entry shown, as flags (a snapshot React can compare). */
function positionOf(navigation: NavigationEntries | null, acrossWorkspaces: boolean): number {
  const index = navigation?.currentEntry?.index;
  if (!navigation || index === undefined) return 0;
  const entries = navigation.entries();
  const workspaceId = workspaceOfEntry(entries[index]);
  const counts = (entry: { url: string | null } | undefined) =>
    entry !== undefined &&
    (acrossWorkspaces || workspaceId == null || workspaceOfEntry(entry) === workspaceId);
  return (
    (counts(entries[index - 1]) ? CAN_GO_BACK : 0) |
    (counts(entries[index + 1]) ? CAN_GO_FORWARD : 0)
  );
}

/**
 * Whether the window's history has an entry before and after this one: the window bar's arrows,
 * and any other Back in the app. Use this rather than TanStack's `useCanGoBack` (experimental, and
 * with no forward counterpart). It asks the browser (the Navigation API) rather than counting
 * navigations itself: Chromium keeps 50 entries at most and drops the oldest, so a count of the
 * app's own drifts from the history it describes, and knows nothing from before a reload.
 *
 * On a page in a workspace, only an entry in the same workspace counts: Back and Forward stay within
 * the workspace shown, so they never switch (docs/renderer/routing.md, "Back and Forward"). Each
 * entry's URL names its workspace. `acrossWorkspaces` counts every entry, for a Back that means
 * to leave the workspace (a failed open's "Back to ‹name›"). Outside a `HistoryPositionProvider`
 * there is no history to go through.
 */
export function useHistoryPosition({ acrossWorkspaces = false } = {}): {
  canGoBack: boolean;
  canGoForward: boolean;
} {
  const navigation = useContext(NavigationContext);
  const subscribe = useCallback(
    (onChange: () => void) => {
      navigation?.addEventListener('currententrychange', onChange);
      return () => navigation?.removeEventListener('currententrychange', onChange);
    },
    [navigation],
  );
  const position = useSyncExternalStore(subscribe, () => positionOf(navigation, acrossWorkspaces));
  return {
    canGoBack: (position & CAN_GO_BACK) !== 0,
    canGoForward: (position & CAN_GO_FORWARD) !== 0,
  };
}
