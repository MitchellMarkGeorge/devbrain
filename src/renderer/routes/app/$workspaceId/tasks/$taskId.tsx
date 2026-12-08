import { createFileRoute } from '@tanstack/react-router';
import { TaskPage } from '@renderer/features/tasks/page/TaskPage';
import { loadTask, parseTaskParams, sheetLoaderDeps } from '@renderer/features/tasks/api/loaders';
import { taskPageSearchSchema } from '@renderer/features/tasks/api/search';

// A task's page; a missing or deleted task is its not-found. Its task note opens in the sheet at
// ?sheet=nte_….
export const Route = createFileRoute('/app/$workspaceId/tasks/$taskId')({
  params: parseTaskParams,
  validateSearch: taskPageSearchSchema,
  loaderDeps: sheetLoaderDeps,
  loader: ({ context, params, deps, preload }) =>
    loadTask({ ...context, preload }, params.taskId, deps.sheet),
  component: TaskPage,
});
