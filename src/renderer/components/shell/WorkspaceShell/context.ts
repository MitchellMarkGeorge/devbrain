import { createContext, useContext } from 'react';

/**
 * The window's size range (README "Sizes"): `compact` below `breakpoint-medium` (1080px),
 * `medium` below `breakpoint-wide` (1280px), `wide` from there up.
 */
export type WindowSize = 'compact' | 'medium' | 'wide';

/**
 * The page's size range (README "Sizes"): the width of the page's panel, which is narrower while
 * the sidebar is docked or a sheet is docked beside it. `narrow` below `page-wide` (940px),
 * `wide` from there up. A page lays itself out by it (`usePageSize()`, or
 * `[data-page-size='wide']` in CSS), never by the window's size.
 */
export type PageSize = 'narrow' | 'wide';

export interface WorkspaceShellContextValue {
  /** rendered inside a `WorkspaceShell` */
  inShell: boolean;
  /** the window's size: for the window's chrome (the sidebar's drawer, a docked or floating sheet) */
  size: WindowSize;
  /** the page panel's size: for a page's layout (`usePageSize()`) */
  pageSize: PageSize;
  /**
   * The sidebar is hidden (the user collapsed it, or the window is compact): its column has slid
   * shut, the page's card spans the window under the title bar, and the sidebar opens as a drawer
   * over the page.
   */
  sidebarHidden: boolean;
  /** this subtree is the sidebar drawer */
  inDrawer: boolean;
  drawerOpen: boolean;
  /** the drawer was opened by pointing at the toggle or the window's left edge, and not yet pinned */
  peeking: boolean;
  /**
   * The sidebar toggle (and ⌘\): hides the docked sidebar; while hidden, docks it where the window
   * is wide enough, and otherwise opens (or pins) the drawer, or closes a pinned one.
   */
  toggleSidebar: () => void;
  closeDrawer: () => void;
  /** the pointer reached the toggle or the left edge: peek at the drawer after a short delay */
  peekSidebar: () => void;
  /** the pointer left before the drawer opened */
  cancelPeek: () => void;
  onBack?: () => void;
  onForward?: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  /** the sidebar toggle's keys as its tooltip shows them (the shell's `keys`); empty outside one */
  toggleSidebarKeys: string;
  /** Back's and Forward's keys as their tooltips show them; empty when the app binds none */
  backKeys: string;
  forwardKeys: string;
  /**
   * The docked sheet's column: pass it to `SheetContent container`. Null until the shell has
   * mounted it, and outside a shell; a docked sheet waits for it (else it would land in the body)
   */
  sheetContainer: HTMLElement | null;
  /**
   * The title bar's slot for the page's header, after the window's controls: `Page` portals its
   * `header` into it. Null outside a shell, where a `Page` draws its header itself
   */
  titleBarContainer: HTMLElement | null;
  /**
   * The title bar's search field, which shows where you are: `Page` portals its `title` into it.
   * Null outside a shell
   */
  locationContainer: HTMLElement | null;
  /** the open workspace's name, which leads every page's title: "Acme › Tasks" */
  workspaceName: string | null;
}

const noop = () => {};

export const WorkspaceShellContext = createContext<WorkspaceShellContextValue>({
  inShell: false,
  size: 'wide',
  pageSize: 'wide',
  sidebarHidden: false,
  inDrawer: false,
  drawerOpen: false,
  peeking: false,
  toggleSidebar: noop,
  closeDrawer: noop,
  peekSidebar: noop,
  cancelPeek: noop,
  canGoBack: true,
  toggleSidebarKeys: '',
  backKeys: '',
  forwardKeys: '',
  canGoForward: false,
  sheetContainer: null,
  titleBarContainer: null,
  locationContainer: null,
  workspaceName: null,
});

/** The shell around this component: window size, whether the sidebar is hidden, the drawer, and the window controls. */
export function useWorkspaceShell(): WorkspaceShellContextValue {
  return useContext(WorkspaceShellContext);
}

/**
 * Sizes to pin a `WorkspaceShell` rendered under it to, where it isn't given `size` or `pageSize`
 * itself: for a test or a story that renders the app's own layout, which passes neither. Unset,
 * the shell measures.
 */
export interface PinnedShellSizes {
  size?: WindowSize;
  pageSize?: PageSize;
}

export const PinnedShellSizesContext = createContext<PinnedShellSizes>({});

/**
 * The window's size range (`compact`, `medium`, `wide`): for what the window's chrome does at a
 * size, such as a toolbar dropping its values. A page's layout reads `usePageSize()` instead.
 */
export function useWindowSize(): WindowSize {
  return useContext(WorkspaceShellContext).size;
}

/**
 * The page's size range (`narrow`, `wide`): the width of the page's panel, so it already reflects a
 * hidden sidebar and a docked sheet. `wide` outside a shell. CSS reads the same from the panel's
 * `data-page-size`: `[data-page-size='wide'] .rail`.
 */
export function usePageSize(): PageSize {
  return useContext(WorkspaceShellContext).pageSize;
}
