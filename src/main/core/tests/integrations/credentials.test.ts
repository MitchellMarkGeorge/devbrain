import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { inspect } from 'node:util';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { IntegrationId } from '@common/ids';
import { integrations } from '@main/db/schema/integrations';
import { createDb, deferred, recordIntegrationChanges, testScope, type TestScope } from '../utils';
import { FakeCipher } from '../__mocks__/fake-cipher';
import type { ApiKeyCredentials, OAuthCredentials } from '../../integrations/credentials';
import type { OAuthClient, OAuthConfig, OAuthTokens } from '../../integrations/oauth/types';
import type { Provider as ProviderImpl } from '../../integrations/providers/provider';
import { AuthType, IntegrationStatus, Provider } from '@common/types';
import {
  IntegrationAuthError,
  NotFoundError,
  ProviderUnavailableError,
  WorkspaceClosedError,
} from '../../shared/errors';
import { TOKEN_REFRESH_MARGIN_MS } from '../../sync/constants';
import { getAuth } from '../../integrations';
import { clearCredentials, saveCredentials, sealCredentials } from '../../integrations/credentials';

const API_KEY = 'lin_api_supersecretkey';
const ACCESS_TOKEN = 'ya29.access-secret';
const REFRESH_TOKEN = '1//refresh-secret';
const NOW = new Date('2026-10-07T12:00:00Z').getTime();
const OAUTH_CONFIG = { tokenUrl: 'https://token.test' } as OAuthConfig;

type Refresher = OAuthClient['refresh'];

// rows go in directly with an empty blob, so nothing here depends on connecting
function insertIntegration(db: BetterSQLite3Database, provider = Provider.LINEAR): IntegrationId {
  const [row] = db
    .insert(integrations)
    .values({
      provider,
      authType: AuthType.API_KEY,
      accountId: `account-${Math.random()}`,
      accountLabel: 'Ada, Acme',
      credentials: Buffer.alloc(0),
    })
    .returning()
    .all();
  return row.id;
}

function storedBlob(db: BetterSQLite3Database, id: IntegrationId): Buffer {
  return db
    .select({ credentials: integrations.credentials })
    .from(integrations)
    .where(eq(integrations.id, id))
    .get()!.credentials;
}

function apiKeyCredentials(apiKey: string): ApiKeyCredentials {
  return { type: AuthType.API_KEY, apiKey };
}

function oauthCredentials(tokens: Omit<OAuthCredentials, 'type'>): OAuthCredentials {
  return { type: AuthType.OAUTH, ...tokens };
}

async function decryptStored(cipher: FakeCipher, db: BetterSQLite3Database, id: IntegrationId) {
  return JSON.parse((await cipher.decrypt(storedBlob(db, id))).result);
}

describe('Credentials — storage', () => {
  let db: BetterSQLite3Database;
  let cipher: FakeCipher;
  let ws: TestScope;
  let id: IntegrationId;

  beforeEach(() => {
    db = createDb();
    cipher = new FakeCipher();
    ws = testScope(db, { integrations: { cipher } });
    id = insertIntegration(db);
  });

  it('round-trips an API key', async () => {
    saveCredentials(ws.db, id, await sealCredentials(ws, apiKeyCredentials(API_KEY)));
    expect(await getAuth(ws, id)).toEqual({ authorization: API_KEY });
  });

  it('round-trips OAuth credentials as a bearer header', async () => {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const credentials = oauthCredentials({
      accessToken: ACCESS_TOKEN,
      refreshToken: REFRESH_TOKEN,
      expiresAt,
    });
    saveCredentials(ws.db, id, await sealCredentials(ws, credentials));
    expect(await getAuth(ws, id)).toEqual({ authorization: `Bearer ${ACCESS_TOKEN}` });
    expect((await decryptStored(cipher, db, id)).expiresAt).toBe(expiresAt.toISOString());
  });

  it('does not store the plain key', async () => {
    saveCredentials(ws.db, id, await sealCredentials(ws, apiKeyCredentials(API_KEY)));
    const blob = storedBlob(db, id);
    expect(blob.length).toBeGreaterThan(0);
    expect(blob.includes(API_KEY)).toBe(false);
    expect(blob.toString('utf8')).not.toContain(API_KEY);
  });

  it('refuses to seal when the cipher is unavailable, and leaves the row alone', async () => {
    cipher.available = false;
    const sealing = sealCredentials(ws, apiKeyCredentials(API_KEY));
    await expect(sealing).rejects.toThrow(IntegrationAuthError);
    await expect(sealing).rejects.toThrow(/Secure storage/);
    expect(storedBlob(db, id).length).toBe(0);
  });

  it('saves inside a caller transaction, and rolls back with it', async () => {
    const sealed = await sealCredentials(ws, apiKeyCredentials(API_KEY));
    expect(() =>
      db.transaction(() => {
        saveCredentials(ws.db, id, sealed);
        throw new Error('connect failed');
      }),
    ).toThrow('connect failed');
    expect(storedBlob(db, id).length).toBe(0);

    db.transaction(() => saveCredentials(ws.db, id, sealed));
    expect(await getAuth(ws, id)).toEqual({ authorization: API_KEY });
  });

  it('throws NotFoundError for an unknown integration', async () => {
    const missing = 'int_missing' as IntegrationId;
    const sealed = await sealCredentials(ws, apiKeyCredentials(API_KEY));
    expect(() => saveCredentials(ws.db, missing, sealed)).toThrow(NotFoundError);
    expect(() => clearCredentials(ws.db, missing)).toThrow(NotFoundError);
    await expect(getAuth(ws, missing)).rejects.toThrow(NotFoundError);
  });

  it('clears credentials, after which getAuth asks for a reconnect', async () => {
    saveCredentials(ws.db, id, await sealCredentials(ws, apiKeyCredentials(API_KEY)));
    clearCredentials(ws.db, id);
    expect(storedBlob(db, id).length).toBe(0);
    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
  });

  it('re-encrypts a blob under a rotated key on read', async () => {
    saveCredentials(ws.db, id, await sealCredentials(ws, apiKeyCredentials(API_KEY)));
    const before = storedBlob(db, id);
    cipher.keyVersion = 2;

    expect(await getAuth(ws, id)).toEqual({ authorization: API_KEY });
    const after = storedBlob(db, id);
    expect(after.equals(before)).toBe(false);
    expect(await cipher.decrypt(after)).toEqual({
      result: JSON.stringify({ type: 'api_key', apiKey: API_KEY }),
      shouldReEncrypt: false,
    });
  });
});

describe('Credentials — corrupt blobs', () => {
  let db: BetterSQLite3Database;
  let cipher: FakeCipher;
  let ws: TestScope;
  let id: IntegrationId;

  function setBlob(blob: Buffer) {
    db.update(integrations).set({ credentials: blob }).where(eq(integrations.id, id)).run();
  }

  beforeEach(() => {
    db = createDb();
    cipher = new FakeCipher();
    ws = testScope(db, { integrations: { cipher } });
    id = insertIntegration(db);
  });

  it('raises IntegrationAuthError for a blob that does not decrypt', async () => {
    setBlob(Buffer.from('not ciphertext'));
    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
  });

  it('raises IntegrationAuthError for ciphertext that is not JSON, without quoting it', async () => {
    setBlob(await cipher.encrypt(`{"apiKey":"${API_KEY}"`));
    const error = await getAuth(ws, id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IntegrationAuthError);
    expect(inspect(error)).not.toContain(API_KEY);
  });

  it('raises IntegrationAuthError for JSON of the wrong shape', async () => {
    setBlob(await cipher.encrypt(JSON.stringify({ type: 'api_key' })));
    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
    setBlob(await cipher.encrypt(JSON.stringify({ type: 'password', password: 'x' })));
    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
    setBlob(
      await cipher.encrypt(
        JSON.stringify({ type: 'oauth', accessToken: 'a', refreshToken: 'r', expiresAt: 'soon' }),
      ),
    );
    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
  });
});

describe('Credentials — refresh', () => {
  let db: BetterSQLite3Database;
  let cipher: FakeCipher;
  let now: number;
  let id: IntegrationId;
  let logger: Record<'info' | 'warn' | 'error', Mock>;

  // a scope whose Google provider refreshes through `refresher`; without one, it declares no OAuth
  function scopeWith(refresher?: Refresher) {
    const oauth: OAuthClient = {
      authorize: () => Promise.reject(new Error('no sign-in expected')),
      refresh: refresher ?? (() => Promise.reject(new Error('no refresh expected'))),
      revoke: async () => {},
    };
    const provider: ProviderImpl = {
      id: Provider.GOOGLE_CALENDAR,
      supports: [],
      authMethods: [refresher ? AuthType.OAUTH : AuthType.API_KEY],
      oauth: refresher && OAUTH_CONFIG,
      getAccount: () => Promise.reject(new Error('no account query expected')),
    };
    return testScope(db, {
      integrations: { cipher, oauth, providers: new Map([[provider.id, provider]]) },
      now: () => new Date(now),
      logger,
    });
  }

  async function saveToken(ws: TestScope, expiresInMs: number | null) {
    const credentials = oauthCredentials({
      accessToken: ACCESS_TOKEN,
      refreshToken: REFRESH_TOKEN,
      expiresAt: expiresInMs === null ? null : new Date(now + expiresInMs),
    });
    saveCredentials(ws.db, id, await sealCredentials(ws, credentials));
  }

  beforeEach(() => {
    db = createDb();
    cipher = new FakeCipher();
    now = NOW;
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    id = insertIntegration(db, Provider.GOOGLE_CALENDAR);
  });

  it('does not refresh a token with more than the margin left', async () => {
    const refresher = vi.fn<Refresher>();
    const ws = scopeWith(refresher);
    await saveToken(ws, TOKEN_REFRESH_MARGIN_MS + 1000);
    expect(await getAuth(ws, id)).toEqual({ authorization: `Bearer ${ACCESS_TOKEN}` });
    await saveToken(ws, null);
    expect(await getAuth(ws, id)).toEqual({ authorization: `Bearer ${ACCESS_TOKEN}` });
    expect(refresher).not.toHaveBeenCalled();
  });

  it('refreshes a token inside the margin and stores the result', async () => {
    const expiresAt = new Date(NOW + 60 * 60 * 1000);
    const refresher = vi.fn<Refresher>().mockResolvedValue({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      expiresAt,
      scopes: [],
    });
    const ws = scopeWith(refresher);
    await saveToken(ws, TOKEN_REFRESH_MARGIN_MS);

    expect(await getAuth(ws, id)).toEqual({ authorization: 'Bearer new-access' });
    expect(refresher).toHaveBeenCalledWith(OAUTH_CONFIG, REFRESH_TOKEN);
    expect(await decryptStored(cipher, db, id)).toEqual({
      type: 'oauth',
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      expiresAt: expiresAt.toISOString(),
    });

    // the stored token is now fresh, so the next call does not refresh
    expect(await getAuth(ws, id)).toEqual({ authorization: 'Bearer new-access' });
    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('keeps the old refresh token when the response omits one', async () => {
    const ws = scopeWith(async () => ({ accessToken: 'new-access', expiresAt: null, scopes: [] }));
    await saveToken(ws, -1000);
    await getAuth(ws, id);
    expect((await decryptStored(cipher, db, id)).refreshToken).toBe(REFRESH_TOKEN);
  });

  it('refreshes once when two callers ask at the same time', async () => {
    const pending = deferred<OAuthTokens>();
    const refresher = vi.fn<Refresher>().mockReturnValue(pending.promise);
    const ws = scopeWith(refresher);
    await saveToken(ws, 1000);

    const first = getAuth(ws, id);
    const second = getAuth(ws, id);
    await vi.waitFor(() => expect(refresher).toHaveBeenCalledTimes(1));
    pending.resolve({
      accessToken: 'new-access',
      expiresAt: new Date(NOW + 60 * 60 * 1000),
      scopes: [],
    });

    expect(await Promise.all([first, second])).toEqual([
      { authorization: 'Bearer new-access' },
      { authorization: 'Bearer new-access' },
    ]);
    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('stops an aborted caller waiting at once, and lets the refresh store its tokens', async () => {
    const pending = deferred<OAuthTokens>();
    const refresher = vi.fn<Refresher>().mockReturnValue(pending.promise);
    const ws = scopeWith(refresher);
    await saveToken(ws, 1000);

    const controller = new AbortController();
    const aborted = getAuth(ws, id, { signal: controller.signal });
    const waiting = getAuth(ws, id);
    await vi.waitFor(() => expect(refresher).toHaveBeenCalledTimes(1));
    const reason = new Error('closing');
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);

    // the shared refresh goes on: the caller still waiting gets its tokens, and they are stored
    let idle = false;
    const whenIdle = ws.jobs.shutdown().then(() => (idle = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(idle).toBe(false);
    pending.resolve({
      accessToken: 'new-access',
      expiresAt: new Date(NOW + 60 * 60 * 1000),
      scopes: [],
    });
    expect(await waiting).toEqual({ authorization: 'Bearer new-access' });
    await whenIdle;
    expect((await decryptStored(cipher, db, id)).accessToken).toBe('new-access');
    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('starts no refresh for a caller aborted while it was queued', async () => {
    const first = deferred<OAuthTokens>();
    const refresher = vi
      .fn<Refresher>()
      .mockReturnValueOnce(first.promise)
      .mockRejectedValue(new Error('not expected'));
    const ws = scopeWith(refresher);
    await saveToken(ws, 1000);

    const running = getAuth(ws, id);
    const controller = new AbortController();
    const queued = getAuth(ws, id, { signal: controller.signal });
    await vi.waitFor(() => expect(refresher).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(queued).rejects.toThrow();
    // a refresh that fails stores nothing, so a queued caller would refresh again were it run
    first.resolve({ accessToken: 'new-access', expiresAt: new Date(now - 1), scopes: [] });
    await running;
    await ws.jobs.shutdown();

    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('refuses at once with a signal already aborted', async () => {
    const refresher = vi.fn<Refresher>();
    const ws = scopeWith(refresher);
    await saveToken(ws, 0);
    const controller = new AbortController();
    controller.abort();

    await expect(getAuth(ws, id, { signal: controller.signal })).rejects.toThrow();
    expect(refresher).not.toHaveBeenCalled();
  });

  it('refreshes each integration independently', async () => {
    const other = insertIntegration(db, Provider.GOOGLE_CALENDAR);
    const refresher = vi
      .fn<Refresher>()
      .mockResolvedValue({ accessToken: 'new-access', scopes: [] });
    const ws = scopeWith(refresher);
    await saveToken(ws, 0);
    const credentials = oauthCredentials({ accessToken: 'a', refreshToken: 'r', expiresAt: null });
    saveCredentials(ws.db, other, await sealCredentials(ws, credentials));

    await Promise.all([getAuth(ws, id), getAuth(ws, other)]);
    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('passes a failed refresh on, and lets the next caller try again', async () => {
    const refresher = vi
      .fn<Refresher>()
      .mockRejectedValueOnce(new IntegrationAuthError('invalid_grant'))
      .mockResolvedValueOnce({ accessToken: 'new-access', scopes: [] });
    const ws = scopeWith(refresher);
    await saveToken(ws, 0);

    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
    expect((await decryptStored(cipher, db, id)).accessToken).toBe(ACCESS_TOKEN);
    expect(await getAuth(ws, id)).toEqual({ authorization: 'Bearer new-access' });
  });

  function statusOf(integrationId: IntegrationId): IntegrationStatus {
    return db.select().from(integrations).where(eq(integrations.id, integrationId)).get()!.status;
  }

  it('moves the integration to needs_reauth when the provider rejects a refresh', async () => {
    const refresher = vi
      .fn<Refresher>()
      .mockRejectedValue(new IntegrationAuthError('invalid_grant'));
    const ws = scopeWith(refresher);
    const changes = recordIntegrationChanges(ws);
    await saveToken(ws, 0);

    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
    expect(statusOf(id)).toBe(IntegrationStatus.NEEDS_REAUTH);
    expect(changes).toEqual([
      {
        area: 'integration',
        type: 'status_changed',
        integrationId: id,
        status: IntegrationStatus.NEEDS_REAUTH,
        previous: IntegrationStatus.CONNECTED,
      },
    ]);
  });

  it('leaves the integration connected when the provider is only unreachable', async () => {
    const refresher = vi.fn<Refresher>().mockRejectedValue(new ProviderUnavailableError('down'));
    const ws = scopeWith(refresher);
    const changes = recordIntegrationChanges(ws);
    await saveToken(ws, 0);

    await expect(getAuth(ws, id)).rejects.toThrow(ProviderUnavailableError);
    expect(statusOf(id)).toBe(IntegrationStatus.CONNECTED);
    expect(changes).toEqual([]);
  });

  it('passes the rejection on when a listener throws', async () => {
    const refresher = vi
      .fn<Refresher>()
      .mockRejectedValue(new IntegrationAuthError('invalid_grant'));
    const ws = scopeWith(refresher);
    ws.changes.add(() => {
      throw new Error('boom');
    });
    await saveToken(ws, 0);

    await expect(getAuth(ws, id)).rejects.toThrow('invalid_grant');
    expect(logger.error).toHaveBeenCalledWith('Test change listener threw error=Error');
  });

  it('shares a failed refresh between the callers waiting on it, asking the provider once', async () => {
    const pending = deferred<OAuthTokens>();
    const refresher = vi.fn<Refresher>().mockReturnValue(pending.promise);
    const ws = scopeWith(refresher);
    await saveToken(ws, 0);

    const both = [getAuth(ws, id), getAuth(ws, id)].map((auth) =>
      expect(auth).rejects.toThrow('down'),
    );
    await vi.waitFor(() => expect(refresher).toHaveBeenCalled());
    pending.reject(new ProviderUnavailableError(`down ${REFRESH_TOKEN}`));
    await Promise.all(both);

    expect(refresher).toHaveBeenCalledTimes(1);
    // by its class only: the message could quote a token
    expect(logger.error.mock.calls).toEqual([
      [`Job refresh:${id} failed error=ProviderUnavailableError`],
    ]);
  });

  it('starts no refresh for a caller aborted while its credentials were being read', async () => {
    const refresher = vi.fn<Refresher>();
    const ws = scopeWith(refresher);
    await saveToken(ws, 0);
    const controller = new AbortController();
    const reason = new Error('closing');

    const auth = getAuth(ws, id, { signal: controller.signal });
    controller.abort(reason);

    await expect(auth).rejects.toBe(reason);
    expect(refresher).not.toHaveBeenCalled();
  });

  it('finishes a refresh the workspace closes on, stores its tokens, and refuses a later one', async () => {
    const pending = deferred<OAuthTokens>();
    const refresher = vi.fn<Refresher>().mockReturnValue(pending.promise);
    const ws = scopeWith(refresher);
    await saveToken(ws, 0);

    const auth = getAuth(ws, id);
    await vi.waitFor(() => expect(refresher).toHaveBeenCalled());
    const closed = ws.jobs.shutdown();
    await expect(getAuth(ws, id)).rejects.toThrow(WorkspaceClosedError);
    pending.resolve({
      accessToken: 'new-access',
      refreshToken: 'rotated',
      expiresAt: null,
      scopes: [],
    });
    await closed;

    expect(await auth).toEqual({ authorization: 'Bearer new-access' });
    expect((await decryptStored(cipher, db, id)).refreshToken).toBe('rotated');
    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('raises IntegrationAuthError when the provider has no refresher', async () => {
    const ws = scopeWith();
    await saveToken(ws, 0);
    await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
  });

  it('does not overwrite credentials saved while a refresh was out', async () => {
    const pending = deferred<OAuthTokens>();
    const refresher = vi.fn<Refresher>().mockReturnValue(pending.promise);
    const ws = scopeWith(refresher);
    await saveToken(ws, 0);

    const auth = getAuth(ws, id);
    await vi.waitFor(() => expect(refresher).toHaveBeenCalled());
    // a reconnect lands before the refresh returns
    const reconnected = oauthCredentials({
      accessToken: 'reconnected',
      refreshToken: 'r2',
      expiresAt: null,
    });
    saveCredentials(ws.db, id, await sealCredentials(ws, reconnected));
    pending.resolve({ accessToken: 'new-access', scopes: [] });

    expect(await auth).toEqual({ authorization: 'Bearer new-access' });
    expect((await decryptStored(cipher, db, id)).accessToken).toBe('reconnected');
  });
});
