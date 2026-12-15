import { loadPage } from '@renderer/shared/api/loaders';
import { createFileRoute } from '@tanstack/react-router';
import { Welcome } from '@renderer/features/onboarding/page/Welcome';

export const Route = createFileRoute('/onboarding/')({
  loader: ({ context: { queryClient, trpc } }) =>
    loadPage(queryClient.query({ ...trpc.workspaces.list.queryOptions(), staleTime: 'static' })),
  component: Welcome,
});
