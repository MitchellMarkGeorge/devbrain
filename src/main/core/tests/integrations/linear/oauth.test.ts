import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { integrations } from '@main/db/schema/integrations';
import { AuthType, Provider as ProviderId, SourceType } from '@common/types';
import { createDb } from '../../utils';
import { FakeCipher } from '../../__mocks__/fake-cipher';
import {
  createLinearProvider,
  REDIRECT_PATH,
  REDIRECT_PORTS,
} from '../../../integrations/providers/linear';
import { parseStandardTokens } from '../../../integrations/oauth/client';
import { OAuthConfig } from '../../../integrations/oauth/types';
import { ProviderRegistry } from '../../../integrations/providers/registry';
import { createIntegrationServices } from '../../../integrations/setup';
import { describeOAuthProvider } from '../oauth/contract';
import { FakeAuthServer, fakeBrowser } from '../oauth/fake-auth-server';
import { scriptedFetch } from './fake-fetch';
import manifest from '../../../integrations/providers/linear/oauth-app.json';
import viewerFixture from '../fixtures/linear/viewer.json';
import page2Fixture from '../fixtures/linear/assigned-issues-page-2.json';

// a placeholder client id; the real one comes from the build environment (LINEAR_CLIENT_ID)
const CLIENT = { clientId: 'linear-test-client' };
const linear = createLinearProvider({ fetch, client: CLIENT });

describeOAuthProvider(linear.oauth!, { name: 'Linear' });

describe('Linear — OAuth config', () => {
  const config = linear.oauth!;

  it("uses Linear's endpoints", () => {
    expect(config.authorizeUrl).toBe('https://linear.app/oauth/authorize');
    expect(config.tokenUrl).toBe('https://api.linear.app/oauth/token');
    expect(config.revokeUrl).toBe('https://api.linear.app/oauth/revoke');
  });

  it('asks for read access only, with scopes comma-separated', () => {
    expect(config.scopes).toEqual(['read']);
    expect(config.scopeSeparator).toBe(',');
    // read is always granted, so there is no permission to untick
    expect(config.requiredScopes ?? []).toEqual([]);
  });

  it('redirects to one of the fixed, registered ports', () => {
    expect(config.redirect).toEqual({ ports: REDIRECT_PORTS, path: '/callback' });
  });

  it('shows the consent screen every time, so the user can pick the workspace', () => {
    expect(config.extraAuthorizeParams).toEqual({ prompt: 'consent' });
  });

  it('is a public client: no secret unless a build was given one', () => {
    expect(config).not.toHaveProperty('clientSecret');
    const withSecret = createLinearProvider({ fetch, client: { ...CLIENT, clientSecret: 's' } });
    expect(withSecret.oauth!.clientSecret).toBe('s');
  });
});

describe('Linear — auth methods', () => {
  it('offers OAuth and an API key when the build has a client', () => {
    expect(linear.authMethods).toEqual([AuthType.OAUTH, AuthType.API_KEY]);
  });

  it('offers only an API key without one', () => {
    const withoutClient = createLinearProvider({ fetch, client: null });
    expect(withoutClient.authMethods).toEqual([AuthType.API_KEY]);
    expect(withoutClient.oauth).toBeUndefined();
  });
});

describe('Linear — the OAuth application manifest', () => {
  it('registers exactly the redirect URIs the listener can bind', () => {
    const fromConfig = REDIRECT_PORTS.map((port) => `http://127.0.0.1:${port}${REDIRECT_PATH}`);
    expect(manifest.oauth.redirect_uris).toEqual(fromConfig);
  });

  it('asks for the authorization code grant only, and no webhook', () => {
    expect(manifest.oauth.grant_types).toEqual(['authorization_code']);
    expect(manifest).not.toHaveProperty('webhook');
  });

  it("keeps to Linear's rules for the names", () => {
    for (const name of [manifest.oauth.client_name, manifest.developer.name]) {
      expect(name.length).toBeGreaterThanOrEqual(2);
      expect(name.length).toBeLessThanOrEqual(80);
    }
    expect(manifest.oauth.client_name).not.toMatch(/linear|https?:\/\//i);
    expect(manifest.display.description.length).toBeLessThanOrEqual(1000);
  });

  it("shows the app's icon, which the website serves from build/icon.png", () => {
    // website/src/pages/icon.png.ts writes it at the site's /icon.png
    expect(manifest.display.iconUrl).toBe('https://devbrainapp.dev/icon.png');
  });
});

describe('Linear — token responses', () => {
  // as Linear's documentation shows them
  const response = {
    access_token: 'access',
    token_type: 'Bearer',
    expires_in: 86399,
    scope: 'read write',
    refresh_token: 'refresh',
  };

  it('reads the scopes, space-separated, and the 24-hour lifetime', () => {
    const tokens = parseStandardTokens(response, 0);
    expect(tokens.scopes).toEqual(['read', 'write']);
    expect(tokens.expiresAt).toEqual(new Date(86399 * 1000));
    expect(tokens.refreshToken).toBe('refresh');
  });

  it('reads the scopes as an array, as applications made before December 2023 get them', () => {
    expect(parseStandardTokens({ ...response, scope: ['read'] }).scopes).toEqual(['read']);
  });
});

describe('Linear — connecting through OAuth', () => {
  let server: FakeAuthServer;
  let config: OAuthConfig;

  beforeAll(async () => {
    server = await FakeAuthServer.start(linear.oauth!);
    config = {
      ...linear.oauth!,
      authorizeUrl: server.authorizeUrl,
      tokenUrl: server.tokenUrl,
      revokeUrl: server.revokeUrl,
    };
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => {
    server.reset();
  });

  // the real Linear provider, its OAuth pointed at the fake server and its GraphQL at `steps`
  function setup(steps: Parameters<typeof scriptedFetch>[0]) {
    const graphql = scriptedFetch(steps);
    const provider = { ...createLinearProvider({ fetch: graphql, client: CLIENT }), oauth: config };
    const providers: ProviderRegistry = new Map([[ProviderId.LINEAR, provider]]);
    const db = createDb();
    const services = createIntegrationServices(db, {
      cipher: new FakeCipher(),
      fetch,
      providers,
      openExternal: fakeBrowser().openExternal,
    });
    return { db, graphql, ...services };
  }

  it('connects with the account the viewer query names, sending the new bearer token', async () => {
    const { graphql, integrations: service } = setup([{ body: viewerFixture }]);

    const integration = await service.connectWithOAuth(ProviderId.LINEAR);
    expect(integration).toMatchObject({
      provider: ProviderId.LINEAR,
      authType: AuthType.OAUTH,
      accountLabel: 'Ada Lovelace, Acme',
      sources: [{ sourceType: SourceType.TASKS, enabled: true }],
    });
    expect(graphql.requests[0].headers.authorization).toMatch(/^Bearer access-\d+$/);
  });

  it('syncs with the bearer token, not an API key', async () => {
    const { graphql, integrations: service } = setup([
      { body: viewerFixture },
      { body: page2Fixture },
    ]);
    const integration = await service.connectWithOAuth(ProviderId.LINEAR);

    const result = await service.withSource(
      integration.sources[0].id,
      SourceType.TASKS,
      ({ source, auth }) => source.getAssignedTaskPage(auth, {}),
    );
    expect(result.ok).toBe(true);
    expect(graphql.requests[1].headers.authorization).toBe(
      graphql.requests[0].headers.authorization,
    );
  });

  it('upgrades an API key integration in place, keeping its id and sources', async () => {
    const {
      db,
      graphql,
      integrations: service,
    } = setup([{ body: viewerFixture }, { body: viewerFixture }]);
    const keyed = await service.connectWithApiKey(ProviderId.LINEAR, 'lin_api_key');
    expect(graphql.requests[0].headers.authorization).toBe('lin_api_key');

    const upgraded = await service.reconnect(keyed.id, { type: AuthType.OAUTH });
    expect(upgraded.id).toBe(keyed.id);
    expect(upgraded.authType).toBe(AuthType.OAUTH);
    expect(upgraded.sources.map((source) => source.id)).toEqual(
      keyed.sources.map((source) => source.id),
    );
    expect(graphql.requests[1].headers.authorization).toMatch(/^Bearer access-\d+$/);
    const row = db.select().from(integrations).where(eq(integrations.id, keyed.id)).get()!;
    expect(row.scopes).toBe('read');
  });
});
