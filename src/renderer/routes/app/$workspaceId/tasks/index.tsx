import { createFileRoute } from '@tanstack/react-router';
import { TasksPage } from '@renderer/features/tasks/page/TasksPage';
import { loadTasks, tasksLoaderDeps } from '@renderer/features/tasks/api/loaders';
import { tasksPageSearchSchema } from '@renderer/features/tasks/api/search';

// The tasks: list, group or board, with filters and sort in the URL (?view=board&sort=due_date),
// and the board's task sheet at ?sheet=tsk_….
export const Route = createFileRoute('/app/$workspaceId/tasks/')({
  validateSearch: tasksPageSearchSchema,
  loaderDeps: tasksLoaderDeps,
  loader: ({ context, deps, preload }) => loadTasks({ ...context, preload }, deps),
  component: TasksPage,
});
