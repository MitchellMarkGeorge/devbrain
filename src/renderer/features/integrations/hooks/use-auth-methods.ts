import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AuthMethods } from '../lib/providers';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * How each provider can be connected in this build (`integrations.providers`, most recommended
 * first). The integrations pages draw their rows once it has arrived (`IntegrationsPage`,
 * `ProviderPage`); none until then.
 */
const NONE: never[] = [];

export function useAuthMethods(): AuthMethods {
  const { trpc } = useWorkspaceApi();
  const providers = useQuery(trpc.integrations.providers.queryOptions()).data ?? NONE;
  return useCallback(
    (provider) => providers.find((entry) => entry.provider === provider)?.authMethods ?? [],
    [providers],
  );
}
