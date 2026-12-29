import type { ChangedEntity } from './changes';
import type { CoreErrorCode } from '../errors';
import type { WorkspaceId } from '../ids';
import type { AppSettings, Page, WorkspaceInfo } from '../types';

// Every error code a call can fail with: core's own, and the IPC layer's. A route on a workspace's
// data fails with core's `workspace_not_open` when the call names none, or one that isn't open.
export type IpcErrorCode =
  | CoreErrorCode
  // DevBrain failed to start, so nothing that needs it can run
  | 'devbrain_unavailable'
  // anything not thrown on purpose; its message is generic
  | 'internal';

// An error as it crosses IPC: a code to switch on, a message fit to show, and the error's own
// fields (a CoreError's `retryAt`, `integrationId`, …, or the issues of a failed validation).
export interface SerializedError {
  code: IpcErrorCode;
  message: string;
  data: Record<string, unknown>;
}

// A failure as tRPC's client reads it (its error shape): the tRPC code, and our serialized error as
// `data`, put there by the router's errorFormatter (src/main/ipc/trpc.ts).
export interface IpcErrorShape {
  code: number;
  message: string;
  data: SerializedError;
}

// What every procedure's channel answers with. `changed` lists the kinds of rows the call changed,
// on failure too, so the renderer refetches whatever did commit.
export type IpcResult<T> =
  | { ok: true; data: T; changed: ChangedEntity[] }
  | { ok: false; error: IpcErrorShape; changed: ChangedEntity[] };

// One call, as the renderer sends it on IPC_CALL_CHANNEL: tRPC's operation, without what IPC
// doesn't need. Subscriptions don't run over IPC
export interface IpcRequest {
  path: string;
  type: 'query' | 'mutation';
  input: unknown;
  // the workspace the call is for, put there by the link (src/renderer/ipc/link.ts): the one whose
  // page made it, null outside any (onboarding, Create workspace). Main runs a route on a
  // workspace's data against this one or not at all
  workspaceId: WorkspaceId | null;
}

// What the preload exposes on `window` (IPC_BRIDGE_KEY). Generic: nothing in it is per route.
export interface IpcBridge {
  invoke(request: IpcRequest): Promise<IpcResult<unknown>>;
  // returns the function that unsubscribes
  subscribe(name: string, listener: (payload: unknown) => void): () => void;
  // What the page needs for its first render, read from main once as the preload runs: main's
  // InitialLoadContext (src/main/ipc/initial-load-context.ts), or null when main could not build
  // one. Fixed for the page load, so it is for seeding the first render only: later changes reach
  // the query cache as events
  readonly initialLoadContext: unknown;
  // The platform main runs on (Node's process.platform: 'darwin', 'win32', 'linux', …), for the
  // page to draw the title bar the window frame leaves to it (src/main/runtime/window-chrome.ts)
  // and to name keys as the platform does (Ctrl for ⌘ off macOS)
  readonly platform: string;
  // The page paints the window's controls itself (the macOS traffic lights) rather than leaving
  // them to the system: only when main runs with `--window-frame=macos`, for the website's
  // screenshots
  readonly drawnControls?: boolean;
}

// What a page needs for its first render, so it shows the right screen at once rather than a
// loading state: the renderer can seed its query cache with it. Read again on every page load, so
// a reload sees the workspace open now. Workspace info only (names, colors and ids, never anything
// from a workspace's database), and the settings, so the page paints in its theme from the start
// and nothing waits on them.
export interface InitialLoadContext {
  // false when DevBrain could not be loaded: nothing that needs it can run
  devBrainAvailable: boolean;
  // the open workspace: what workspaces.current answers
  current: WorkspaceInfo | null;
  // what workspaces.list answers for its first page
  workspaces: Page<WorkspaceInfo>;
  // what settings.get answers; null without DevBrain
  settings: AppSettings | null;
}
