import { describe, expect, it } from 'vitest';
import {
  assertReleaseOAuthClients,
  OAUTH_CLIENT_ENV_KEYS,
} from '../../../integrations/providers/oauth-env';

// The main build's check (vite/main.config.ts): a release build fails without its OAuth clients
describe('assertReleaseOAuthClients', () => {
  const all = Object.fromEntries(OAUTH_CLIENT_ENV_KEYS.map((key) => [key, `value of ${key}`]));

  it('lets a build that is not a release go without the keys (CI, local packaging)', () => {
    expect(() => assertReleaseOAuthClients({})).not.toThrow();
    expect(() => assertReleaseOAuthClients({ DEVBRAIN_RELEASE: '' })).not.toThrow();
    expect(() => assertReleaseOAuthClients({ DEVBRAIN_RELEASE: '0' })).not.toThrow();
  });

  it('lets a release build go with every key set', () => {
    expect(() => assertReleaseOAuthClients({ ...all, DEVBRAIN_RELEASE: '1' })).not.toThrow();
  });

  it('fails a release build naming each key empty or missing, never a value', () => {
    const env = { ...all, DEVBRAIN_RELEASE: '1', GOOGLE_CLIENT_ID: '  ' };
    delete (env as Record<string, string | undefined>).GOOGLE_CLIENT_SECRET;
    expect(() => assertReleaseOAuthClients(env)).toThrow(
      /GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET are empty or unset/,
    );
    expect(() =>
      assertReleaseOAuthClients({ ...all, DEVBRAIN_RELEASE: '1', GOOGLE_CLIENT_SECRET: '' }),
    ).toThrow(/^DEVBRAIN_RELEASE=1 builds a release.*GOOGLE_CLIENT_SECRET is empty or unset/);
    try {
      assertReleaseOAuthClients({ DEVBRAIN_RELEASE: '1', GOOGLE_CLIENT_ID: 'secret-id' });
    } catch (error) {
      expect((error as Error).message).not.toContain('secret-id');
    }
  });
});
