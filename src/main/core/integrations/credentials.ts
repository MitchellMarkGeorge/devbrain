import type { IntegrationId } from '@common/ids';
import { AuthType, Provider } from '@common/types';
import { integrations } from '@main/db/schema/integrations';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { WorkspaceScope } from '../scope';
import { untilAborted } from '../shared/abort';
import type { Db } from '../shared/db';
import { IntegrationAuthError, NotFoundError, ProviderUnavailableError } from '../shared/errors';
import { errorClass, type Logger } from '../shared/logger';
import { REVOKE_TIMEOUT_MS, TOKEN_REFRESH_MARGIN_MS } from '../sync/constants';
import { type Auth, toAuth } from './auth';
import { markNeedsReauth } from './commands';
import type { ProviderAccess } from './gate';
import type { OAuthConfig, OAuthTokens } from './oauth/types';

// An integration's credentials: their shapes, the cipher that seals them, and the only code that
// reads or writes integrations.credentials. Tokens never leave this file except as an Auth header
// value handed to a provider adapter, or to the OAuth client that refreshes and revokes them.

// Encrypts secrets at rest. The main process passes one over Electron's async safeStorage API
// (isAsyncEncryptionAvailable, encryptStringAsync, decryptStringAsync); tests pass a reversible
// fake. Core never imports Electron.
export interface SecretCipher {
  isAvailable(): Promise<boolean>;
  encrypt(plain: string): Promise<Buffer>;
  // shouldReEncrypt: the key was rotated or upgraded, so the plain text should be encrypted again
  decrypt(cipher: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

// The cipher a workspace gets when the caller passes none; the app passes one over safeStorage
// (src/main/runtime/safe-storage-cipher.ts). sealCredentials refuses to store anything with
// it, so connecting fails with a clear error and nothing is ever written in the clear.
export const unavailableCipher: SecretCipher = {
  isAvailable: async () => false,
  encrypt: async () => {
    throw new Error('No secret cipher is configured');
  },
  decrypt: async () => {
    throw new Error('No secret cipher is configured');
  },
};

// Encrypted credentials, ready to write. Only sealCredentials makes one.
export type SealedCredentials = Buffer & { readonly __sealed: true };

export interface ApiKeyCredentials {
  type: AuthType.API_KEY;
  apiKey: string;
}

export interface OAuthCredentials {
  type: AuthType.OAUTH;
  accessToken: string;
  refreshToken: string;
  expiresAt: Date | null; // null when the provider gave no lifetime; never refreshed early
}

export type Credentials = ApiKeyCredentials | OAuthCredentials;

// a revocation read and ready to send, from prepareRevoke: it holds the tokens itself, so it still
// works once the integration row is gone. Throws when the provider can't be reached or refuses;
// `signal` cuts the request short
export type PendingRevoke = (signal: AbortSignal) => Promise<void>;

// what reading credentials works with: the row, and the cipher that opens it
type CredentialAccess = Pick<WorkspaceScope, 'db' | 'integrations'>;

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

/**
 * Encrypts credentials, ready to save. Encryption is async and a better-sqlite3 transaction is not,
 * so storing them is two steps: seal before the transaction, then saveCredentials inside it, next to
 * the insert or update it belongs with. Throws IntegrationAuthError when there is no secure storage.
 */
export async function sealCredentials(
  ws: Pick<WorkspaceScope, 'integrations'>,
  credentials: Credentials,
): Promise<SealedCredentials> {
  const { cipher } = ws.integrations;
  if (!(await cipher.isAvailable())) {
    throw new IntegrationAuthError(
      "Secure storage isn't available on this system, so DevBrain can't store credentials",
    );
  }
  return (await cipher.encrypt(serialize(credentials))) as SealedCredentials;
}

export function saveCredentials(
  db: Db,
  integrationId: IntegrationId,
  sealed: SealedCredentials,
): void {
  const result = db
    .update(integrations)
    .set({ credentials: sealed })
    .where(eq(integrations.id, integrationId))
    .run();
  if (result.changes === 0) throw new NotFoundError(integrationId);
}

// leaves an empty blob, which getAuth reports as missing credentials
export function clearCredentials(db: Db, integrationId: IntegrationId): void {
  const result = db
    .update(integrations)
    .set({ credentials: Buffer.alloc(0) })
    .where(eq(integrations.id, integrationId))
    .run();
  if (result.changes === 0) throw new NotFoundError(integrationId);
}

/**
 * Auth for an integration's provider calls. OAuth tokens about to expire are refreshed first, one
 * refresh of an integration at a time: callers share the one running, and one that comes after it
 * uses the tokens it stored.
 *
 * A refresh is shared, so `signal` only stops this caller waiting: getAuth rejects with its reason
 * at once, and the refresh goes on and stores its tokens for the next caller (a provider that
 * rotates refresh tokens has already replaced the old one by the time it answers, so cancelling it
 * could lose the new one). A caller aborted before one starts starts none. A refresh is a job, so
 * closing the workspace waits for the one still running.
 *
 * Throws IntegrationAuthError for credentials that can't be read, or a refresh the provider
 * rejected, which also moves the integration to needs_reauth. The gate calls this; a sync run calls
 * it itself, after sourceProvider.
 */
export async function getAuth(
  ws: ProviderAccess,
  integrationId: IntegrationId,
  options: { signal?: AbortSignal } = {},
): Promise<Auth> {
  const { signal } = options;
  signal?.throwIfAborted();
  const current = await readCredentials(ws, integrationId);
  if (!needsRefresh(current.credentials, ws.now())) return toAuth(current.credentials);

  // stopped waiting before there was a refresh: it is left to whoever still needs it
  signal?.throwIfAborted();
  // The job's own signal is ignored on purpose: a refresh always finishes and stores its tokens,
  // at shutdown too, which waits for it.
  const refreshed = ws.jobs.shared(`refresh:${integrationId}`, async () => {
    // another may have ended since this caller read the credentials
    const latest = await readCredentials(ws, integrationId);
    if (!needsRefresh(latest.credentials, ws.now())) return toAuth(latest.credentials);
    const { provider, blob, credentials } = latest;
    return toAuth(await refresh(ws, integrationId, provider, blob, credentials));
  });
  return untilAborted(refreshed, signal);
}

/**
 * Reads the stored OAuth tokens now and returns a call that revokes them at the provider later, for
 * disconnect: it reads them before its transaction deletes them, and revokes once that has
 * committed. The tokens stay inside the returned call and go from there straight to the OAuth
 * client, as for a refresh. Null for an API key (Linear has no endpoint to revoke one) or
 * credentials that can't be read, which a provider would refuse anyway. Throws NotFoundError for an
 * unknown integration.
 */
export async function prepareRevoke(
  ws: CredentialAccess,
  integrationId: IntegrationId,
  config: OAuthConfig,
): Promise<PendingRevoke | null> {
  let credentials: Credentials;
  try {
    ({ credentials } = await readCredentials(ws, integrationId));
  } catch (error) {
    if (error instanceof IntegrationAuthError) return null;
    throw error;
  }
  if (credentials.type !== AuthType.OAUTH) return null;
  const { accessToken, refreshToken, expiresAt } = credentials;
  return (signal) =>
    ws.integrations.oauth.revoke(
      config,
      { accessToken, refreshToken, expiresAt, scopes: config.scopes },
      { signal },
    );
}

/**
 * Sends a prepared revocation, giving up after REVOKE_TIMEOUT_MS. Resolves whether the provider
 * confirmed it; never throws, and logs no more than the error's class, as a message could quote a
 * token.
 */
export async function sendRevoke(
  revoke: PendingRevoke,
  logger: Pick<Logger, 'warn'>,
): Promise<boolean> {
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

/**
 * Whether the stored credentials can be decrypted and read here, without refreshing or
 * re-encrypting them. False for credentials encrypted on another computer (safeStorage's key
 * stays in that computer's keychain), an empty blob, or a corrupt one. Throws NotFoundError for
 * an unknown integration.
 */
export async function canDecrypt(
  ws: CredentialAccess,
  integrationId: IntegrationId,
): Promise<boolean> {
  const row = ws.db
    .select({ credentials: integrations.credentials })
    .from(integrations)
    .where(eq(integrations.id, integrationId))
    .get();
  if (!row) throw new NotFoundError(integrationId);
  try {
    await decrypt(ws, integrationId, row.credentials);
    return true;
  } catch (error) {
    if (error instanceof IntegrationAuthError) return false;
    throw error;
  }
}

async function readCredentials(
  ws: CredentialAccess,
  integrationId: IntegrationId,
): Promise<{ provider: Provider; blob: Buffer; credentials: Credentials }> {
  const row = ws.db
    .select({ provider: integrations.provider, credentials: integrations.credentials })
    .from(integrations)
    .where(eq(integrations.id, integrationId))
    .get();
  if (!row) throw new NotFoundError(integrationId);

  const { credentials, shouldReEncrypt } = await decrypt(ws, integrationId, row.credentials);
  if (!shouldReEncrypt) return { provider: row.provider, blob: row.credentials, credentials };

  // the key was rotated: store the same credentials under the new key
  const blob = await sealCredentials(ws, credentials);
  replaceCredentials(ws.db, integrationId, row.credentials, blob);
  return { provider: row.provider, blob, credentials };
}

function needsRefresh(credentials: Credentials, now: Date): credentials is OAuthCredentials {
  return (
    credentials.type === AuthType.OAUTH &&
    credentials.expiresAt !== null &&
    credentials.expiresAt.getTime() - now.getTime() <= TOKEN_REFRESH_MARGIN_MS
  );
}

// Refreshes through the provider's OAuth config: a provider gets token refresh by declaring one and
// nothing else
async function refresh(
  ws: ProviderAccess,
  integrationId: IntegrationId,
  providerId: Provider,
  blob: Buffer,
  credentials: OAuthCredentials,
): Promise<OAuthCredentials> {
  const { providers, oauth } = ws.integrations;
  const provider = providers.get(providerId);
  if (!provider?.oauth || !provider.authMethods.includes(AuthType.OAUTH)) {
    throw new IntegrationAuthError(`No token refresh is available for ${providerId}`);
  }

  let tokens: OAuthTokens;
  try {
    tokens = await oauth.refresh(provider.oauth, credentials.refreshToken);
  } catch (error) {
    // a network failure is retried later; a rejected grant only a reconnect can fix
    if (error instanceof IntegrationAuthError) markNeedsReauth(ws, integrationId);
    throw error;
  }
  const refreshed: OAuthCredentials = {
    type: AuthType.OAUTH,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken ?? credentials.refreshToken,
    expiresAt: tokens.expiresAt ?? null,
  };

  replaceCredentials(ws.db, integrationId, blob, await sealCredentials(ws, refreshed));
  return refreshed;
}

// Writes only over the blob the caller started from. A save or clear that landed while a refresh
// or re-encryption was in flight wins; the caller still uses what it has.
function replaceCredentials(
  db: Db,
  integrationId: IntegrationId,
  previous: Buffer,
  next: SealedCredentials,
): void {
  db.update(integrations)
    .set({ credentials: next })
    .where(and(eq(integrations.id, integrationId), eq(integrations.credentials, previous)))
    .run();
}

// Any failure becomes an IntegrationAuthError, so a corrupt or foreign blob asks for a reconnect
// instead of crashing a sync. Parse errors are not attached as the cause: they can quote the input.
async function decrypt(
  ws: Pick<WorkspaceScope, 'integrations'>,
  integrationId: IntegrationId,
  blob: Buffer,
): Promise<{ credentials: Credentials; shouldReEncrypt: boolean }> {
  if (blob.length === 0) {
    throw new IntegrationAuthError(`No credentials are stored for ${integrationId}`);
  }

  let plain: string;
  let shouldReEncrypt: boolean;
  try {
    ({ result: plain, shouldReEncrypt } = await ws.integrations.cipher.decrypt(blob));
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
