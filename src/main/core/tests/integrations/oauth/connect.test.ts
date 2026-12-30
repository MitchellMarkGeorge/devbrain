import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { IntegrationId } from '@common/ids';
import { integrations } from '@main/db/schema/integrations';
import { createDb, deferred, recordIntegrationChanges, testScope } from '../../utils';
import { FakeCipher } from '../../__mocks__/fake-cipher';
import { Auth } from '../../../integrations/auth';
import { OAuthClient, OAuthConfig, OpenExternal } from '../../../integrations/oauth/types';
import { ExternalAccount, Provider } from '../../../integrations/providers/provider';
import { createProviderRegistry, ProviderRegistry } from '../../../integrations/providers/registry';
import { AuthType, IntegrationStatus, Provider as ProviderId, SourceType } from '@common/types';
import {
  ConnectCancelledError,
  ConnectInProgressError,
  IntegrationAccountMismatchError,
  IntegrationAlreadyConnectedError,
  IntegrationAuthError,
  IntegrationScopeError,
  ProviderUnavailableError,
  UnsafeUrlError,
  WorkspaceClosedError,
} from '../../../shared/errors';
import { REVOKE_TIMEOUT_MS, TOKEN_REFRESH_MARGIN_MS } from '../../../sync/constants';
import { REQUIRED_SCOPES, SCOPES } from '../../../integrations/providers/google-calendar';
import grantedFixture from '../fixtures/google-calendar/token-granted.json';
import eventsUntickedFixture from '../fixtures/google-calendar/token-events-unticked.json';
import calendarListUntickedFixture from '../fixtures/google-calendar/token-calendar-list-unticked.json';
import { FakeAuthServer, fakeBrowser } from './fake-auth-server';
import {
  cancelConnect,
  connectWithApiKey,
  connectWithOAuth,
  createIntegrationAccess,
  getAuth,
  getIntegration,
  markNeedsReauth,
  reconnect,
  setIntegrationEnabled,
} from '../../../integrations';
import type { Logger } from '../../../shared/logger';
import { unavailableBrowser } from '../../../integrations/access';

const CLIENT = { clientId: 'calendar-client', clientSecret: 'calendar-secret' };
const ACCOUNT: ExternalAccount = {
  accountId: 'subject-1',
  label: 'ada@example.com',
  userId: 'subject-1',
};

describe('Integrations — connectWithOAuth', () => {
  let server: FakeAuthServer;
  let config: OAuthConfig;

  beforeAll(async () => {
    server = await FakeAuthServer.start(CLIENT);
    config = {
      ...CLIENT,
      authorizeUrl: server.authorizeUrl,
      tokenUrl: server.tokenUrl,
      revokeUrl: server.revokeUrl,
      scopes: ['events.read'],
      redirect: { ports: 'any', path: '/callback' },
    };
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => {
    server.reset();
  });

  // an OAuth provider whose getAccount accepts any bearer token the fake server issued
  function oauthProvider(overrides: Partial<Provider> = {}) {
    const getAccount = vi.fn(async (auth: Auth): Promise<ExternalAccount> => {
      if (!/^Bearer access-\d+$/.test(auth.authorization)) {
        throw new IntegrationAuthError('rejected');
      }
      return ACCOUNT;
    });
    const provider: Provider = {
      id: ProviderId.GOOGLE_CALENDAR,
      supports: [SourceType.EVENTS],
      authMethods: [AuthType.OAUTH],
      oauth: config,
      getAccount,
      ...overrides,
    };
    return { provider, getAccount };
  }

  function setup(
    options: { provider?: Provider; openExternal?: OpenExternal; logger?: Logger } = {},
  ) {
    const db = createDb();
    const cipher = new FakeCipher();
    const providers: ProviderRegistry = new Map([
      [ProviderId.GOOGLE_CALENDAR, options.provider ?? oauthProvider().provider],
    ]);
    const ws = testScope(db, {
      integrations: createIntegrationAccess({
        cipher,
        fetch,
        providers,
        openExternal: options.openExternal ?? fakeBrowser().openExternal,
      }),
      logger: options.logger,
    });
    return { db, cipher, ws, changes: recordIntegrationChanges(ws) };
  }

  async function storedCredentials(
    cipher: FakeCipher,
    db: BetterSQLite3Database,
    id: IntegrationId,
  ) {
    const row = db.select().from(integrations).where(eq(integrations.id, id)).get()!;
    return JSON.parse((await cipher.decrypt(row.credentials)).result);
  }

  function status(db: BetterSQLite3Database, id: IntegrationId) {
    return db.select().from(integrations).where(eq(integrations.id, id)).get()!.status;
  }

  // a browser that opens the page only when told to
  function heldBrowser() {
    const browser = fakeBrowser();
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const opened = vi.fn();
    const openExternal: OpenExternal = async (url) => {
      opened(url);
      await released;
      await browser.openExternal(url);
    };
    return { openExternal, opened, release };
  }

  it('never opens an authorize URL that is not http or https', async () => {
    const opened = vi.fn(async () => {});
    const { provider } = oauthProvider({
      oauth: { ...config, authorizeUrl: 'javascript:alert(1)//' },
    });
    const { db, ws } = setup({ provider, openExternal: opened });

    await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    expect(opened).not.toHaveBeenCalled();
    expect(db.select().from(integrations).all()).toEqual([]);
  });

  it('runs the flow, checks the account with the new token and stores the integration', async () => {
    const { provider, getAccount } = oauthProvider();
    const { db, cipher, ws, changes } = setup({ provider });

    const integration = await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
    expect(integration).toMatchObject({
      provider: ProviderId.GOOGLE_CALENDAR,
      authType: AuthType.OAUTH,
      accountLabel: ACCOUNT.label,
      status: IntegrationStatus.CONNECTED,
      sources: [{ sourceType: SourceType.EVENTS, enabled: true }],
    });
    expect(getAccount).toHaveBeenCalledWith(
      { authorization: 'Bearer access-2' },
      { signal: expect.any(AbortSignal) },
    );
    expect(await storedCredentials(cipher, db, integration.id)).toEqual({
      type: 'oauth',
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      expiresAt: expect.any(String),
    });
    expect(changes).toEqual([
      expect.objectContaining({
        area: 'integration',
        type: 'connected',
        integrationId: integration.id,
      }),
    ]);
  });

  function storedScopes(db: BetterSQLite3Database, id: IntegrationId) {
    return db.select().from(integrations).where(eq(integrations.id, id)).get()!.scopes;
  }

  it('stores the granted scopes', async () => {
    const { db, ws } = setup();
    const integration = await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
    expect(storedScopes(db, integration.id)).toBe('events.read');
  });

  it('updates the scopes on reconnect, and clears them for an API key', async () => {
    const { provider } = oauthProvider({
      authMethods: [AuthType.OAUTH, AuthType.API_KEY],
      getAccount: async (auth) => {
        if (auth.authorization === 'key' || /^Bearer access-\d+$/.test(auth.authorization)) {
          return ACCOUNT;
        }
        throw new IntegrationAuthError('rejected');
      },
    });
    const { db, ws } = setup({ provider });
    const { id } = await connectWithApiKey(ws, ProviderId.GOOGLE_CALENDAR, 'key');
    expect(storedScopes(db, id)).toBeNull();

    await reconnect(ws, id, { type: AuthType.OAUTH });
    expect(storedScopes(db, id)).toBe('events.read');

    await reconnect(ws, id, { type: AuthType.API_KEY, apiKey: 'key' });
    expect(storedScopes(db, id)).toBeNull();
  });

  it('switches on only the chosen source types', async () => {
    const { ws } = setup();
    const integration = await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR, {
      enableSources: [],
    });
    expect(integration.sources).toEqual([
      expect.objectContaining({ sourceType: SourceType.EVENTS, enabled: false }),
    ]);
  });

  it('refuses a provider that declares no OAuth config', async () => {
    const { provider } = oauthProvider({ oauth: undefined, authMethods: [AuthType.API_KEY] });
    const { ws } = setup({ provider });
    await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toMatchObject({
      code: 'unsupported_by_provider',
      message: expect.stringContaining("can't be connected with OAuth"),
    });
  });

  it('refuses with oauth_unavailable when no browser is configured', async () => {
    const { ws } = setup({ openExternal: unavailableBrowser });
    await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toMatchObject({
      code: 'oauth_unavailable',
    });
  });

  it('writes nothing when the account query fails', async () => {
    const { provider } = oauthProvider({
      getAccount: async () => {
        throw new ProviderUnavailableError('down');
      },
    });
    const { db, ws } = setup({ provider });
    await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
      ProviderUnavailableError,
    );
    expect(db.select().from(integrations).all()).toHaveLength(0);
  });

  it('allows one connect at a time, and frees the slot when it ends', async () => {
    const browser = heldBrowser();
    const { ws } = setup({ openExternal: browser.openExternal });

    const first = connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
    await vi.waitFor(() => expect(browser.opened).toHaveBeenCalled());
    await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
      ConnectInProgressError,
    );

    browser.release();
    await first;
    // the account is now connected, so the next attempt fails on that, not on the slot
    await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
      'already connected',
    );
  });

  describe('cancelConnect', () => {
    it('cancels a waiting connect, which rejects and writes nothing, then frees the slot', async () => {
      const browser = heldBrowser();
      const { db, ws, changes } = setup({ openExternal: browser.openExternal });
      expect(cancelConnect(ws)).toBe(false);

      const flow = connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      await vi.waitFor(() => expect(browser.opened).toHaveBeenCalled());
      expect(cancelConnect(ws)).toBe(true);

      await expect(flow).rejects.toMatchObject({
        name: 'ConnectCancelledError',
        code: 'cancelled',
      });
      expect(db.select().from(integrations).all()).toHaveLength(0);
      expect(server.tokenRequests).toHaveLength(0);
      expect(changes).toEqual([]);
      expect(cancelConnect(ws)).toBe(false);

      browser.release();
      await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).resolves.toMatchObject({
        status: IntegrationStatus.CONNECTED,
      });
    });

    it('cancels a waiting OAuth reconnect, keeping the stored credentials', async () => {
      const { provider } = oauthProvider({
        authMethods: [AuthType.OAUTH, AuthType.API_KEY],
        getAccount: async (auth) => {
          if (auth.authorization === 'key' || /^Bearer access-\d+$/.test(auth.authorization)) {
            return ACCOUNT;
          }
          throw new IntegrationAuthError('rejected');
        },
      });
      const browser = heldBrowser();
      const { db, cipher, ws } = setup({ provider, openExternal: browser.openExternal });
      const { id } = await connectWithApiKey(ws, ProviderId.GOOGLE_CALENDAR, 'key');

      const flow = reconnect(ws, id, { type: AuthType.OAUTH });
      await vi.waitFor(() => expect(browser.opened).toHaveBeenCalled());
      expect(cancelConnect(ws)).toBe(true);

      await expect(flow).rejects.toBeInstanceOf(ConnectCancelledError);
      // the browser is never released: a late visit would reach the server during the next test
      expect(await storedCredentials(cipher, db, id)).toMatchObject({ apiKey: 'key' });
      // free again: the switches and another reconnect are not refused
      expect(setIntegrationEnabled(ws, id, false).status).toBe(IntegrationStatus.DISABLED);
      await expect(
        reconnect(ws, id, { type: AuthType.API_KEY, apiKey: 'key' }),
      ).resolves.toMatchObject({ id });
    });

    it('logs nothing for a connect or a reconnect the user cancelled', async () => {
      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const browser = heldBrowser();
      const { provider } = oauthProvider({
        authMethods: [AuthType.OAUTH, AuthType.API_KEY],
        getAccount: async () => ACCOUNT,
      });
      const { ws } = setup({ provider, openExternal: browser.openExternal, logger });

      const connecting = connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      cancelConnect(ws);
      await expect(connecting).rejects.toBeInstanceOf(ConnectCancelledError);
      const { id } = await connectWithApiKey(ws, ProviderId.GOOGLE_CALENDAR, 'key');
      const reconnecting = reconnect(ws, id, { type: AuthType.OAUTH });
      cancelConnect(ws);
      await expect(reconnecting).rejects.toBeInstanceOf(ConnectCancelledError);

      expect(logger.error).not.toHaveBeenCalled();
    });

    it('cannot cancel a sign-in being stored, which no longer holds the slot', async () => {
      const { ws, cipher, db } = setup();
      const encrypt = cipher.encrypt.bind(cipher);
      const release = deferred<void>();
      const encrypting = vi.spyOn(cipher, 'encrypt').mockImplementationOnce(async (plain) => {
        await release.promise;
        return encrypt(plain);
      });

      const connecting = connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      await vi.waitFor(() => expect(encrypting).toHaveBeenCalled());
      expect(cancelConnect(ws)).toBe(false);
      release.resolve();

      await expect(connecting).resolves.toMatchObject({ status: IntegrationStatus.CONNECTED });
      expect(db.select().from(integrations).all()).toHaveLength(1);
    });

    it('leaves an API-key connect and reconnect alone', async () => {
      const account = deferred<ExternalAccount>();
      const { provider } = oauthProvider({
        authMethods: [AuthType.OAUTH, AuthType.API_KEY],
        getAccount: () => account.promise,
      });
      const { ws } = setup({ provider });

      const connecting = connectWithApiKey(ws, ProviderId.GOOGLE_CALENDAR, 'key');
      expect(cancelConnect(ws)).toBe(false);
      account.resolve(ACCOUNT);
      const { id } = await connecting;
      const reconnecting = reconnect(ws, id, { type: AuthType.API_KEY, apiKey: 'key' });
      expect(cancelConnect(ws)).toBe(false);

      await expect(reconnecting).resolves.toMatchObject({ id });
    });
  });

  // closing aborts the same job cancelConnect does, and the caller is told which it was
  describe('closing the workspace', () => {
    it('stops a waiting connect and reconnect with WorkspaceClosedError, not a cancellation', async () => {
      const { provider } = oauthProvider({
        authMethods: [AuthType.OAUTH, AuthType.API_KEY],
        getAccount: async () => ACCOUNT,
      });
      for (const operation of ['connect', 'reconnect'] as const) {
        const browser = heldBrowser();
        const { ws } = setup({ provider, openExternal: browser.openExternal });
        const existing =
          operation === 'reconnect' &&
          (await connectWithApiKey(ws, ProviderId.GOOGLE_CALENDAR, 'key'));
        const flow = existing
          ? reconnect(ws, existing.id, { type: AuthType.OAUTH })
          : connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
        await vi.waitFor(() => expect(browser.opened).toHaveBeenCalled());

        const closed = ws.jobs.shutdown();

        await expect(flow).rejects.toBeInstanceOf(WorkspaceClosedError);
        await closed;
      }
    });
  });

  it('refuses an OAuth reconnect while another sign-in waits on the browser', async () => {
    const { provider } = oauthProvider({
      authMethods: [AuthType.OAUTH, AuthType.API_KEY],
      getAccount: async () => ACCOUNT,
    });
    const browser = heldBrowser();
    const { ws } = setup({ provider, openExternal: browser.openExternal });
    const { id } = await connectWithApiKey(ws, ProviderId.GOOGLE_CALENDAR, 'key');
    const connecting = connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);

    await expect(reconnect(ws, id, { type: AuthType.OAUTH })).rejects.toThrow(
      ConnectInProgressError,
    );

    // it holds nothing: the integration can be switched, and the first sign-in still waits
    expect(setIntegrationEnabled(ws, id, false).status).toBe(IntegrationStatus.DISABLED);
    expect(cancelConnect(ws)).toBe(true);
    await expect(connecting).rejects.toBeInstanceOf(ConnectCancelledError);
  });

  // Google's consent screen lets the user untick each calendar permission; the token response's
  // `scope` then lacks it, as in the recorded-style token fixtures
  describe('a grant missing a required scope', () => {
    const EVENTS = 'https://www.googleapis.com/auth/calendar.events.readonly';

    // an OAuth provider asking for Google's scopes, and requiring the two calendar ones
    function googleScoped() {
      return oauthProvider({
        oauth: { ...config, scopes: SCOPES, requiredScopes: REQUIRED_SCOPES },
      });
    }

    it('refuses to connect, storing nothing and revoking the token', async () => {
      const { provider, getAccount } = googleScoped();
      const { db, ws, changes } = setup({ provider });
      server.grantedScope = eventsUntickedFixture.scope;

      const error = await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR).catch(
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(IntegrationScopeError);
      expect(error).toMatchObject({
        code: 'integration_scope_missing',
        provider: ProviderId.GOOGLE_CALENDAR,
        missingScopes: [EVENTS],
      });
      expect(db.select().from(integrations).all()).toEqual([]);
      expect(changes).toEqual([]);
      // the account query is never made with a token that can't sync
      expect(getAccount).not.toHaveBeenCalled();
      expect(server.revokeRequests).toHaveLength(1);
      expect(server.revokeRequests[0].params.get('token')).toBe('refresh-2');
    });

    it('frees the slot, so trying again with every permission ticked connects', async () => {
      const { provider } = googleScoped();
      const { ws } = setup({ provider });
      server.grantedScope = calendarListUntickedFixture.scope;
      await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
        IntegrationScopeError,
      );

      server.grantedScope = grantedFixture.scope;
      await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).resolves.toMatchObject({
        status: IntegrationStatus.CONNECTED,
      });
    });

    it('refuses a reconnect, keeping the stored credentials, scopes and status as they were', async () => {
      const { provider } = googleScoped();
      const { db, cipher, ws, changes } = setup({ provider });
      const { id } = await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      markNeedsReauth(ws, id);
      const before = await storedCredentials(cipher, db, id);
      const scopesBefore = storedScopes(db, id);
      changes.length = 0;

      server.grantedScope = eventsUntickedFixture.scope;
      await expect(reconnect(ws, id, { type: AuthType.OAUTH })).rejects.toMatchObject({
        code: 'integration_scope_missing',
        missingScopes: [EVENTS],
      });
      expect(await storedCredentials(cipher, db, id)).toEqual(before);
      expect(storedScopes(db, id)).toBe(scopesBefore);
      expect(status(db, id)).toBe(IntegrationStatus.NEEDS_REAUTH);
      expect(changes).toEqual([]);
      // the new grant's token, not the stored one
      expect(server.revokeRequests.map((request) => request.params.get('token'))).toEqual([
        'refresh-4',
      ]);
      // no longer busy: the integration can be switched, and reconnected with every permission
      expect(setIntegrationEnabled(ws, id, false).status).toBe(IntegrationStatus.DISABLED);
      server.grantedScope = null;
      await expect(reconnect(ws, id, { type: AuthType.OAUTH })).resolves.toMatchObject({
        status: IntegrationStatus.DISABLED,
      });
    });

    it('still refuses when revoking fails or never answers, logging only the error class', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const db = createDb();
        const { provider } = googleScoped();
        const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
        const tokens = {
          accessToken: 'access-1',
          refreshToken: 'refresh-1',
          expiresAt: null,
          scopes: eventsUntickedFixture.scope.split(' '),
        };
        const revoke = vi
          .fn<OAuthClient['revoke']>()
          .mockRejectedValueOnce(new ProviderUnavailableError('down refresh-1'))
          .mockImplementationOnce(() => new Promise(() => {}));
        const oauth: OAuthClient = {
          authorize: async () => ({ tokens, finish: () => {} }),
          refresh: vi.fn(),
          revoke,
        };
        const ws = testScope(db, {
          integrations: {
            providers: new Map([[ProviderId.GOOGLE_CALENDAR, provider]]),
            oauth,
            cipher: new FakeCipher(),
          },
          logger,
        });

        await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
          IntegrationScopeError,
        );
        expect(logger.warn).toHaveBeenCalledWith(
          'Revoking credentials at the provider failed error=ProviderUnavailableError',
        );

        const hanging = connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
        const refused = expect(hanging).rejects.toThrow(IntegrationScopeError);
        await vi.advanceTimersByTimeAsync(REVOKE_TIMEOUT_MS);
        await refused;
        expect(revoke).toHaveBeenCalledTimes(2);
        expect(db.select().from(integrations).all()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // The browser shows "Finishing the connection…" from the code exchange until the service says
  // how the sign-in ended; each way it can end after the exchange has its own outcome
  describe("the browser's Finishing page", () => {
    const OTHER: ExternalAccount = {
      accountId: 'subject-2',
      label: 'grace@example.com',
      userId: 'subject-2',
    };

    function withBrowser(provider?: Provider) {
      const browser = fakeBrowser();
      return { browser, ...setup({ provider, openExternal: browser.openExternal }) };
    }

    it('says signed in once the integration is stored', async () => {
      const { browser, ws } = withBrowser();
      await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      expect(await browser.page()).toContain('Finishing the connection…');
      expect(await browser.status()).toEqual({ ok: true });
    });

    it('says signed in once a reconnect has written the new credentials', async () => {
      const { browser, ws } = withBrowser();
      const { id } = await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      markNeedsReauth(ws, id);
      await reconnect(ws, id, { type: AuthType.OAUTH });
      expect(await browser.status()).toEqual({ ok: true });
    });

    it('names a permission left unticked', async () => {
      const { provider } = oauthProvider({
        oauth: { ...config, scopes: SCOPES, requiredScopes: REQUIRED_SCOPES },
      });
      const { browser, ws } = withBrowser(provider);
      server.grantedScope = eventsUntickedFixture.scope;
      await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
        IntegrationScopeError,
      );
      expect(await browser.status()).toEqual({
        ok: false,
        title: 'Permission not granted',
        message:
          'DevBrain needs every permission it asked for. Try again from DevBrain and leave them all ticked.',
      });
    });

    it('names an account that is already connected', async () => {
      const { browser, ws } = withBrowser();
      await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
        IntegrationAlreadyConnectedError,
      );
      expect(await browser.status()).toEqual({
        ok: false,
        title: 'Already connected',
        message: 'ada@example.com is already connected to the workspace. You can close this tab.',
      });
    });

    it('names the account to sign in as when a reconnect signed in as another', async () => {
      const { provider, getAccount } = oauthProvider();
      const { browser, ws } = withBrowser(provider);
      const { id } = await connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR);
      getAccount.mockResolvedValueOnce(OTHER);
      await expect(reconnect(ws, id, { type: AuthType.OAUTH })).rejects.toThrow(
        IntegrationAccountMismatchError,
      );
      expect(await browser.status()).toEqual({
        ok: false,
        title: 'Wrong account',
        message:
          'That sign-in was for another account. Try again from DevBrain and sign in as ada@example.com.',
      });
    });

    it('says only "not completed" for any other failure', async () => {
      const { provider } = oauthProvider({
        getAccount: async () => {
          throw new ProviderUnavailableError('down');
        },
      });
      const { browser, ws } = withBrowser(provider);
      await expect(connectWithOAuth(ws, ProviderId.GOOGLE_CALENDAR)).rejects.toThrow(
        ProviderUnavailableError,
      );
      expect(await browser.status()).toEqual({
        ok: false,
        title: 'Sign-in not completed',
        message: 'You can close this tab and try again from DevBrain.',
      });
    });
  });

  describe('refresh', () => {
    // connects with an access token that expires inside the refresh margin
    async function connectExpiring() {
      const context = setup();
      server.expiresIn = TOKEN_REFRESH_MARGIN_MS / 1000 / 2;
      const integration = await connectWithOAuth(context.ws, ProviderId.GOOGLE_CALENDAR);
      server.expiresIn = 3600;
      return { ...context, id: integration.id };
    }

    function refreshRequests() {
      return server.tokenRequests.filter(
        (request) => request.params.get('grant_type') === 'refresh_token',
      );
    }

    it('refreshes an expiring token once under two concurrent callers', async () => {
      const { ws, cipher, db, id } = await connectExpiring();
      const [first, second] = await Promise.all([getAuth(ws, id), getAuth(ws, id)]);
      expect(first).toEqual({ authorization: 'Bearer access-3' });
      expect(second).toEqual(first);
      expect(refreshRequests()).toHaveLength(1);
      expect(refreshRequests()[0].params.get('refresh_token')).toBe('refresh-2');
      // the new token is stored, so the next call needs no refresh
      await getAuth(ws, id);
      expect(refreshRequests()).toHaveLength(1);
      expect((await storedCredentials(cipher, db, id)).accessToken).toBe('access-3');
    });

    it('keeps the old refresh token when the response has no new one', async () => {
      const { ws, cipher, db, id } = await connectExpiring();
      server.rotateRefreshTokens = false;
      await getAuth(ws, id);
      expect(await storedCredentials(cipher, db, id)).toMatchObject({
        accessToken: 'access-3',
        refreshToken: 'refresh-2',
      });
    });

    it('stores a rotated refresh token', async () => {
      const { ws, cipher, db, id } = await connectExpiring();
      server.rotateRefreshTokens = true;
      await getAuth(ws, id);
      expect((await storedCredentials(cipher, db, id)).refreshToken).toBe('refresh-3');
    });

    it('moves the integration to needs_reauth when the refresh is rejected', async () => {
      const { ws, db, id, changes } = await connectExpiring();
      server.rejectRefresh = true;
      await expect(getAuth(ws, id)).rejects.toThrow(IntegrationAuthError);
      expect(status(db, id)).toBe(IntegrationStatus.NEEDS_REAUTH);
      expect(getIntegration(ws.db, id).status).toBe(IntegrationStatus.NEEDS_REAUTH);
      expect(changes.at(-1)).toEqual({
        area: 'integration',
        type: 'status_changed',
        integrationId: id,
        status: IntegrationStatus.NEEDS_REAUTH,
        previous: IntegrationStatus.CONNECTED,
      });
    });

    it('stays connected when the provider is only unreachable', async () => {
      const { ws, db, id } = await connectExpiring();
      server.tokenStatus = 503;
      await expect(getAuth(ws, id)).rejects.toThrow(ProviderUnavailableError);
      expect(status(db, id)).toBe(IntegrationStatus.CONNECTED);
    });
  });
});

describe('Integrations — markNeedsReauth', () => {
  it('moves only a connected integration, and reports it once', async () => {
    const db = createDb();
    const ws = testScope(db);
    const changes = recordIntegrationChanges(ws);
    const [connected, disabled] = db
      .insert(integrations)
      .values(
        [IntegrationStatus.CONNECTED, IntegrationStatus.DISABLED].map((status, i) => ({
          provider: ProviderId.GOOGLE_CALENDAR,
          authType: AuthType.OAUTH,
          accountId: `account-${i}`,
          accountLabel: 'ada@example.com',
          status,
          credentials: Buffer.alloc(0),
        })),
      )
      .returning()
      .all();

    markNeedsReauth(ws, connected.id);
    markNeedsReauth(ws, connected.id);
    markNeedsReauth(ws, disabled.id);

    expect(getIntegration(ws.db, connected.id).status).toBe(IntegrationStatus.NEEDS_REAUTH);
    expect(getIntegration(ws.db, disabled.id).status).toBe(IntegrationStatus.DISABLED);
    expect(changes).toEqual([
      {
        area: 'integration',
        type: 'status_changed',
        integrationId: connected.id,
        status: IntegrationStatus.NEEDS_REAUTH,
        previous: IntegrationStatus.CONNECTED,
      },
    ]);
  });
});

describe('Provider registry — OAuth', () => {
  it('lists OAuth in authMethods exactly when a shipped provider declares a config', () => {
    for (const provider of createProviderRegistry({ fetch }).values()) {
      expect(provider.authMethods.includes(AuthType.OAUTH)).toBe(provider.oauth !== undefined);
    }
  });
});
