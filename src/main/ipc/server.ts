import { ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { callTRPCProcedure, getTRPCErrorFromUnknown, getTRPCErrorShape } from '@trpc/server';
import type { AnyTRPCRouter, inferRouterContext, TRPCError } from '@trpc/server';
import type { ChangedEntity } from '@common/ipc/changes';
import { IPC_CALL_CHANNEL } from '@common/ipc/constants';
import type { WorkspaceId } from '@common/ids';
import type { IpcErrorShape, IpcRequest, IpcResult } from '@common/ipc/types';
import type { ChangeTracker } from './changes';
import { IpcError } from './errors';

// tRPC's router behind ipcMain, on one channel: each request names its procedure, which tRPC finds,
// validates the input for, and runs with its middleware. This only carries the call and its
// `changed` across IPC, answering with an IpcResult envelope. Modelled on electron-trpc, without
// subscriptions, so a call is one invoke and needs no request ids. A mutation's `changed` comes from
// the change tracker, which hears what core's services changed; procedures never report it.

export interface IpcErrorInfo {
  path: string;
  // what tRPC caught: what the resolver threw is its `cause`
  error: TRPCError;
  shape: IpcErrorShape;
}

export interface AttachRouterOptions<TRouter extends AnyTRPCRouter> {
  // read on every call; typed from the router, so it must build the context its procedures use
  createContext: (opts: {
    event: IpcMainInvokeEvent;
    // the workspace the call names, as the renderer sent it
    workspaceId: WorkspaceId | null;
  }) => inferRouterContext<TRouter> | Promise<inferRouterContext<TRouter>>;
  // every failed call, to log; it never changes the response
  onError?: (info: IpcErrorInfo) => void;
  // runs each mutation, collecting what core changed in it; without one, `changed` stays empty
  changeTracker?: Pick<ChangeTracker, 'trackMutation'>;
  // Whether a call comes from the app's own page (isAppSender, src/main/runtime/security.ts). A
  // call from anything else is refused before it reaches the router, with nothing run. Without
  // one, every sender is trusted (tests).
  isTrustedSender?: (event: IpcMainInvokeEvent) => boolean;
}

// Registers the call handler. Returns the function that removes it.
export function attachRouter<TRouter extends AnyTRPCRouter>(
  router: TRouter,
  options: AttachRouterOptions<TRouter>,
): () => void {
  const execute = async (
    event: IpcMainInvokeEvent,
    { path, type, input, workspaceId }: IpcRequest,
  ): Promise<IpcResult<unknown>> => {
    const changed = new Set<ChangedEntity>();
    let ctx: inferRouterContext<TRouter> | undefined;
    try {
      // the request comes from the renderer, which is not trusted: tRPC would start a subscription,
      // and answers any other unknown path or type with NOT_FOUND
      if (type !== 'query' && type !== 'mutation') {
        throw new IpcError('internal', 'Only queries and mutations run over IPC');
      }
      ctx = await options.createContext({ event, workspaceId: workspaceId ?? null });
      const run = () =>
        callTRPCProcedure({
          router,
          path,
          type,
          ctx,
          getRawInput: async () => input,
          signal: undefined,
          batchIndex: 0,
        });
      // a query changes nothing; a mutation's changes go in its response, on failure too, so the
      // renderer refetches whatever did commit
      const tracker = type === 'mutation' ? options.changeTracker : undefined;
      const data: unknown = tracker
        ? await tracker.trackMutation(
            event.sender,
            (entities) => entities.forEach((entity) => changed.add(entity)),
            run,
          )
        : await run();
      return { ok: true, data, changed: [...changed] };
    } catch (cause) {
      const error = getTRPCErrorFromUnknown(cause);
      const shape = getTRPCErrorShape({
        config: router._def._config,
        error,
        type,
        path,
        input,
        ctx,
      }) as IpcErrorShape;
      options.onError?.({ path, error, shape });
      return { ok: false, error: shape, changed: [...changed] };
    }
  };

  ipcMain.handle(IPC_CALL_CHANNEL, (event, request: IpcRequest | null | undefined) => {
    if (options.isTrustedSender && !options.isTrustedSender(event)) {
      throw new Error('IPC call refused: it does not come from the app');
    }
    return execute(
      event,
      request ?? { path: '', type: 'query', input: undefined, workspaceId: null },
    );
  });

  return () => ipcMain.removeHandler(IPC_CALL_CHANNEL);
}
