import { createFileRoute } from '@tanstack/react-router';
import { ProviderPage, ProviderPending } from '@renderer/features/integrations/page/ProviderPage';
import { loadProvider, parseProviderParams } from '@renderer/features/integrations/api/loaders';

// An integration's page (/settings/integrations/linear): its accounts and what they bring in. A
// provider DevBrain doesn't connect is the workspace's not-found.
export const Route = createFileRoute('/app/$workspaceId/settings/integrations/$provider')({
  params: parseProviderParams,
  loader: ({ context, params }) => loadProvider(context, params.provider),
  component: ProviderPage,
  pendingComponent: ProviderPending,
});
