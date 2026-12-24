import { IntegrationId } from '@common/ids';
import { integrations } from '@main/db/schema/integrations';
import { and, eq } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { ChangeListener, ChangeListeners } from '../shared/changes';
import type { Logger } from '../shared/logger';
import { IntegrationAuthError, NotFoundError } from '../shared/errors';
import { TOKEN_REFRESH_MARGIN_MS } from '../sync/constants';
import { Auth, toAuth } from './auth';
import {
  Credentials,
  OAuthCredentials,
  PendingRevoke,
  RefreshedTokens,
  SealedCredentials,
  SecretCipher,
  TokenRefresher,
} from './credentials';
import { OAuthClient, OAuthConfig } from './oauth/types';
import { AuthType, Provider } from '@common/types';

// What happened to an integration's credentials, for in-process subscribers: a provider that
// rejects a refresh moves the integration to needs_reauth (see createIntegrationServices). Ids
// only, never tokens.
export type CredentialChange = { type: 'refresh_rejected'; integrationId: IntegrationId };

export interface CredentialStoreOptions {
  cipher: SecretCipher;
  refreshers?: Partial<Record<Provider, TokenRefresher>>;
  now?: () => number; // injected for tests
  // where a failing change listener is logged, by its error class; defaults to the console
  logger?: Pick<Logger, 'error'>;
}

// the decrypted JSON; times are ISO strings, as JSON has no dates
const storedCredentialsSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(AuthType.API_KEY), apiKey: z.string().min(1) }),
  z.object({
    type: z.literal(AuthType.OAUTH),
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    expiresAt: z.iso.datetime().nullable(),
  }),
]);

function serialize(credentials: Credentials): string {
  // fields are picked by hand, so only these are stored and expiresAt is written as an ISO string
  const stored: z.input<typeof storedCredentialsSchema> =
    credentials.type === AuthType.API_KEY
      ? { type: credentials.type, apiKey: credentials.apiKey }
      : {
          type: credentials.type,
          accessToken: credentials.accessToken,
          refreshToken: credentials.refreshToken,
          expiresAt: credentials.expiresAt?.toISOString() ?? null,
        };
  return JSON.stringify(stored);
}

// The only code that reads or writes integrations.credentials. Tokens never leave this class except
// as an Auth header value handed to a provider adapter.
export class CredentialStore {
  private readonly cipher: SecretCipher;
  private readonly refreshers: Partial<Record<Provider, TokenRefresher>>;
  private readonly changes: ChangeListeners<CredentialChange>;
  private readonly now: () => number;
  // per-integration tail of the refresh queue, so two callers never refresh the same token at once
  private readonly locks = new Map<IntegrationId, Promise<unknown>>();
  // the Auth authAfterRejection last got by refreshing, per integration
  private readonly refreshedAfterRejection = new Map<IntegrationId, string>();

  constructor(
    private readonly db: BetterSQLite3Database,
    options: CredentialStoreOptions,
  ) {
    this.cipher = options.cipher;
    this.refreshers = options.refreshers ?? {};
    this.now = options.now ?? Date.now;
    this.changes = new ChangeListeners<CredentialChange>('Credential', { logger: options.logger });
  }

  // returns a function that unsubscribes the listener
  onChange(listener: ChangeListener<CredentialChange>): () => void {
    return this.changes.add(listener);
  }

  // Encryption is async and a better-sqlite3 transaction is not, so saving is two steps: seal
  // before the transaction, then save inside it, next to the insert or update it belongs with.
  async seal(credentials: Credentials): Promise<SealedCredentials> {
    if (!(await this.cipher.isAvailable())) {
      throw new IntegrationAuthError(
        "Secure storage isn't available on this system, so DevBrain can't store credentials",
      );
    }
    return (await this.cipher.encrypt(serialize(credentials))) as SealedCredentials;
  }

  save(integrationId: IntegrationId, sealed: SealedCredentials): void {
    const result = this.db
      .update(integrations)
      .set({ credentials: sealed })
      .where(eq(integrations.id, integrationId))
      .run();
    if (result.changes === 0) throw new NotFoundError(integrationId);
  }

  // leaves an empty blob, which getAuth reports as missing credentials
  clear(integrationId: IntegrationId): void {
    const result = this.db
      .update(integrations)
      .set({ credentials: Buffer.alloc(0) })
      .where(eq(integrations.id, integrationId))
      .run();
    if (result.changes === 0) throw new NotFoundError(integrationId);
  }

  /**
   * Auth for the integration's provider calls. OAuth tokens about to expire are refreshed first,
   * one refresh of an integration at a time: a caller that waited in the queue uses the tokens the
   * refresh before it stored.
   *
   * A refresh is shared, so `signal` only stops this caller waiting: getAuth rejects with its
   * reason at once, and the refresh goes on and stores its tokens for the next caller (a provider
   * that rotates refresh tokens has already replaced the old one by the time it answers, so
   * cancelling it could lose the new one). A caller aborted while still queued starts no refresh
   * of its own. whenIdle waits for the refreshes still running.
   */
  async getAuth(
    integrationId: IntegrationId,
    options: { signal?: AbortSignal } = {},
  ): Promise<Auth> {
    const { signal } = options;
    signal?.throwIfAborted();
    const current = await this.read(integrationId);
    if (!this.needsRefresh(current.credentials)) return toAuth(current.credentials);

    const queued = this.withLock(integrationId, async () => {
      // stopped waiting before its turn: the refresh is left to whoever still needs it
      signal?.throwIfAborted();
      // another caller may have refreshed while this one waited for the lock
      const latest = await this.read(integrationId);
      if (!this.needsRefresh(latest.credentials)) return toAuth(latest.credentials);
      const { provider, blob, credentials } = latest;
      return toAuth(await this.refresh(integrationId, provider, blob, credentials));
    });
    return untilAborted(queued, signal);
  }

  /**
   * Auth to try again with after the provider rejected `rejected` (a 401), or null when there is
   * none and only a reconnect helps. getAuth refreshes by the stored expiry and this computer's
   * clock, so a token can expire unrefreshed: during a long run, across a sleep, after the clock
   * was set back, or when the provider gave no expiry. Such a token says nothing about the grant,
   * so it is refreshed once here, under the same lock as any refresh. Null for an API key, and for
   * a token this method itself got by refreshing: one rejected straight after a refresh is not the
   * token's age. A caller that waited while another refreshed gets the tokens it stored. Throws as
   * getAuth does: IntegrationAuthError when the refresh is rejected.
   */
  async authAfterRejection(
    integrationId: IntegrationId,
    rejected: Auth,
    options: { signal?: AbortSignal } = {},
  ): Promise<Auth | null> {
    const { signal } = options;
    signal?.throwIfAborted();
    if (this.refreshedAfterRejection.get(integrationId) === rejected.authorization) return null;

    const queued = this.withLock(integrationId, async () => {
      signal?.throwIfAborted();
      const { provider, blob, credentials } = await this.read(integrationId);
      if (credentials.type !== AuthType.OAUTH) return null;
      const stored = toAuth(credentials);
      // refreshed, or replaced by a reconnect, since the rejected token was read
      if (stored.authorization !== rejected.authorization) return stored;
      const auth = toAuth(await this.refresh(integrationId, provider, blob, credentials));
      this.refreshedAfterRejection.set(integrationId, auth.authorization);
      return auth;
    });
    return untilAborted(queued, signal);
  }

  /** Resolves once no refresh is running or queued, e.g. before the database is closed. */
  async whenIdle(): Promise<void> {
    while (this.locks.size > 0) await Promise.all(this.locks.values());
  }

  /**
   * Reads the stored OAuth tokens now and returns a call that revokes them at the provider later,
   * for IntegrationService.disconnect: it reads them before its transaction deletes them, and
   * revokes once that has committed. The tokens stay inside the returned call and go from there
   * straight to `oauth`, as for a refresh. Null for an API key (Linear has no endpoint to revoke
   * one) or credentials that can't be read, which a provider would refuse anyway. Throws
   * NotFoundError for an unknown integration.
   */
  async prepareRevoke(
    integrationId: IntegrationId,
    oauth: OAuthClient,
    config: OAuthConfig,
  ): Promise<PendingRevoke | null> {
    let credentials: Credentials;
    try {
      ({ credentials } = await this.read(integrationId));
    } catch (error) {
      if (error instanceof IntegrationAuthError) return null;
      throw error;
    }
    if (credentials.type !== AuthType.OAUTH) return null;
    const { accessToken, refreshToken, expiresAt } = credentials;
    return (signal) =>
      oauth.revoke(
        config,
        { accessToken, refreshToken, expiresAt, scopes: config.scopes },
        { signal },
      );
  }

  /**
   * Whether the stored credentials can be decrypted and read here, without refreshing or
   * re-encrypting them. False for credentials encrypted on another computer (safeStorage's key
   * stays in that computer's keychain), an empty blob, or a corrupt one. Throws NotFoundError for
   * an unknown integration.
   */
  async canDecrypt(integrationId: IntegrationId): Promise<boolean> {
    const row = this.db
      .select({ credentials: integrations.credentials })
      .from(integrations)
      .where(eq(integrations.id, integrationId))
      .get();
    if (!row) throw new NotFoundError(integrationId);
    try {
      await this.decrypt(integrationId, row.credentials);
      return true;
    } catch (error) {
      if (error instanceof IntegrationAuthError) return false;
      throw error;
    }
  }

  private async read(integrationId: IntegrationId): Promise<{
    provider: Provider;
    blob: Buffer;
    credentials: Credentials;
  }> {
    const row = this.db
      .select({ provider: integrations.provider, credentials: integrations.credentials })
      .from(integrations)
      .where(eq(integrations.id, integrationId))
      .get();
    if (!row) throw new NotFoundError(integrationId);

    const { credentials, shouldReEncrypt } = await this.decrypt(integrationId, row.credentials);
    if (!shouldReEncrypt) return { provider: row.provider, blob: row.credentials, credentials };

    // the key was rotated: store the same credentials under the new key
    const blob = await this.seal(credentials);
    this.replace(integrationId, row.credentials, blob);
    return { provider: row.provider, blob, credentials };
  }

  private needsRefresh(credentials: Credentials): credentials is OAuthCredentials {
    return (
      credentials.type === AuthType.OAUTH &&
      credentials.expiresAt !== null &&
      credentials.expiresAt.getTime() - this.now() <= TOKEN_REFRESH_MARGIN_MS
    );
  }

  private async refresh(
    integrationId: IntegrationId,
    provider: Provider,
    blob: Buffer,
    credentials: OAuthCredentials,
  ): Promise<OAuthCredentials> {
    const refresher = this.refreshers[provider];
    if (!refresher) {
      throw new IntegrationAuthError(`No token refresh is available for ${provider}`);
    }

    let tokens: RefreshedTokens;
    try {
      tokens = await refresher(credentials.refreshToken);
    } catch (error) {
      // a network failure is retried later; a rejected grant only a reconnect can fix
      if (error instanceof IntegrationAuthError) {
        this.changes.emit({ type: 'refresh_rejected', integrationId });
      }
      throw error;
    }
    const refreshed: OAuthCredentials = {
      type: AuthType.OAUTH,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? credentials.refreshToken,
      expiresAt: tokens.expiresAt ?? null,
    };

    this.replace(integrationId, blob, await this.seal(refreshed));
    return refreshed;
  }

  // Writes only over the blob the caller started from. A save or clear that landed while a refresh
  // or re-encryption was in flight wins; the caller still uses what it has.
  private replace(integrationId: IntegrationId, previous: Buffer, next: SealedCredentials): void {
    this.db
      .update(integrations)
      .set({ credentials: next })
      .where(and(eq(integrations.id, integrationId), eq(integrations.credentials, previous)))
      .run();
  }

  // Any failure becomes an IntegrationAuthError, so a corrupt or foreign blob asks for a reconnect
  // instead of crashing a sync. Parse errors are not attached as the cause: they can quote the input.
  private async decrypt(
    integrationId: IntegrationId,
    blob: Buffer,
  ): Promise<{ credentials: Credentials; shouldReEncrypt: boolean }> {
    if (blob.length === 0) {
      throw new IntegrationAuthError(`No credentials are stored for ${integrationId}`);
    }

    let plain: string;
    let shouldReEncrypt: boolean;
    try {
      ({ result: plain, shouldReEncrypt } = await this.cipher.decrypt(blob));
    } catch (error) {
      throw new IntegrationAuthError(`Stored credentials for ${integrationId} can't be decrypted`, {
        cause: error,
      });
    }

    let json: unknown;
    try {
      json = JSON.parse(plain);
    } catch {
      throw new IntegrationAuthError(`Stored credentials for ${integrationId} are unreadable`);
    }

    const parsed = storedCredentialsSchema.safeParse(json);
    if (!parsed.success) {
      throw new IntegrationAuthError(`Stored credentials for ${integrationId} are unreadable`);
    }

    const stored = parsed.data;
    const credentials: Credentials =
      stored.type === AuthType.API_KEY
        ? stored
        : { ...stored, expiresAt: stored.expiresAt === null ? null : new Date(stored.expiresAt) };
    return { credentials, shouldReEncrypt };
  }

  private async withLock<T>(integrationId: IntegrationId, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(integrationId) ?? Promise.resolve();
    const run = previous.then(fn);
    // the queue moves on whether this run succeeds or fails
    const tail = run.catch(() => undefined);
    this.locks.set(integrationId, tail);
    try {
      return await run;
    } finally {
      if (this.locks.get(integrationId) === tail) this.locks.delete(integrationId);
    }
  }
}

// `promise`, or the signal's reason once it aborts, whichever comes first; the promise runs on
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}
