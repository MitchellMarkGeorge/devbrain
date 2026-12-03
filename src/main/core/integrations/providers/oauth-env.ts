// The environment variables that hold OAuth client ids and secrets. The main build inlines each one
// (see vite/main.config.ts), so this file imports nothing: the build config loads it directly.
export const OAUTH_CLIENT_ENV_KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const;

// Set to 1 for a build that will be released (docs/releasing.md): its OAuth client values must
// all be there, or the build fails. CI's packaging and local builds leave it unset and build
// without them; Google Calendar then offers no way to connect.
export const RELEASE_ENV_KEY = 'DEVBRAIN_RELEASE';

/**
 * Throws, naming the missing keys (never a value), when `env` asks for a release build and any key
 * in OAUTH_CLIENT_ENV_KEYS is empty or unset. Called by the main build before it inlines them.
 */
export function assertReleaseOAuthClients(env: Record<string, string | undefined>): void {
  const release = env[RELEASE_ENV_KEY];
  if (release === undefined || release === '' || release === '0') return;
  const missing = OAUTH_CLIENT_ENV_KEYS.filter((key) => !env[key]?.trim());
  if (missing.length === 0) return;
  throw new Error(
    `${RELEASE_ENV_KEY}=${release} builds a release, which needs every OAuth client value, but ` +
      `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} empty or unset. Set ` +
      `${missing.length === 1 ? 'it' : 'them'} in the build's environment or .env ` +
      `(docs/releasing.md), or unset ${RELEASE_ENV_KEY} for a build that won't be released.`,
  );
}
