import { loadPage } from '@renderer/shared/api/loaders';
import { createFileRoute } from '@tanstack/react-router';
import { ChooseWorkspace } from '@renderer/features/onboarding/page/ChooseWorkspace';
import { workspacePagesOptions } from '@renderer/features/workspaces/api/queries';

export const Route = createFileRoute('/onboarding/choose_workspace')({
  // Infinity, not 'static': the workspace menu reads this list too, and a workspace deleted from
  // it marks it out of date, a refetch the move here can cancel. 'static' would draw it as it was.
  loader: ({ context: { queryClient } }) =>
    loadPage(queryClient.infiniteQuery({ ...workspacePagesOptions(), staleTime: Infinity })),
  component: ChooseWorkspace,
});
