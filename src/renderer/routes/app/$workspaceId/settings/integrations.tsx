import { primer } from '@renderer/shared/api/prime';
import { createFileRoute } from '@tanstack/react-router';
import { IntegrationsPage } from '@renderer/features/integrations/page/IntegrationsPage';

// The open workspace's connected accounts and their sources, a section of its settings.
export const Route = createFileRoute('/app/$workspaceId/settings/integrations')({
  loader: ({ context, preload }) => {
    const { trpc } = context;
    const prime = primer({ ...context, preload });
    return Promise.all([
      prime.query(trpc.integrations.list.queryOptions()),
      prime.query(trpc.sync.status.queryOptions()),
    ]);
  },
  component: IntegrationsPage,
});
