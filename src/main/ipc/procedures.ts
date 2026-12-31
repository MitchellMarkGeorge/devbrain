import { logging, requireApp, requireWorkspace, withoutWorkspaceOptions } from './middleware';
import { t } from './trpc';

// What every route is built from, for a query or a mutation alike. Each logs the call; all but the
// public one also fail with devbrain_unavailable when core did not start, and the workspace one with
// workspace_not_open unless the workspace the call names is open.

const loggedProcedure = t.procedure.use(logging);

export const publicProcedure = loggedProcedure.use(withoutWorkspaceOptions);

// ctx.app is set: the app's scope, for the settings and the workspaces
export const appProcedure = loggedProcedure.use(requireApp).use(withoutWorkspaceOptions);

// ctx.app, and ctx.workspaceOptions: what a workspace is built with. Only for the routes that open,
// create or import one (routers/workspaces.ts).
export const workspaceBuildingProcedure = loggedProcedure.use(requireApp);

// ctx.app and ctx.workspace (the open one the call names) are set, and ctx.ws: the workspace's
// scope, for core's functions (docs/core/redesign.md)
export const wsProcedure = loggedProcedure.use(requireWorkspace).use(withoutWorkspaceOptions);
