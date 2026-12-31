import { notFound } from '@tanstack/react-router';
import { Provider, SourceType } from '@common/types';
import type { WorkspaceContext } from '@renderer/app/router';
import { loadPage } from '@renderer/shared/api/loaders';
import { PROVIDER_SLUGS, providerOfSlug } from '../lib/providers';

// What the integrations routes load before their first frame (routes/app/$workspaceId/settings/
// integrations/): they only prime React Query's cache, which the pages read.

/**
 * The index (`loadPage`): every account and how each source's sync is going, and how each provider
 * signs in. Slower, the page draws what needs nothing read at once, over its rows' loading state.
 */
export function loadIntegrations({ queryClient, trpc }: WorkspaceContext): Promise<void> {
  return loadPage(
    queryClient.query({ ...trpc.integrations.list.queryOptions(), staleTime: 'static' }),
    queryClient.query({ ...trpc.sync.status.queryOptions(), staleTime: 'static' }),
    queryClient.query({ ...trpc.integrations.providers.queryOptions(), staleTime: 'static' }),
  );
}

/**
 * An integration's page (`loadPage`): the index's reads, then what the provider's accounts bring
 * in: Google's calendars, and for an account with tasks, the copies a disconnect kept that it can
 * reattach.
 */
export function loadProvider(context: WorkspaceContext, provider: Provider): Promise<void> {
  const { queryClient, trpc } = context;
  return loadPage(
    queryClient.query({ ...trpc.sync.status.queryOptions(), staleTime: 'static' }),
    queryClient.query({ ...trpc.integrations.providers.queryOptions(), staleTime: 'static' }),
    provider === Provider.GOOGLE_CALENDAR
      ? queryClient.query({ ...trpc.calendars.list.queryOptions(), staleTime: 'static' })
      : Promise.resolve(),
    queryClient
      .query({ ...trpc.integrations.list.queryOptions(), staleTime: 'static' })
      .then((integrations) =>
        Promise.all(
          integrations
            .filter((i) => i.provider === provider)
            .filter((i) => i.sources.some((s) => s.sourceType === SourceType.TASKS))
            .map((i) =>
              queryClient.query({
                ...trpc.integrations.keptCopies.queryOptions({ id: i.id }),
                staleTime: 'static',
              }),
            ),
        ),
      ),
  );
}

/** The `$provider` in the URL: a provider DevBrain connects, by its slug; any other is not found. */
export const parseProviderParams = {
  parse: ({ provider }: { provider: string }): { provider: Provider } => {
    const parsed = providerOfSlug(provider);
    if (!parsed) throw notFound();
    return { provider: parsed };
  },
  stringify: ({ provider }: { provider: Provider }) => ({ provider: PROVIDER_SLUGS[provider] }),
};
