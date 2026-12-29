import { TRPCClientError } from '@trpc/client';
import type { TRPCLink } from '@trpc/client';
import type { AnyTRPCRouter } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import type { ChangedEntity } from '@common/ipc/changes';
import type { IpcBridge } from '@common/ipc/types';
import type { WorkspaceId } from '@common/ids';
import { defaultBridge } from './bridge';

export interface IpcLinkOptions {
  // given each call's `changed`, success or failure; the call settles once it does, so what it
  // changed is refetched before the caller sees the result
  onChanged?: (changed: ChangedEntity[]) => void | Promise<void>;
  // the workspace a call is for, read as each call is made; none when not given. A call that names
  // its own (`forWorkspace`) keeps it
  workspaceId?: () => WorkspaceId | null;
  // the preload's bridge, read at call time by default; tests pass their own
  bridge?: IpcBridge;
}

// where a call's own workspace is kept in tRPC's per-call context
const WORKSPACE_KEY = 'workspaceId';

/**
 * The options that name a call's workspace, for one that can't be named by the page shown as it is
 * made: `ipc.notes.updateContent.mutate(input, forWorkspace(id))`. Null leaves it to the link.
 */
export function forWorkspace(id: WorkspaceId | null) {
  return { context: { [WORKSPACE_KEY]: id } };
}

const workspaceNamedIn = (context: Record<string, unknown>) =>
  context[WORKSPACE_KEY] as WorkspaceId | null | undefined;

// tRPC's transport over the preload bridge: each call is one invoke on IPC_CALL_CHANNEL
// (src/main/ipc/server.ts), whose IpcResult envelope it unwraps.
export function ipcLink<TRouter extends AnyTRPCRouter>(
  options: IpcLinkOptions = {},
): TRPCLink<TRouter> {
  return () =>
    ({ op }) =>
      observable((observer) => {
        const run = async () => {
          if (op.type === 'subscription') {
            throw new TRPCClientError("Subscriptions don't run over IPC");
          }
          const bridge = options.bridge ?? defaultBridge();
          const result = await bridge.invoke({
            path: op.path,
            type: op.type,
            input: op.input,
            workspaceId: workspaceNamedIn(op.context) ?? options.workspaceId?.() ?? null,
          });
          await options.onChanged?.(result.changed);
          if (!result.ok) throw TRPCClientError.from({ error: result.error });
          observer.next({ result: { type: 'data', data: result.data } });
          observer.complete();
        };
        // run is async, so its failures are a rejection: pass each to tRPC as a TRPCClientError,
        // or the call would never settle. Covers no bridge, a request or result Electron could not
        // send, onChanged throwing, and an error envelope (already a TRPCClientError, kept as is)
        run().catch((error: unknown) => observer.error(TRPCClientError.from(error as Error)));
      });
}
