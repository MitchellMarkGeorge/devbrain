import { useCallback } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { trpc } from '@renderer/ipc';
import type { AuthMethods } from '../lib/providers';

/**
 * How each provider can be connected in this build (`integrations.providers`, primed by the page's
 * loader), most recommended first.
 */
export function useAuthMethods(): AuthMethods {
  const providers = useSuspenseQuery(trpc.integrations.providers.queryOptions()).data;
  return useCallback(
    (provider) => providers.find((entry) => entry.provider === provider)?.authMethods ?? [],
    [providers],
  );
}
