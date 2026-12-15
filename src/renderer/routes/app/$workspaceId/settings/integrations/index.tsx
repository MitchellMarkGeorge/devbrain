import { createFileRoute } from '@tanstack/react-router';
import {
  IntegrationsPage,
  IntegrationsPending,
} from '@renderer/features/integrations/page/IntegrationsPage';
import { loadIntegrations } from '@renderer/features/integrations/api/loaders';

// The workspace's integrations, a section of its settings: each provider once, connected or not.
export const Route = createFileRoute('/app/$workspaceId/settings/integrations/')({
  loader: ({ context }) => loadIntegrations(context),
  component: IntegrationsPage,
  pendingComponent: IntegrationsPending,
});
