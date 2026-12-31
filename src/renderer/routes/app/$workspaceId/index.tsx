import { createFileRoute, redirect } from '@tanstack/react-router';
import { landingHref } from '@renderer/shared/lib/workspace/landing';
import { cachedOpenWorkspace, readSettings } from '@renderer/shared/api/app';

// `/app/<id>`, the workspace's link (the menu, onboarding, Create, Open Folder): its last page
// when "Reopen last page" is on, else its landing page.
export const Route = createFileRoute('/app/$workspaceId/')({
  beforeLoad: async ({ context: { queryClient }, params }) => {
    const settings = await readSettings(queryClient);
    const current = cachedOpenWorkspace(queryClient);
    throw redirect({ href: landingHref(settings, current, params.workspaceId), replace: true });
  },
});
