import { IpcError } from './errors';
import { t } from './trpc';

// The middleware every route runs through its base procedure (procedures.ts).

// every call's path and duration, never its input, which may be a note's content or an API key.
// A failure's code is logged by attachRouter's onError (src/main/index.ts), from the error the
// response carries
export const logging = t.middleware(async ({ ctx, path, type, next }) => {
  const started = performance.now();
  const result = await next();
  const took = `${Math.round(performance.now() - started)}ms`;
  ctx.log.debug(`${type} ${path} ${took}${result.ok ? '' : ' failed'}`);
  return result;
});

// `app`: the app's scope, what core's functions outside any workspace take
export const requireApp = t.middleware(({ ctx, next }) => {
  const { app } = ctx;
  if (app === null) throw devBrainUnavailable();
  return next({ ctx: { app } });
});

// The workspace the call names, which must be open: a call never opens one, and never runs against
// another that is open in its place
export const requireWorkspace = t.middleware(({ ctx, next }) => {
  const { app, workspaceId } = ctx;
  if (app === null) throw devBrainUnavailable();
  const workspace = workspaceId === null ? undefined : app.open.get(workspaceId);
  if (!workspace) throw new IpcError('workspace_not_open', 'The workspace is not open');
  // `ws`: the workspace's scope, what core's functions take
  return next({ ctx: { app, workspace, ws: workspace.scope } });
});

// Takes what a workspace is built with away from a route that builds none, so it can reach neither
// the keychain nor a provider but through its workspace's scope
export const withoutWorkspaceOptions = t.middleware(({ next }) =>
  next({ ctx: { workspaceOptions: undefined } }),
);

function devBrainUnavailable(): IpcError {
  return new IpcError('devbrain_unavailable', 'DevBrain could not start');
}
