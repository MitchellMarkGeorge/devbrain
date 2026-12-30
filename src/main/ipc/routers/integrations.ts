import { z } from 'zod';
import { AuthType, Provider, SourceType } from '@common/types';
import {
  cancelConnect,
  connectWithApiKey,
  connectWithOAuth,
  disconnect,
  getIntegration,
  keepKeptLocal,
  keptCopies,
  listIntegrations,
  listProviders,
  previewDisconnect,
  reattachKept,
  reconnect,
  setIntegrationEnabled,
} from '@main/core/integrations';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId } from '../zod';

// The workspace's connections to Linear and Google: connecting, re-authenticating, switching them
// on and off, and disconnecting. What these return never holds credentials: core's Integration is
// the row and its sources only.

const byId = z.object({ id: zId('integration') });

// the source types to switch on; core's default, every type the provider supports, when left out
const zEnableSources = z.array(z.enum(SourceType)).optional();

const zConnect = z.discriminatedUnion('auth', [
  z.object({
    auth: z.literal(AuthType.API_KEY),
    provider: z.enum(Provider),
    apiKey: z.string(),
    enableSources: zEnableSources,
  }),
  z.object({
    auth: z.literal(AuthType.OAUTH),
    provider: z.enum(Provider),
    enableSources: zEnableSources,
  }),
]);

const zReconnect = z.discriminatedUnion('auth', [
  z.object({ auth: z.literal(AuthType.API_KEY), id: zId('integration'), apiKey: z.string() }),
  z.object({ auth: z.literal(AuthType.OAUTH), id: zId('integration') }),
]);

export const integrationsRouter = t.router({
  // every integration, oldest first, each with its sources
  list: wsProcedure.query(({ ctx }) => listIntegrations(ctx.ws.db)),

  // how each provider can be connected in this build, most recommended first; fixed for the run
  providers: wsProcedure.query(({ ctx }) => listProviders(ctx.ws)),

  get: wsProcedure.input(byId).query(({ ctx, input }) => getIntegration(ctx.ws.db, input.id)),

  // An API key resolves once the provider accepted it; OAuth once the browser flow has ended, or
  // fails with `cancelled` after cancelConnect. The first sync of the sources switched on runs
  // after the response, and reaches the renderer as `db.changes`.
  connect: wsProcedure.input(zConnect).mutation(({ ctx, input }) => {
    if (input.auth === AuthType.API_KEY) {
      return connectWithApiKey(ctx.ws, input.provider, input.apiKey, {
        enableSources: input.enableSources,
      });
    }
    return connectWithOAuth(ctx.ws, input.provider, { enableSources: input.enableSources });
  }),

  // re-authenticates the same account, keeping the integration's sources and cursors; until it
  // ends, the integration and its sources can't be switched (integration_busy)
  reconnect: wsProcedure.input(zReconnect).mutation(({ ctx, input }) => {
    if (input.auth === AuthType.API_KEY) {
      return reconnect(ctx.ws, input.id, { type: AuthType.API_KEY, apiKey: input.apiKey });
    }
    return reconnect(ctx.ws, input.id, { type: AuthType.OAUTH });
  }),

  // Aborts the OAuth sign-in this workspace is waiting on, whose call then fails with `cancelled`.
  // Core runs one at a time per workspace, so it takes no id. Returns whether there was one.
  cancelConnect: wsProcedure.mutation(({ ctx }) => cancelConnect(ctx.ws)),

  // disabling switches every source off; enabling switches back on those in `enableSources`, or all
  // (integration_busy while the integration is being reconnected)
  setEnabled: wsProcedure
    .input(
      z.object({ id: zId('integration'), enabled: z.boolean(), enableSources: zEnableSources }),
    )
    .mutation(({ ctx, input }) =>
      setIntegrationEnabled(ctx.ws, input.id, input.enabled, {
        enableSources: input.enableSources,
      }),
    ),

  // what disconnecting with "remove synced items" would delete and keep, for the dialog
  previewDisconnect: wsProcedure
    .input(byId)
    .query(({ ctx, input }) => previewDisconnect(ctx.ws.db, input.id)),

  // The account's kept copies: tasks a disconnect kept as local copies that a sync since
  // connecting the same account again matched back to it. Tasks the user detached are not counted.
  keptCopies: wsProcedure.input(byId).query(({ ctx, input }) => keptCopies(ctx.ws.db, input.id)),

  // Reattaches the kept copies, replacing what was changed in them since the disconnect, one at a
  // time: each one refused stays local and is listed in `failed`. Rejected credentials stop it
  // with integration_auth, moving the account to needs_reauth.
  reattachKept: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }) => reattachKept(ctx.ws, input.id)),

  // keeps the kept copies local; they are no longer offered for reattaching
  keepKeptLocal: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }) => keepKeptLocal(ctx.ws, input.id)),

  disconnect: wsProcedure
    .input(z.object({ id: zId('integration'), keepLocalCopies: z.boolean() }))
    .mutation(({ ctx, input }) =>
      disconnect(ctx.ws, input.id, { keepLocalCopies: input.keepLocalCopies }),
    ),
});
