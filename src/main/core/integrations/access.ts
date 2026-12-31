import { OAuthUnavailableError } from '../shared/errors';
import { guardOpenExternal } from '../shared/untrusted';
import { type SecretCipher, unavailableCipher } from './credentials';
import type { FetchFn } from './fetch';
import { createOAuthClient } from './oauth/client';
import type { OAuthClient, OpenExternal } from './oauth/types';
import { createProviderRegistry, type ProviderRegistry } from './providers/registry';

/**
 * What the integrations area connects through, on a workspace's scope as `integrations`. Only this
 * area reads it: anything else reaches a provider through the gate (gate.ts), and never sees a
 * credential.
 */
export interface IntegrationAccess {
  // each provider's client, sources and auth methods, built over the runtime's fetch
  providers: ProviderRegistry;
  // the browser sign-in, and the refresh and revoke of what it granted
  oauth: OAuthClient;
  // seals and opens credentials; the keychain
  cipher: SecretCipher;
}

export interface IntegrationAccessOptions {
  // defaults to one that is never available, so connecting is refused and nothing is stored
  cipher?: SecretCipher;
  // defaults to the global fetch
  fetch?: FetchFn;
  // defaults to the providers the app ships, built over `fetch`
  providers?: ProviderRegistry;
  // defaults to one that refuses, so an OAuth connect fails until the main process passes one
  openExternal?: OpenExternal;
  // injected for tests
  callbackTimeoutMs?: number;
}

// The browser opener a workspace gets when the caller passes none; the app passes
// shell.openExternal.
export const unavailableBrowser: OpenExternal = async () => {
  throw new OAuthUnavailableError('No browser is configured to open the sign-in page');
};

/** Built with each open workspace, from its WorkspaceOptions (workspace/connection.ts). */
export function createIntegrationAccess(options: IntegrationAccessOptions = {}): IntegrationAccess {
  const fetchFn = options.fetch ?? fetch;
  return {
    providers: options.providers ?? createProviderRegistry({ fetch: fetchFn }),
    oauth: createOAuthClient({
      fetch: fetchFn,
      // only http and https URLs reach the browser
      openExternal: guardOpenExternal(options.openExternal ?? unavailableBrowser),
      callbackTimeoutMs: options.callbackTimeoutMs,
    }),
    cipher: options.cipher ?? unavailableCipher,
  };
}
