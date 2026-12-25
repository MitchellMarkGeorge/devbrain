// The provider-agnostic OAuth contract. A provider opts in by declaring an OAuthConfig; everything
// under oauth/ works from that config alone and names no provider.

export interface OAuthConfig {
  authorizeUrl: string;
  tokenUrl: string;
  // revoke is a no-op without one
  revokeUrl?: string;
  clientId: string;
  // only where the provider requires one; a desktop app can't keep it secret anyway
  clientSecret?: string;
  scopes: string[];
  // The scopes the integration can't work without, as full scope strings. A consent screen that
  // lets the user untick a permission can grant less than `scopes` asks for; a connect or
  // reconnect whose grant lacks one of these is refused (IntegrationScopeError). The rest of
  // `scopes` (such as openid) are not checked. Defaults to none.
  requiredScopes?: string[];
  // how scopes are joined in the authorize URL; defaults to ' '
  scopeSeparator?: ' ' | ',';
  redirect: {
    // a fixed list tried in turn, for providers that only accept registered ports, or any free one
    ports: number[] | 'any';
    // e.g. '/callback'
    path: string;
  };
  // added to the authorize URL, e.g. access_type=offline; never replaces a parameter the flow sets
  extraAuthorizeParams?: Record<string, string>;
  // how client credentials reach the token and revoke endpoints; defaults to 'body'
  clientAuth?: 'body' | 'basic';
  // reads a token response; the default reads the standard fields
  parseTokens?: (json: unknown) => OAuthTokens;
}

export interface OAuthTokens {
  accessToken: string;
  // absent when the provider issued none; refresh keeps the one it was given
  refreshToken?: string;
  // null or absent when the provider gave no lifetime
  expiresAt?: Date | null;
  // what was granted; the requested scopes when the response does not say
  scopes: string[];
}

// How a sign-in ended, for the browser's Finishing page: connected, or a title and a line saying
// why not, in the app's own words. Shown as text, so it can name an account as it is.
export type SignInOutcome = { ok: true } | { ok: false; title: string; message: string };

// A code exchanged for tokens, with the browser still on the Finishing page
export interface Authorization {
  tokens: OAuthTokens;
  // tells the Finishing page how the sign-in ended, once the caller has checked and stored the
  // tokens; the first call counts and later ones do nothing. Never called, the page says "not
  // completed" after OAUTH_OUTCOME_TIMEOUT_MS.
  finish(outcome: SignInOutcome): void;
}

export interface OAuthClient {
  // runs the browser flow to the end: listener, authorize URL, callback, code exchange. On a
  // failure it ends the listener itself, and the Finishing page (if the code had come) says the
  // sign-in was not completed.
  authorize(config: OAuthConfig, opts: { signal: AbortSignal }): Promise<Authorization>;
  // throws IntegrationAuthError when the grant is rejected
  refresh(config: OAuthConfig, refreshToken: string): Promise<OAuthTokens>;
  // `signal` cuts the request short, e.g. for a disconnect that won't wait on the network
  revoke(config: OAuthConfig, tokens: OAuthTokens, opts?: { signal?: AbortSignal }): Promise<void>;
}

// Opens a URL in the system browser. The main process passes shell.openExternal; tests pass one
// that requests the URL and follows the redirect, standing in for the browser.
export type OpenExternal = (url: string) => Promise<void>;
