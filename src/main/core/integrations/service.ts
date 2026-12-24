import { ExternalSourceId, IntegrationId } from '@common/ids';
import { externalSources, integrations } from '@main/db/schema/integrations';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  ConnectCancelledError,
  ConnectInProgressError,
  IntegrationAccountMismatchError,
  IntegrationAlreadyConnectedError,
  IntegrationAuthError,
  IntegrationBusyError,
  IntegrationDisabledError,
  IntegrationScopeError,
  InvalidInputError,
  NotFoundError,
  OAuthUnavailableError,
  ProviderUnavailableError,
  UnsupportedByProviderError,
} from '../shared/errors';
import { REVOKE_TIMEOUT_MS } from '../sync/constants';
import { readSyncTarget, SyncTarget, syncSkipReason } from '../sync/sync-state';
import { SyncSkipReason } from '../sync/types';
import {
  AuthType,
  DisconnectCounts,
  type DisconnectResult,
  ExternalSource,
  Integration,
  IntegrationStatus,
  Provider,
  type ProviderAuth,
  SourceType,
  SyncEntityType,
} from '@common/types';
import { ChangeListener, ChangeListeners } from '../shared/changes';
import { consoleLogger, errorClass, type Logger } from '../shared/logger';
import { type Auth, toAuth } from './auth';
import { CredentialStore } from './credential-store';
import { ApiKeyCredentials, Credentials, OAuthCredentials, PendingRevoke } from './credentials';
import { applyDisconnect, countPlan, DisconnectedItems, planDisconnect } from './disconnect';
import { missingScopes } from './oauth/scopes';
import { OAuthClient, SignInOutcome } from './oauth/types';
import {
  ExternalAccount,
  PartSourceType,
  Provider as ProviderImpl,
  SourceParts,
  sourcePartOf,
} from './providers/provider';
import { ProviderRegistry, ProviderTypes, getProvider } from './providers/registry';
import { signInFailure } from './sign-in-outcome';

// What changed, for in-process subscribers: the scheduler starts and stops syncs from these, the
// workspace keeps search in step, and the IPC layer will forward them to the renderer. Ids and
// flags only, never credentials.
export type IntegrationChange =
  | {
      type: 'connected';
      integrationId: IntegrationId;
      // every source the connection got; the scheduler starts the enabled ones
      sources: { sourceId: ExternalSourceId; sourceType: SourceType; enabled: boolean }[];
    }
  | {
      type: 'status_changed';
      integrationId: IntegrationId;
      status: IntegrationStatus;
      // the status before; the same as `status` when a reconnect replaced a connected
      // integration's credentials. Connected from disabled is enabling, connected from anything
      // else a reconnect
      previous: IntegrationStatus;
    }
  | {
      type: 'source_changed';
      integrationId: IntegrationId;
      sourceId: ExternalSourceId;
      enabled: boolean;
    }
  // The integration is gone, with its sources, the items it deleted and the entity types whose rows
  // changed. Sent as the last step of the removal, inside its transaction: a listener's synchronous
  // database writes (search dropping the ids) commit with it, and anything asynchronous runs after
  // the commit
  | {
      type: 'disconnected';
      integrationId: IntegrationId;
      // already deleted, so they can't be looked up from here
      sourceIds: ExternalSourceId[];
      deleted: DisconnectedItems;
      changed: SyncEntityType[];
    };

export type IntegrationChangeListener = ChangeListener<IntegrationChange>;

// what a reconnect authenticates with: a new API key, or the provider's OAuth flow run again
export type ReconnectWith = { type: AuthType.API_KEY; apiKey: string } | { type: AuthType.OAUTH };

export interface DisconnectOptions {
  // true keeps every synced item as a detached local copy; false (the default choice in the
  // dialog) deletes those nothing of the user's points at
  keepLocalCopies: boolean;
}

export interface ConnectOptions {
  // The source types to switch on, from those the provider supports; defaults to all of them.
  // Every supported type still gets a source, created disabled when left out, so turning it on
  // later is setSourceEnabled and needs no reconnect. An empty list connects without syncing.
  enableSources?: SourceType[];
}

export interface EnableOptions {
  // the source types to switch back on when a disabled integration is enabled; defaults to all
  enableSources?: SourceType[];
}

export interface IntegrationServiceOptions {
  credentials: CredentialStore;
  providers: ProviderRegistry;
  // runs connectWithOAuth's browser flow; without one, connecting through OAuth is refused
  oauth?: OAuthClient;
  signal?: AbortSignal;
  // where a failing change listener and a failed revoke are logged; defaults to the console
  logger?: Logger;
  // the clock the gate compares a rate limit's retry time with; injected for tests
  now?: () => Date;
}

// A source whose provider may be asked now, with the provider its integration connected through
export interface SourceProvider {
  target: SyncTarget;
  provider: ProviderImpl;
}

// what a call through withSource or forEachSource is given: the source, the part of its provider
// its type works through (a TaskSource for tasks, a CalendarSource for events), and fresh auth
export interface SourceCall<S> {
  sourceId: ExternalSourceId;
  integrationId: IntegrationId;
  target: SyncTarget;
  source: S;
  auth: Auth;
}

// what a call through withProvider is given: the source and its provider's own implementation
export interface ProviderSourceCall<P> {
  sourceId: ExternalSourceId;
  integrationId: IntegrationId;
  target: SyncTarget;
  provider: P;
  auth: Auth;
}

// a call's result, or why the provider may not be asked for the source now
export type ProviderCallResult<T> = { ok: true; value: T } | { ok: false; reason: SyncSkipReason };

// one source's outcome in forEachSource: its result, why it was not asked, or what it threw
export type SourceOutcome<T> = ProviderCallResult<T> | { ok: false; error: unknown };

export interface ProviderCallOptions {
  // cancels the requests in flight, and stops a caller waiting for a token refresh
  signal?: AbortSignal;
}

// an integration as withSources reads it: its columns, before its sources are added
type IntegrationRow = Omit<Integration, 'sources'>;

// the columns of an integration that IntegrationRow names: never its credentials
const integrationColumns = {
  id: integrations.id,
  provider: integrations.provider,
  authType: integrations.authType,
  accountLabel: integrations.accountLabel,
  status: integrations.status,
  createdAt: integrations.createdAt,
  updatedAt: integrations.updatedAt,
};

/** a source as stored, read by toSource: ExternalSource with the time its first sync finished */
export interface StoredSource extends Omit<ExternalSource, 'initialSyncCompleted'> {
  initialSyncCompletedAt: Date | null;
}

// the columns of a source that withSources reads: a StoredSource and its integration
const sourceColumns = {
  id: externalSources.id,
  integrationId: externalSources.integrationId,
  sourceType: externalSources.sourceType,
  enabled: externalSources.enabled,
  initialSyncCompletedAt: externalSources.initialSyncCompletedAt,
  lastSyncedAt: externalSources.lastSyncedAt,
  lastError: externalSources.lastError,
  retryAt: externalSources.retryAt,
};

// IntegrationService's public API. Code that only needs a workspace's integrations, such as
// SyncScheduler, depends on this rather than the class, and tests can pass their own.
export interface BaseIntegrationService {
  // every integration in the workspace, oldest first, each with its sources
  list(): Integration[];
  getById(id: IntegrationId): Integration;
  connectWithApiKey(
    providerId: Provider,
    apiKey: string,
    options?: ConnectOptions,
  ): Promise<Integration>;
  connectWithOAuth(providerId: Provider, options?: ConnectOptions): Promise<Integration>;
  setEnabled(id: IntegrationId, enabled: boolean, options?: EnableOptions): Integration;
  setSourceEnabled(sourceId: ExternalSourceId, enabled: boolean): ExternalSource;
  reconnect(id: IntegrationId, using: ReconnectWith): Promise<Integration>;
  previewDisconnect(id: IntegrationId): DisconnectCounts;
  disconnect(id: IntegrationId, options: DisconnectOptions): Promise<DisconnectResult>;
  markNeedsReauth(id: IntegrationId): void;
  cancelConnect(): boolean;
  // returns a function that unsubscribes the listener
  onChange(listener: IntegrationChangeListener): () => void;
}

// credentials validated with the provider's account query, not yet stored
interface Authenticated {
  credentials: Credentials;
  account: ExternalAccount;
  // the scopes the provider granted, space-separated; null for an API key
  scopes: string | null;
  // tells the browser's Finishing page how an OAuth sign-in ended; does nothing for an API key
  finish(outcome: SignInOutcome): void;
}

// Connect, enable, disable, reconnect and disconnect. Owns the integrations and external_sources
// tables (a disconnect also deletes or detaches the mirrored rows); credentials go
// through CredentialStore and never appear on what this returns.
export class IntegrationService implements BaseIntegrationService {
  private readonly credentials: CredentialStore;
  private readonly providers: ProviderRegistry;
  private readonly oauth: OAuthClient | null;
  // a failing listener must not fail the call or the others; `disconnected` is sent inside its
  // transaction, and the removal stands even if a listener throws
  private readonly changes: ChangeListeners<IntegrationChange>;
  private readonly logger: Logger;
  private readonly now: () => Date;
  // The OAuth flow running now, from the browser until the account query has answered; one per
  // workspace at a time. cancelConnect aborts it.
  private oauthFlow: AbortController | null = null;
  // The integrations being reconnected, by API key or OAuth, from the first read until the new
  // status is written. setEnabled and setSourceEnabled refuse them (IntegrationBusyError), as the
  // reconnect writes the status when it ends. A new connection has no row to switch until it is
  // stored, so it needs no entry.
  private readonly reconnecting = new Set<IntegrationId>();
  private readonly signal?: AbortSignal;

  constructor(
    private readonly db: BetterSQLite3Database,
    options: IntegrationServiceOptions,
  ) {
    this.credentials = options.credentials;
    this.providers = options.providers;
    this.oauth = options.oauth ?? null;
    this.signal = options.signal;
    this.logger = options.logger ?? consoleLogger;
    this.now = options.now ?? (() => new Date());
    this.changes = new ChangeListeners<IntegrationChange>('Integration', {
      // the error class only: a listener's message could quote account or item data
      report: (error, change) =>
        this.logger.error(
          `Integration change listener threw change=${change.type} error=${errorClass(error)}`,
        ),
    });
  }

  /*
   * Reaching a provider. The service owns the provider registry and the credential store, so
   * everything that talks to a provider goes through it: sync runs, reattaches, history fetches,
   * the calendar picker's refresh, and any provider feature added later.
   *
   * - A feature of a source type (a calendar feature works with every events source, whatever its
   *   provider) uses withSource for one source or forEachSource for all of them, and gets the
   *   type's part of the provider (SourceParts).
   * - A feature specific to one provider uses withProvider, and gets that provider's own
   *   implementation (ProviderTypes).
   *
   * Each checks the source first (getSourceProvider), gets fresh auth, and moves the integration to
   * needs_reauth when the provider rejects the credentials.
   */

  /**
   * The provider integrations of `providerId` connect and sync through, or null when none is
   * registered.
   */
  getProvider(providerId: Provider): ProviderImpl | null {
    return this.providers.get(providerId) ?? null;
  }

  /**
   * Auth for an integration's provider calls, refreshing an OAuth token about to expire. `signal`
   * stops this caller waiting for a refresh without cancelling it: see CredentialStore.getAuth.
   * Throws IntegrationAuthError for credentials that can't be read or a refresh the provider
   * rejected (which also moves the integration to needs_reauth; see createIntegrationServices).
   * The with* methods call this; a sync run calls it itself, after getSourceProvider.
   */
  getAuth(id: IntegrationId, options: { signal?: AbortSignal } = {}): Promise<Auth> {
    return this.credentials.getAuth(id, options);
  }

  /**
   * Auth to try a provider call again with, after the provider rejected `rejected` (a 401): an
   * OAuth token that expired unrefreshed is refreshed once. Null when only a reconnect helps. See
   * CredentialStore.authAfterRejection. A sync run calls it itself; the with* methods do too.
   */
  authAfterRejection(
    id: IntegrationId,
    rejected: Auth,
    options: { signal?: AbortSignal } = {},
  ): Promise<Auth | null> {
    return this.credentials.authAfterRejection(id, rejected, options);
  }

  /**
   * Whether a source's provider may be asked now, without asking it: the source and its provider,
   * or why not. The source or its integration is off, the integration needs re-authentication,
   * the provider's retry time from a rate-limited run has not passed (syncSkipReason), or no
   * provider is registered for it (unsupported). Reads only. The sync engine uses it before a run,
   * which handles its own failures; anything else uses the with* methods. Throws NotFoundError for
   * an unknown source.
   */
  getSourceProvider(sourceId: ExternalSourceId): SourceProvider | SyncSkipReason {
    const target = readSyncTarget(this.db, sourceId);
    const blocked = syncSkipReason(target, this.now());
    if (blocked) return blocked;
    const provider = this.getProvider(target.provider);
    if (!provider) return SyncSkipReason.UNSUPPORTED;
    return { target, provider };
  }

  /**
   * Runs `call` for one source of `sourceType` with its provider's part for that type (its
   * TaskSource, its CalendarSource) and fresh auth, when getSourceProvider lets it. A source of
   * another type, or whose provider lacks the part, is unsupported. Rejected credentials
   * (IntegrationAuthError from auth or the call) move the integration to needs_reauth, then are
   * rethrown; any other failure is rethrown as it is. Throws NotFoundError for an unknown source.
   */
  async withSource<T extends PartSourceType, R>(
    sourceId: ExternalSourceId,
    sourceType: T,
    call: (context: SourceCall<SourceParts[T]>) => Promise<R>,
    options: ProviderCallOptions = {},
  ): Promise<ProviderCallResult<R>> {
    const found = this.getSourceProvider(sourceId);
    if (typeof found === 'string') return { ok: false, reason: found };
    const { target, provider } = found;
    const source =
      target.sourceType === sourceType ? sourcePartOf(provider, sourceType) : undefined;
    if (source === undefined) return { ok: false, reason: SyncSkipReason.UNSUPPORTED };
    const { integrationId } = target;
    return this.callProvider(integrationId, options.signal, (auth) =>
      call({ sourceId, integrationId, target, source, auth }),
    );
  }

  /**
   * Runs `call` for every source of `sourceType`, whatever its provider, as withSource does for
   * one: all of the workspace's sources of that type, or those of `sourceIds`. They run at once,
   * and apart: one that may not be asked now, or fails, does not stop the others. Resolves each
   * source's outcome by its id: its result, why it was not asked, or what it threw. Never rejects.
   */
  async forEachSource<T extends PartSourceType, R>(
    sourceType: T,
    call: (context: SourceCall<SourceParts[T]>) => Promise<R>,
    options: ProviderCallOptions & { sourceIds?: ExternalSourceId[] } = {},
  ): Promise<Map<ExternalSourceId, SourceOutcome<R>>> {
    const sourceIds =
      options.sourceIds ??
      this.db
        .select({ id: externalSources.id })
        .from(externalSources)
        .where(eq(externalSources.sourceType, sourceType))
        .all()
        .map((row) => row.id);
    const outcomes = await Promise.all(
      [...new Set(sourceIds)].map(
        async (sourceId): Promise<[ExternalSourceId, SourceOutcome<R>]> => {
          try {
            return [sourceId, await this.withSource(sourceId, sourceType, call, options)];
          } catch (error) {
            return [sourceId, { ok: false, error }];
          }
        },
      ),
    );
    return new Map(outcomes);
  }

  /**
   * Runs `call` for one source with its provider's own implementation, for a feature specific to
   * that provider (a GitHub pull request's checks): `providerId`'s type in ProviderTypes, so the
   * call reaches what only that provider has. A source of another provider is unsupported.
   * Otherwise as withSource: the same check first, fresh auth, needs_reauth on rejected
   * credentials. Throws NotFoundError for an unknown source.
   */
  async withProvider<P extends Provider, R>(
    sourceId: ExternalSourceId,
    providerId: P,
    call: (context: ProviderSourceCall<ProviderTypes[P]>) => Promise<R>,
    options: ProviderCallOptions = {},
  ): Promise<ProviderCallResult<R>> {
    const found = this.getSourceProvider(sourceId);
    if (typeof found === 'string') return { ok: false, reason: found };
    const { target } = found;
    if (target.provider !== providerId) return { ok: false, reason: SyncSkipReason.UNSUPPORTED };
    // the registry maps each id to that provider's own implementation
    const provider = found.provider as ProviderTypes[P];
    const { integrationId } = target;
    return this.callProvider(integrationId, options.signal, (auth) =>
      call({ sourceId, integrationId, target, provider, auth }),
    );
  }

  // gets auth and runs the call; rejected credentials move the integration to needs_reauth
  private async callProvider<T>(
    integrationId: IntegrationId,
    signal: AbortSignal | undefined,
    call: (auth: Auth) => Promise<T>,
  ): Promise<ProviderCallResult<T>> {
    try {
      const auth = await this.getAuth(integrationId, { signal });
      try {
        return { ok: true, value: await call(auth) };
      } catch (error) {
        // a 401 may only mean the access token expired unrefreshed: refreshed, the call runs again
        if (!(error instanceof IntegrationAuthError) || signal?.aborted) throw error;
        const fresh = await this.authAfterRejection(integrationId, auth, { signal });
        if (fresh === null) throw error;
        return { ok: true, value: await call(fresh) };
      }
    } catch (error) {
      // only a reconnect fixes rejected credentials
      if (error instanceof IntegrationAuthError) this.markNeedsReauth(integrationId);
      throw error;
    }
  }

  // how each registered provider can be connected, in the registry's order: what the Connect
  // menu offers, which depends on the build (a provider's OAuth client id)
  listProviders(): ProviderAuth[] {
    return [...this.providers.values()].map((provider) => ({
      provider: provider.id,
      authMethods: [...provider.authMethods],
    }));
  }

  list(): Integration[] {
    const rows = this.db
      .select(integrationColumns)
      .from(integrations)
      .orderBy(asc(integrations.createdAt), asc(integrations.id))
      .all();
    return this.withSources(rows);
  }

  getById(id: IntegrationId): Integration {
    const row = this.db
      .select(integrationColumns)
      .from(integrations)
      .where(eq(integrations.id, id))
      .get();
    if (!row) throw new NotFoundError(id);
    const [integration] = this.withSources([row]);
    return integration;
  }

  /**
   * Validates the key with the provider, then stores the integration, its encrypted credentials and
   * one source per type the provider supports, in one transaction. Only the types in
   * `options.enableSources` are switched on (all of them by default). A rejected key throws the provider's
   * IntegrationAuthError and writes nothing.
   */
  async connectWithApiKey(
    providerId: Provider,
    apiKey: string,
    options: ConnectOptions = {},
  ): Promise<Integration> {
    const provider = getProvider(this.providers, providerId);
    if (!provider.authMethods.includes(AuthType.API_KEY)) {
      throw new UnsupportedByProviderError(
        providerId,
        `${providerId} can't be connected with an API key`,
      );
    }
    const enable = sourcesToEnable(provider, options);

    // the network call comes first, so a rejected key leaves nothing behind
    const authenticated = await this.authenticate(provider, { type: AuthType.API_KEY, apiKey });
    return this.store(provider, authenticated, enable);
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
  async connectWithOAuth(providerId: Provider, options: ConnectOptions = {}): Promise<Integration> {
    const provider = getProvider(this.providers, providerId);
    if (!provider.oauth || !provider.authMethods.includes(AuthType.OAUTH)) {
      throw new UnsupportedByProviderError(
        providerId,
        `${providerId} can't be connected with OAuth`,
      );
    }
    if (!this.oauth) throw new OAuthUnavailableError('No OAuth client is configured');
    const enable = sourcesToEnable(provider, options);
    const authenticated = await this.authenticate(provider, { type: AuthType.OAUTH });
    return finishing(authenticated, () => this.store(provider, authenticated, enable));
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
   * switched: setEnabled and setSourceEnabled throw IntegrationBusyError, and so does a second
   * reconnect of it. The new status, and the event's `previous`, are still chosen from the row as
   * it is in the write's transaction, not as it was before the wait, so a status written meanwhile
   * by anything else (the sync engine's markNeedsReauth) is not lost.
   */
  async reconnect(id: IntegrationId, using: ReconnectWith): Promise<Integration> {
    this.signal?.throwIfAborted();
    const row = this.db.select().from(integrations).where(eq(integrations.id, id)).get();
    if (!row) throw new NotFoundError(id);
    const provider = getProvider(this.providers, row.provider);
    if (this.reconnecting.has(id)) throw new IntegrationBusyError(id);

    this.reconnecting.add(id);
    try {
      const authenticated = await this.authenticate(provider, using);
      return await finishing(authenticated, () => this.replaceCredentials(id, row, authenticated));
    } finally {
      this.reconnecting.delete(id);
    }
  }

  // reconnect's write, once the new credentials are validated: the account check, then the
  // credentials and the status in one transaction
  private async replaceCredentials(
    id: IntegrationId,
    row: { accountId: string; accountLabel: string },
    { credentials, account, scopes }: Authenticated,
  ): Promise<Integration> {
    if (account.accountId !== row.accountId) {
      throw new IntegrationAccountMismatchError(id, row.accountLabel, account.label);
    }
    const sealed = await this.credentials.seal(credentials);
    this.signal?.throwIfAborted();

    // synchronous, so nothing changes the row between this read and the write
    const { status, previous } = this.db.transaction((tx) => {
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
      this.credentials.save(id, sealed);
      return { status, previous: current.status };
    });

    if (status === IntegrationStatus.CONNECTED) {
      this.changes.emit({ type: 'status_changed', integrationId: id, status, previous });
    }
    return this.getById(id);
  }

  // Gets credentials from the user, by API key or the provider's OAuth flow, and validates them
  // with the provider's account query. Writes nothing. Only one OAuth flow runs at a time in a
  // workspace: a second one throws ConnectInProgressError.
  private async authenticate(provider: ProviderImpl, using: ReconnectWith): Promise<Authenticated> {
    this.signal?.throwIfAborted();
    if (using.type === AuthType.API_KEY) {
      if (!provider.authMethods.includes(AuthType.API_KEY)) {
        throw new UnsupportedByProviderError(
          provider.id,
          `${provider.id} can't be connected with an API key`,
        );
      }
      const key = using.apiKey.trim();
      if (key === '') throw new InvalidInputError('An API key is required');
      const credentials: ApiKeyCredentials = { type: AuthType.API_KEY, apiKey: key };
      const account = await provider.getAccount(toAuth(credentials), { signal: this.signal });
      this.signal?.throwIfAborted();
      return { credentials, account, scopes: null, finish: () => {} };
    }

    const config = provider.oauth;
    if (!config || !provider.authMethods.includes(AuthType.OAUTH)) {
      throw new UnsupportedByProviderError(
        provider.id,
        `${provider.id} can't be connected with OAuth`,
      );
    }
    if (!this.oauth) throw new OAuthUnavailableError('No OAuth client is configured');
    if (this.oauthFlow) throw new ConnectInProgressError();
    const flow = new AbortController();
    this.oauthFlow = flow;
    try {
      // The flow stops when cancelConnect aborts it (ConnectCancelledError) or the workspace
      // closes (WorkspaceClosedError); the OAuth client and providers reject with the reason of
      // whichever came first. A service built without a workspace has no closing signal.
      const signal = this.signal ? AbortSignal.any([flow.signal, this.signal]) : flow.signal;
      const { tokens, finish } = await this.oauth.authorize(config, { signal });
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
          const oauth = this.oauth;
          await sendRevoke(
            (revokeSignal) => oauth.revoke(config, tokens, { signal: revokeSignal }),
            this.logger,
          );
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
        const account = await provider.getAccount(toAuth(credentials), { signal });
        signal.throwIfAborted();
        // space-separated, as RFC 6749 writes them
        return { credentials, account, scopes: tokens.scopes.join(' '), finish };
      } catch (error) {
        finish(signInFailure(error));
        throw error;
      }
    } finally {
      this.oauthFlow = null;
    }
  }

  // Stores a validated connection: the integration, its encrypted credentials and one source per
  // type the provider supports, in one transaction. The same for every auth method and provider:
  // nothing here is specific to a source type (an events source lists its calendars when it first
  // syncs; see EventSyncer).
  private async store(
    provider: ProviderImpl,
    { credentials, account, scopes }: Authenticated,
    enable: SourceType[],
  ): Promise<Integration> {
    this.signal?.throwIfAborted();
    // checked here for a useful message; the unique constraint catches a connect racing this one
    this.assertNotConnected(provider.id, account.accountId, account.label);
    const sealed = await this.credentials.seal(credentials);
    this.signal?.throwIfAborted();

    let integrationId: IntegrationId;
    let sources: { sourceId: ExternalSourceId; sourceType: SourceType; enabled: boolean }[];
    try {
      ({ integrationId, sources } = this.db.transaction((tx) => {
        const [row] = tx
          .insert(integrations)
          .values({
            provider: provider.id,
            authType: credentials.type,
            accountId: account.accountId,
            accountLabel: account.label,
            scopes,
            status: IntegrationStatus.CONNECTED,
            // the column is not null; save fills it in the same transaction
            credentials: Buffer.alloc(0),
          })
          .returning({ id: integrations.id })
          .all();
        // writes through the same connection, so it commits or rolls back with the insert
        this.credentials.save(row.id, sealed);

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
        this.assertNotConnected(provider.id, account.accountId, account.label);
      }
      throw error;
    }

    this.changes.emit({ type: 'connected', integrationId, sources });
    return this.getById(integrationId);
  }

  /**
   * Disabling switches the integration and all of its sources off, so a disabled integration never
   * has a source that looks on. Enabling a disabled one reconnects it and switches its sources back
   * on: those in `options.enableSources`, or all of them by default. Sources resume from their cursors.
   *
   * One in needs_reauth can be disabled. Enabling it while it needs re-authentication changes
   * nothing: only a reconnect clears that.
   *
   * Throws IntegrationBusyError while the integration is being reconnected.
   */
  setEnabled(id: IntegrationId, enabled: boolean, options: EnableOptions = {}): Integration {
    const row = this.db
      .select({ status: integrations.status, provider: integrations.provider })
      .from(integrations)
      .where(eq(integrations.id, id))
      .get();
    if (!row) throw new NotFoundError(id);
    if (this.reconnecting.has(id)) throw new IntegrationBusyError(id);

    const sources = this.db
      .select({ id: externalSources.id, sourceType: externalSources.sourceType })
      .from(externalSources)
      .where(eq(externalSources.integrationId, id))
      .all();
    const enable = options.enableSources ?? sources.map((source) => source.sourceType);
    const unknown = enable.filter((type) => !sources.some((source) => source.sourceType === type));
    if (unknown.length > 0) {
      throw new UnsupportedByProviderError(
        row.provider,
        `${id} has no ${unknown.join(', ')} source`,
      );
    }

    if (enabled && row.status !== IntegrationStatus.DISABLED) return this.getById(id);
    if (!enabled && row.status === IntegrationStatus.DISABLED) return this.getById(id);

    const status = enabled ? IntegrationStatus.CONNECTED : IntegrationStatus.DISABLED;
    const toggled = this.db.transaction((tx) => {
      tx.update(integrations).set({ status }).where(eq(integrations.id, id)).run();
      const ids = enabled
        ? sources.filter((source) => enable.includes(source.sourceType)).map((source) => source.id)
        : sources.map((source) => source.id);
      if (ids.length === 0) return [];
      return tx
        .update(externalSources)
        .set({ enabled })
        .where(and(inArray(externalSources.id, ids), eq(externalSources.enabled, !enabled)))
        .returning({ id: externalSources.id })
        .all();
    });

    this.changes.emit({ type: 'status_changed', integrationId: id, status, previous: row.status });
    for (const source of toggled) {
      this.changes.emit({
        type: 'source_changed',
        integrationId: id,
        sourceId: source.id,
        enabled,
      });
    }
    return this.getById(id);
  }

  /**
   * Switches one source on or off. A source of a disabled integration can't be switched on: enable
   * the integration, which can switch on just this source through its `enableSources` option.
   * Throws IntegrationBusyError while the integration is being reconnected.
   */
  setSourceEnabled(sourceId: ExternalSourceId, enabled: boolean): ExternalSource {
    const row = this.db
      .select()
      .from(externalSources)
      .where(eq(externalSources.id, sourceId))
      .get();
    if (!row) throw new NotFoundError(sourceId);
    if (this.reconnecting.has(row.integrationId)) throw new IntegrationBusyError(row.integrationId);

    if (row.enabled === enabled) return toSource(row);
    if (enabled) {
      const integration = this.db
        .select({ status: integrations.status })
        .from(integrations)
        .where(eq(integrations.id, row.integrationId))
        .get();
      if (integration?.status === IntegrationStatus.DISABLED) {
        throw new IntegrationDisabledError(row.integrationId);
      }
    }

    const [updated] = this.db
      .update(externalSources)
      .set({ enabled })
      .where(eq(externalSources.id, sourceId))
      .returning()
      .all();
    this.changes.emit({
      type: 'source_changed',
      integrationId: row.integrationId,
      sourceId,
      enabled,
    });
    return toSource(updated);
  }

  /**
   * What disconnecting with "remove synced items" would do: how many mirrored tasks, projects and
   * events would be deleted, and how many kept as local copies. Keeping everything keeps the sum.
   * Reads only; uses the same plan as disconnect, so the two agree.
   */
  previewDisconnect(id: IntegrationId): DisconnectCounts {
    this.getById(id);
    return countPlan(planDisconnect(this.db, id, { keepLocalCopies: false }));
  }

  /**
   * Disconnects an integration and deletes it.
   *
   * 1. Read the credentials for revoking (see prepareRevoke), before the transaction deletes them.
   * 2. In one transaction: delete or detach the mirrored items (see planDisconnect and
   *    applyDisconnect), clear the credentials and delete the integration. The cascade deletes the
   *    sources and nulls `sourceId` on the surviving links and calendars, which keep their
   *    provider, key and URL for the badge.
   * 3. Emit `disconnected` as the transaction's last step: the workspace drops the deleted ids
   *    from search in the same commit, and the scheduler aborts the sources' runs. A run still
   *    going writes nothing after: its source is gone.
   * 4. Revoke the grant at the provider (see sendRevoke). Syncing has stopped by now, so no run
   *    can meet the revoked token. Best effort: a failure never undoes the disconnect.
   */
  async disconnect(id: IntegrationId, options: DisconnectOptions): Promise<DisconnectResult> {
    const { provider, sources } = this.getById(id);
    const sourceIds = sources.map((source) => source.id);

    // 1.
    const revoke = await this.prepareRevoke(id, provider);

    // 2. the plan is made inside the transaction, on the rows as they are when it commits
    const { plan, changed } = this.db.transaction((tx) => {
      const plan = planDisconnect(tx, id, options);
      const changed = applyDisconnect(tx, plan);
      this.credentials.clear(id);
      tx.delete(integrations).where(eq(integrations.id, id)).run();
      // 3.
      this.changes.emit({
        type: 'disconnected',
        integrationId: id,
        sourceIds,
        deleted: plan.deleted,
        changed,
      });
      return { plan, changed };
    });

    // 4.
    const revoked = revoke ? await sendRevoke(revoke, this.logger) : false;
    return { ...countPlan(plan), changed, revoked };
  }

  /**
   * Moves a connected integration to needs_reauth after its credentials were rejected. Its sources
   * keep their flags and cursors; they stop syncing until a reconnect. A disabled integration stays
   * disabled.
   */
  markNeedsReauth(id: IntegrationId): void {
    const result = this.db
      .update(integrations)
      .set({ status: IntegrationStatus.NEEDS_REAUTH })
      .where(and(eq(integrations.id, id), eq(integrations.status, IntegrationStatus.CONNECTED)))
      .run();
    if (result.changes === 0) return;
    this.changes.emit({
      type: 'status_changed',
      integrationId: id,
      status: IntegrationStatus.NEEDS_REAUTH,
      previous: IntegrationStatus.CONNECTED,
    });
  }

  /**
   * Moves every connected integration whose credentials can't be decrypted here to needs_reauth,
   * as a sync run would on its first try. Run when a workspace arrives from another computer
   * (WorkspaceService.import): safeStorage's key stays in the other computer's keychain, so its
   * integrations show as needing sign-in from the start rather than after a failed sync. Returns
   * the ids it moved.
   */
  async markUnreadableNeedsReauth(): Promise<IntegrationId[]> {
    const connected = this.db
      .select({ id: integrations.id })
      .from(integrations)
      .where(eq(integrations.status, IntegrationStatus.CONNECTED))
      .all();
    const moved: IntegrationId[] = [];
    for (const { id } of connected) {
      if (await this.credentials.canDecrypt(id)) continue;
      this.markNeedsReauth(id);
      moved.push(id);
    }
    return moved;
  }

  /**
   * Cancels the OAuth connect or reconnect waiting on the browser, if any: its call rejects with
   * ConnectCancelledError and stores nothing. Returns whether one was running. Once the flow has
   * its tokens and the account, storing them is a database write and can't be cancelled.
   */
  cancelConnect(): boolean {
    const flow = this.oauthFlow;
    flow?.abort(new ConnectCancelledError());
    return flow !== null;
  }

  // returns a function that unsubscribes the listener
  onChange(listener: IntegrationChangeListener): () => void {
    return this.changes.add(listener);
  }

  /**
   * The revocation of the integration's grant, read before disconnect deletes the credentials; see
   * CredentialStore.prepareRevoke. Only a provider that connects through OAuth has a grant to
   * revoke; null for anything else.
   */
  private async prepareRevoke(
    id: IntegrationId,
    providerId: Provider,
  ): Promise<PendingRevoke | null> {
    const config = getProvider(this.providers, providerId).oauth;
    if (!config || !this.oauth) return null;
    return this.credentials.prepareRevoke(id, this.oauth, config);
  }

  private assertNotConnected(provider: Provider, accountId: string, accountLabel: string): void {
    const existing = this.db
      .select({ id: integrations.id })
      .from(integrations)
      .where(and(eq(integrations.provider, provider), eq(integrations.accountId, accountId)))
      .get();
    if (existing) throw new IntegrationAlreadyConnectedError(provider, accountLabel, existing.id);
  }

  private withSources(rows: IntegrationRow[]): Integration[] {
    if (rows.length === 0) return [];
    const sources = this.db
      .select(sourceColumns)
      .from(externalSources)
      .where(
        inArray(
          externalSources.integrationId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(externalSources.sourceType))
      .all();

    return rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      authType: row.authType,
      accountLabel: row.accountLabel,
      status: row.status,
      sources: sources.filter((source) => source.integrationId === row.id).map(toSource),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }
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

// Sends a prepared revocation, giving up after REVOKE_TIMEOUT_MS. Resolves whether the provider
// confirmed it; never throws, and logs no more than the error's name, as a message could quote a
// token.
async function sendRevoke(revoke: PendingRevoke, logger: Logger): Promise<boolean> {
  const controller = new AbortController();
  // the race bounds the wait even for an OAuth client that ignores the signal
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const reason = new ProviderUnavailableError('Revoking timed out');
      controller.abort(reason);
      reject(reason);
    }, REVOKE_TIMEOUT_MS);
  });
  try {
    await Promise.race([revoke(controller.signal), timedOut]);
    return true;
  } catch (error) {
    logger.warn(`Revoking credentials at the provider failed error=${errorClass(error)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// a source row as the API returns it; also used by SyncStateManager
export function toSource(row: StoredSource): ExternalSource {
  return {
    id: row.id,
    sourceType: row.sourceType,
    enabled: row.enabled,
    initialSyncCompleted: row.initialSyncCompletedAt !== null,
    lastSyncedAt: row.lastSyncedAt,
    lastError: row.lastError,
    retryAt: row.retryAt,
  };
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
