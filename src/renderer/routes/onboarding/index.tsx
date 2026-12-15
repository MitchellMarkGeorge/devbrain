import { loadPage } from '@renderer/shared/api/loaders';
import { createFileRoute } from '@tanstack/react-router';
import { Welcome } from '@renderer/features/onboarding/page/Welcome';

export const Route = createFileRoute('/onboarding/')({
  // Infinity, not 'static': the list is seeded at startup and changes with no navigation (a
  // workspace deleted from its menu marks it out of date), so one marked so is read again
  loader: ({ context: { queryClient, trpc } }) =>
    loadPage(queryClient.query({ ...trpc.workspaces.list.queryOptions(), staleTime: Infinity })),
  component: Welcome,
});
