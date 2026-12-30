import type { ExternalSourceId, IntegrationId } from '@common/ids';
import {
  AuthType,
  type Integration,
  IntegrationStatus,
  Provider,
  type SourceType,
} from '@common/types';
import { externalSources, integrations } from '@main/db/schema/integrations';
import { and, eq } from 'drizzle-orm';
import type { WorkspaceScope } from '../scope';
import { untilAborted } from '../shared/abort';
import type { Db } from '../shared/db';
import {
  ConnectCancelledError,
  ConnectInProgressError,
  IntegrationAccountMismatchError,
  IntegrationAlreadyConnectedError,
  IntegrationAuthError,
  IntegrationBusyError,
  IntegrationScopeError,
  InvalidInputError,
  NotFoundError,
  UnsupportedByProviderError,
  WorkspaceClosedError,
} from '../shared/errors';
import { toAuth } from './auth';
import {
  type ApiKeyCredentials,
  type Credentials,
  type OAuthCredentials,
  saveCredentials,
  sealCredentials,
  sendRevoke,
} from './credentials';
import { missingScopes } from './oauth/scopes';
import type { OAuthConfig, SignInOutcome } from './oauth/types';
import type { ExternalAccount, Provider as ProviderImpl } from './providers/provider';
import { getProvider } from './providers/registry';
import { getIntegration } from './queries';
import { signInFailure } from './sign-in-outcome';
import type { ConnectOptions, ReconnectWith } from './types';

// Connecting and reconnecting, by API key or through the provider's OAuth flow. Each is made of
// jobs, so closing the workspace stops it (WorkspaceClosedError) and waits until it can write
// nothing more. What it waits on outside (the account query, encryption) is raced with its signal,
// so a provider that ignores cancellation never holds up a close.
//
// Two of the jobs have a key, which is how the rest of the area asks whether they are running:
//
// - `connect`: the browser flow, from opening the browser until the account query has answered. One
//   per workspace at a time, a reconnect's included, and what cancelConnect cancels. Storing what
//   it brought back is a job of its own: a database write, which can't be cancelled.
// - `reconnect:<integrationId>`: a reconnect, by either method, from its first read until the new
//   status is written. The switches refuse the integration meanwhile. A new connection has no row
//   to switch until it is stored, so it needs no key.

const CONNECT = 'connect';
const reconnectKey = (id: IntegrationId) => `reconnect:${id}`;

// what connecting and reconnecting work with
export type ConnectWrite = Pick<
  WorkspaceScope,
  'db' | 'changes' | 'jobs' | 'integrations' | 'logger'
>;

// credentials validated with the provider's account query, not yet stored
interface Authenticated {
  credentials: Credentials;
  account: ExternalAccount;
  // the scopes the provider granted, space-separated; null for an API key
  scopes: string | null;
  // tells the browser's Finishing page how an OAuth sign-in ended; does nothing for an API key
  finish(outcome: SignInOutcome): void;
}

/**
 * Validates the key with the provider, then stores the integration, its encrypted credentials and
 * one source per type the provider supports, in one transaction. Only the types in
 * `options.enableSources` are switched on (all of them by default). A rejected key throws the
 * provider's IntegrationAuthError and writes nothing.
 */
export async function connectWithApiKey(
  ws: ConnectWrite,
  providerId: Provider,
  apiKey: string,
  options: ConnectOptions = {},
): Promise<Integration> {
  const provider = getProvider(ws.integrations.providers, providerId);
  assertTakesApiKeys(provider);
  const enable = sourcesToEnable(provider, options);
  return ws.jobs.run('connect with an API key', async (signal) => {
    // the network call comes first, so a rejected key leaves nothing behind
    const authenticated = await checkApiKey(provider, apiKey, signal);
    return storeConnection(ws, provider, authenticated, enable, signal);
  });
}

/**
 * Runs the provider's OAuth flow in the system browser, then stores the integration exactly as
 * connectWithApiKey does. Resolves when the flow ends; cancelConnect cancels it while it waits on
 * the browser. Only one OAuth connect runs at a time in a workspace: a second one throws
 * ConnectInProgressError. Nothing is written unless the flow and the account query succeed. A
 * grant that leaves out one of the provider's required scopes (the user unticked it) throws
 * IntegrationScopeError, after revoking the grant. The browser's Finishing page is told how it
 * ended, as it is for an OAuth reconnect: signed in, or why not (signInFailure).
 */
export async function connectWithOAuth(
  ws: ConnectWrite,
  providerId: Provider,
  options: ConnectOptions = {},
): Promise<Integration> {
  const provider = getProvider(ws.integrations.providers, providerId);
  const config = oauthConfigOf(provider);
  const enable = sourcesToEnable(provider, options);
  const authenticated = await signIn(ws, provider, config);
  return finishing(authenticated, () =>
    ws.jobs.run('store a connection', (signal) =>
      storeConnection(ws, provider, authenticated, enable, signal),
    ),
  );
}

/**
 * Re-authenticates an integration, usually one in needs_reauth, keeping its row, sources and
 * cursors: with a new API key, or by running the provider's OAuth flow again. The credentials
 * are validated through the provider's account query first. Credentials for another account are
 * rejected with IntegrationAccountMismatchError and change nothing, and so is an OAuth grant
 * missing a required scope (IntegrationScopeError, as connectWithOAuth).
 *
 * On success the new credentials are stored and the status becomes connected, so a scheduler
 * listening for status_changed starts syncing the enabled sources again from the saved cursors,
 * at once. A disabled integration stays disabled with the new credentials, as enabling it is the
 * user's call.
 *
 * While it runs (the account query, or the whole browser flow), the integration can't be
 * switched: setIntegrationEnabled and setSourceEnabled throw IntegrationBusyError, and so does a
 * second reconnect of it. The new status, and the change's `previous`, are still chosen from the row
 * as it is in the write's transaction, not as it was before the wait, so a status written meanwhile
 * by anything else (a sync run's markNeedsReauth) is not lost.
 */
export async function reconnect(
  ws: ConnectWrite,
  id: IntegrationId,
  using: ReconnectWith,
): Promise<Integration> {
  if (isReconnecting(ws, id)) {
    // one disconnected meanwhile is gone, not busy
    getIntegration(ws.db, id);
    throw new IntegrationBusyError(id);
  }
  // the first read is the job's too: with the workspace closed there is no database to read
  const result = await ws.jobs.shared(reconnectKey(id), async (signal) => {
    const row = ws.db.select().from(integrations).where(eq(integrations.id, id)).get();
    if (!row) throw new NotFoundError(id);
    const provider = getProvider(ws.integrations.providers, row.provider);
    try {
      const authenticated = await authenticate(ws, provider, using, signal);
      return await finishing(authenticated, () =>
        replaceConnection(ws, id, row, authenticated, signal),
      );
    } catch (error) {
      // stopped as the user asked: thrown below, as a job that throws it is logged as failed
      if (error instanceof ConnectCancelledError) return error;
      throw error;
    }
  });
  if (result instanceof ConnectCancelledError) throw result;
  return result;
}

/** Whether a reconnect of the integration is under way, which writes its status when it ends. */
export function isReconnecting(ws: Pick<WorkspaceScope, 'jobs'>, id: IntegrationId): boolean {
  return ws.jobs.isRunning(reconnectKey(id));
}

/**
 * Cancels the OAuth connect or reconnect waiting on the browser, if any: its call rejects with
 * ConnectCancelledError and stores nothing. Returns whether one was running. Once the flow has
 * its tokens and the account, storing them is a database write and can't be cancelled.
 */
export function cancelConnect(ws: Pick<WorkspaceScope, 'jobs'>): boolean {
  return ws.jobs.cancel(CONNECT);
}

// Gets credentials from the user, by API key or the provider's OAuth flow, and validates them
// with the provider's account query. Writes nothing. `signal` is for a key's check: an OAuth flow is
// a job of its own (signIn).
function authenticate(
  ws: ConnectWrite,
  provider: ProviderImpl,
  using: ReconnectWith,
  signal: AbortSignal,
): Promise<Authenticated> {
  if (using.type === AuthType.OAUTH) return signIn(ws, provider, oauthConfigOf(provider));
  assertTakesApiKeys(provider);
  return checkApiKey(provider, using.apiKey, signal);
}

async function checkApiKey(
  provider: ProviderImpl,
  apiKey: string,
  signal: AbortSignal,
): Promise<Authenticated> {
  const key = apiKey.trim();
  if (key === '') throw new InvalidInputError('An API key is required');
  const credentials: ApiKeyCredentials = { type: AuthType.API_KEY, apiKey: key };
  const account = await untilAborted(provider.getAccount(toAuth(credentials), { signal }), signal);
  signal.throwIfAborted();
  return { credentials, account, scopes: null, finish: () => {} };
}

/**
 * The browser flow and the account query after it, as the job `connect`. Throws
 * ConnectInProgressError while another is running, ConnectCancelledError when cancelConnect stopped
 * it, and WorkspaceClosedError when the workspace closed.
 */
async function signIn(
  ws: ConnectWrite,
  provider: ProviderImpl,
  config: OAuthConfig,
): Promise<Authenticated> {
  // refused, not joined: it may be for another provider or account
  if (ws.jobs.isRunning(CONNECT)) throw new ConnectInProgressError();
  let stopped: AbortSignal | undefined;
  try {
    return await ws.jobs.shared(CONNECT, (signal) => {
      stopped = signal;
      return runOAuthFlow(ws, provider, config, signal);
    });
  } catch (error) {
    // The OAuth client and providers reject with the signal's reason: a WorkspaceClosedError when
    // the workspace closed, and an AbortError when the key was cancelled
    if (stopped?.aborted && error === stopped.reason && !(error instanceof WorkspaceClosedError)) {
      throw new ConnectCancelledError();
    }
    throw error;
  }
}

async function runOAuthFlow(
  ws: ConnectWrite,
  provider: ProviderImpl,
  config: OAuthConfig,
  signal: AbortSignal,
): Promise<Authenticated> {
  const { oauth } = ws.integrations;
  const { tokens, finish } = await oauth.authorize(config, { signal });
  // The browser shows "Finishing the connection…" until finish() says how it ended: here for
  // a failure before the account is known, and in the caller once it has stored (finishing).
  try {
    signal.throwIfAborted();
    // The user unticked a permission on the consent screen (config.requiredScopes). Checked
    // before the account query, which could itself need the missing scope. Nothing is stored:
    // a reconnect keeps the integration's credentials as they were. The new grant is revoked,
    // best effort, so the account doesn't list access DevBrain won't use. Revoking ends the
    // provider's whole grant to DevBrain where it supports that (Google does), so a stored token
    // a reconnect kept stops working too; it is usually one already rejected (needs_reauth).
    const missing = missingScopes(config, tokens.scopes);
    if (missing.length > 0) {
      const revoked = sendRevoke(
        (revokeSignal) => oauth.revoke(config, tokens, { signal: revokeSignal }),
        ws.logger,
      );
      // an abort stops the wait, not the revoke, and the missing scope is still the reason given
      await untilAborted(revoked, signal).catch(() => undefined);
      throw new IntegrationScopeError(provider.id, missing);
    }
    if (!tokens.refreshToken) {
      throw new IntegrationAuthError(`${provider.id} issued no refresh token`);
    }
    const credentials: OAuthCredentials = {
      type: AuthType.OAUTH,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt ?? null,
    };
    const account = await untilAborted(
      provider.getAccount(toAuth(credentials), { signal }),
      signal,
    );
    signal.throwIfAborted();
    // space-separated, as RFC 6749 writes them
    return { credentials, account, scopes: tokens.scopes.join(' '), finish };
  } catch (error) {
    finish(signInFailure(error));
    throw error;
  }
}

// Stores a validated connection: the integration, its encrypted credentials and one source per
// type the provider supports, in one transaction. The same for every auth method and provider:
// nothing here is specific to a source type (an events source lists its calendars when it first
// syncs; see EventSyncer).
async function storeConnection(
  ws: ConnectWrite,
  provider: ProviderImpl,
  { credentials, account, scopes }: Authenticated,
  enable: SourceType[],
  signal: AbortSignal,
): Promise<Integration> {
  signal.throwIfAborted();
  // checked here for a useful message; the unique constraint catches a connect racing this one
  assertNotConnected(ws.db, provider.id, account.accountId, account.label);
  const sealed = await untilAborted(sealCredentials(ws, credentials), signal);
  signal.throwIfAborted();

  let integrationId: IntegrationId;
  let sources: { sourceId: ExternalSourceId; sourceType: SourceType; enabled: boolean }[];
  try {
    ({ integrationId, sources } = ws.db.transaction((tx) => {
      const [row] = tx
        .insert(integrations)
        .values({
          provider: provider.id,
          authType: credentials.type,
          accountId: account.accountId,
          accountLabel: account.label,
          scopes,
          status: IntegrationStatus.CONNECTED,
          // the column is not null; saveCredentials fills it in the same transaction
          credentials: Buffer.alloc(0),
        })
        .returning({ id: integrations.id })
        .all();
      saveCredentials(tx, row.id, sealed);

      const inserted = tx
        .insert(externalSources)
        .values(
          provider.supports.map((sourceType) => ({
            integrationId: row.id,
            sourceType,
            enabled: enable.includes(sourceType),
          })),
        )
        .returning({
          sourceId: externalSources.id,
          sourceType: externalSources.sourceType,
          enabled: externalSources.enabled,
        })
        .all();
      return { integrationId: row.id, sources: inserted };
    }));
  } catch (error) {
    if (isUniqueViolation(error)) {
      assertNotConnected(ws.db, provider.id, account.accountId, account.label);
    }
    throw error;
  }

  ws.changes.emit({ area: 'integration', type: 'connected', integrationId, sources });
  return getIntegration(ws.db, integrationId);
}

// reconnect's write, once the new credentials are validated: the account check, then the
// credentials and the status in one transaction
async function replaceConnection(
  ws: ConnectWrite,
  id: IntegrationId,
  row: { accountId: string; accountLabel: string },
  { credentials, account, scopes }: Authenticated,
  signal: AbortSignal,
): Promise<Integration> {
  if (account.accountId !== row.accountId) {
    throw new IntegrationAccountMismatchError(id, row.accountLabel, account.label);
  }
  const sealed = await untilAborted(sealCredentials(ws, credentials), signal);
  signal.throwIfAborted();

  // synchronous, so nothing changes the row between this read and the write
  const { status, previous } = ws.db.transaction((tx) => {
    const current = tx
      .select({ status: integrations.status })
      .from(integrations)
      .where(eq(integrations.id, id))
      .get();
    // disconnected during the wait
    if (!current) throw new NotFoundError(id);
    const status =
      current.status === IntegrationStatus.DISABLED
        ? IntegrationStatus.DISABLED
        : IntegrationStatus.CONNECTED;
    // a reconnect may switch auth method, e.g. from an API key to OAuth
    tx.update(integrations)
      .set({ authType: credentials.type, accountLabel: account.label, scopes, status })
      .where(eq(integrations.id, id))
      .run();
    saveCredentials(tx, id, sealed);
    return { status, previous: current.status };
  });

  if (status === IntegrationStatus.CONNECTED) {
    ws.changes.emit({
      area: 'integration',
      type: 'status_changed',
      integrationId: id,
      status,
      previous,
    });
  }
  return getIntegration(ws.db, id);
}

function assertTakesApiKeys(provider: ProviderImpl): void {
  if (provider.authMethods.includes(AuthType.API_KEY)) return;
  throw new UnsupportedByProviderError(
    provider.id,
    `${provider.id} can't be connected with an API key`,
  );
}

// the provider's OAuth flow; throws UnsupportedByProviderError for one that isn't connected that way
function oauthConfigOf(provider: ProviderImpl): OAuthConfig {
  if (provider.oauth && provider.authMethods.includes(AuthType.OAUTH)) return provider.oauth;
  throw new UnsupportedByProviderError(provider.id, `${provider.id} can't be connected with OAuth`);
}

function assertNotConnected(
  db: Db,
  provider: Provider,
  accountId: string,
  accountLabel: string,
): void {
  const existing = db
    .select({ id: integrations.id })
    .from(integrations)
    .where(and(eq(integrations.provider, provider), eq(integrations.accountId, accountId)))
    .get();
  if (existing) throw new IntegrationAlreadyConnectedError(provider, accountLabel, existing.id);
}

// the types a connect switches on: those asked for, all supported ones by default
function sourcesToEnable(provider: ProviderImpl, options: ConnectOptions): SourceType[] {
  const enable = options.enableSources ?? provider.supports;
  const unsupported = enable.filter((sourceType) => !provider.supports.includes(sourceType));
  if (unsupported.length > 0) {
    throw new UnsupportedByProviderError(
      provider.id,
      `${provider.id} can't serve as a source for ${unsupported.join(', ')}`,
    );
  }
  return enable;
}

// drizzle wraps driver errors, so the SQLite code is looked for down the cause chain
function isUniqueViolation(error: unknown): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE') return true;
  }
  return false;
}

// Runs what follows a sign-in (storing it, or a reconnect's checks and write), then tells the
// browser's Finishing page how it went: connected, or why not (signInFailure)
async function finishing<T>(authenticated: Authenticated, then: () => Promise<T>): Promise<T> {
  try {
    const result = await then();
    authenticated.finish({ ok: true });
    return result;
  } catch (error) {
    authenticated.finish(signInFailure(error));
    throw error;
  }
}
