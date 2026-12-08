import { createFileRoute } from '@tanstack/react-router';
import { ProjectPage } from '@renderer/features/projects/page/ProjectPage';
import { ProjectPending } from '@renderer/features/projects/components/detail/ProjectPending';
import {
  loadProject,
  parseProjectParams,
  projectLoaderDeps,
} from '@renderer/features/projects/api/loaders';
import { projectSearchSchema } from '@renderer/features/projects/api/search';

// A project's page, with its tab in the URL (?tab=tasks); a missing or deleted project is its
// not-found. While its loader is slow it shows the project's own skeleton, not the page's rows.
export const Route = createFileRoute('/app/$workspaceId/projects/$projectId')({
  params: parseProjectParams,
  validateSearch: projectSearchSchema,
  loaderDeps: projectLoaderDeps,
  loader: ({ context, params, deps, preload }) =>
    loadProject({ ...context, preload }, params.projectId, deps),
  component: ProjectPage,
  pendingComponent: ProjectPending,
});
