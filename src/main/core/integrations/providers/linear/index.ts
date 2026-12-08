import { AuthType, Provider as ProviderId, SourceType } from '@common/types';
import { Auth } from '../../auth';
import { OAuthConfig } from '../../oauth/types';
import { OAuthClientCredentials, oauthClientFor } from '../oauth-clients';
import { ExternalAccount, FetchFn, Provider, RequestOptions, TaskSource } from '../provider';
import { LinearClient } from './client';
import { VIEWER_QUERY } from './queries';
import { viewerResponseSchema } from './schema';
import { LinearTaskSource } from './tasks';

export const AUTHORIZE_URL = 'https://linear.app/oauth/authorize';
export const TOKEN_URL = 'https://api.linear.app/oauth/token';
export const REVOKE_URL = 'https://api.linear.app/oauth/revoke';
// Read access to the user's account; sync only reads. Linear always grants it, so there is no
// permission the user can untick and nothing to list as required.
export const SCOPES = ['read'];
// Linear accepts only the redirect URIs registered on the OAuth application, port included, so the
// listener tries these in turn. Each must be listed in ./oauth-app.json, the manifest the
// application is registered from; a test keeps the two the same. They sit below 32768, where no
// system hands out ports for outgoing connections (Linux from 32768, macOS and Windows from 49152),
// and clear of the ports local servers usually take.
export const REDIRECT_PORTS = [31817, 31818, 31819];
export const REDIRECT_PATH = '/callback';

export interface LinearProviderOptions {
  fetch: FetchFn;
  now?: () => Date;
  // the OAuth client; defaults to the one the build read from LINEAR_CLIENT_ID. Without one, Linear
  // connects with an API key only.
  client?: OAuthClientCredentials | null;
}

// OAuth with PKCE as a public client: this config is all Linear adds, and the flow under
// ../../oauth does the rest.
export function linearOAuthConfig(client: OAuthClientCredentials): OAuthConfig {
  return {
    authorizeUrl: AUTHORIZE_URL,
    tokenUrl: TOKEN_URL,
    revokeUrl: REVOKE_URL,
    clientId: client.clientId,
    // optional with PKCE; sent only if a build was given one
    ...(client.clientSecret && { clientSecret: client.clientSecret }),
    scopes: SCOPES,
    scopeSeparator: ',',
    redirect: { ports: REDIRECT_PORTS, path: REDIRECT_PATH },
    extraAuthorizeParams: {
      // Show the consent screen, with its workspace picker, every time. A person can be in several
      // Linear workspaces, each a separate account here; without it Linear approves a repeat
      // sign-in for the workspace last chosen, so a second one could never be connected, and a
      // reconnect could not pick the one the integration belongs to.
      prompt: 'consent',
    },
    clientAuth: 'body',
  };
}

// Linear as a provider. A Linear-only feature adds its methods here, and reaches them through
// IntegrationService.withProvider(sourceId, Provider.LINEAR, …)
export type LinearProvider = Provider & { tasks: TaskSource };

export function createLinearProvider(options: LinearProviderOptions): LinearProvider {
  const client = new LinearClient(options);
  const credentials =
    options.client === undefined ? oauthClientFor(ProviderId.LINEAR) : options.client;
  const oauth = credentials ? linearOAuthConfig(credentials) : undefined;
  return {
    id: ProviderId.LINEAR,
    supports: [SourceType.TASKS],
    // An API key always works: integrations connected with one keep reconnecting with one, and a
    // build without a client id has no other way in. OAuth is offered when the build has a client.
    authMethods: oauth ? [AuthType.OAUTH, AuthType.API_KEY] : [AuthType.API_KEY],
    ...(oauth && { oauth }),
    getAccount: (auth, options) => getAccount(client, auth, options),
    tasks: new LinearTaskSource(client),
  };
}

// an API key or OAuth grant belongs to one Linear workspace and a person can be in several, so the
// account id pairs the organisation with the user. Both credential types give the same id, so an
// integration connected with a key can be reconnected through OAuth and keep its data.
export async function getAccount(
  client: LinearClient,
  auth: Auth,
  options: RequestOptions = {},
): Promise<ExternalAccount> {
  const { viewer } = await client.request(auth, VIEWER_QUERY, {}, viewerResponseSchema, options);
  return {
    accountId: `${viewer.organization.id}:${viewer.id}`,
    label: `${viewer.name}, ${viewer.organization.name}`,
    userId: viewer.id,
  };
}
