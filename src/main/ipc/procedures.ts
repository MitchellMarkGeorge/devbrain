import { logging, requireDevBrain, requireWorkspace } from './middleware';
import { t } from './trpc';

// What every route is built from, for a query or a mutation alike. Each logs the call; the
// DevBrain and workspace ones also fail with devbrain_unavailable when core did not start, and the
// workspace one with workspace_not_open unless the workspace the call names is open.

export const publicProcedure = t.procedure.use(logging);

// ctx.devBrain is set, and ctx.app: the app's scope, for the settings
export const devBrainProcedure = publicProcedure.use(requireDevBrain);

// ctx.devBrain, ctx.app and ctx.workspace (the one the call names) are set, and ctx.ws: the
// workspace's scope, for the areas that are functions (docs/core/redesign.md)
export const wsProcedure = publicProcedure.use(requireWorkspace);
