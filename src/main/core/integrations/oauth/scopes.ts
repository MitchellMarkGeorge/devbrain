import { OAuthConfig } from './types';

/**
 * The config's required scopes that `granted` lacks, in the config's order; empty when every one
 * was granted. Compared as whole scope strings: a token response may list them in any order and
 * add others (`openid`, or scopes granted to the client before). An entry holding several scopes
 * separated by spaces or commas is split, so a provider's own parseTokens may pass the response's
 * field as it came. A required scope is also granted by any of its `satisfiedBy` scopes.
 */
export function missingScopes(config: OAuthConfig, granted: string[]): string[] {
  const have = new Set(granted.flatMap((scope) => scope.split(/[\s,]+/)).filter(Boolean));
  return (config.requiredScopes ?? []).filter(
    (scope) => !have.has(scope) && !(config.satisfiedBy?.[scope] ?? []).some((s) => have.has(s)),
  );
}
