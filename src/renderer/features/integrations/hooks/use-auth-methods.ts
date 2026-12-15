import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { trpc } from '@renderer/ipc';
import type { AuthMethods } from '../lib/providers';

/**
 * How each provider can be connected in this build (`integrations.providers`, most recommended
 * first). The integrations pages draw their rows once it has arrived (`IntegrationsPage`,
 * `ProviderPage`); none until then.
 */
const NONE: never[] = [];

export function useAuthMethods(): AuthMethods {
  const providers = useQuery(trpc.integrations.providers.queryOptions()).data ?? NONE;
  return useCallback(
    (provider) => providers.find((entry) => entry.provider === provider)?.authMethods ?? [],
    [providers],
  );
}
