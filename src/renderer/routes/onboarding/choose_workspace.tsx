import { createFileRoute } from '@tanstack/react-router';
import { ChooseWorkspace } from '@renderer/features/onboarding/page/ChooseWorkspace';
import { workspacePagesOptions } from '@renderer/features/workspaces/api/queries';

export const Route = createFileRoute('/onboarding/choose_workspace')({
  loader: ({ context: { queryClient } }) =>
    queryClient.infiniteQuery({ ...workspacePagesOptions(), staleTime: 'static' }),
  component: ChooseWorkspace,
});
