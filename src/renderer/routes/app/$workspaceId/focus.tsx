import { createFileRoute } from '@tanstack/react-router';
import { FocusPage } from '@renderer/features/tasks/page/FocusPage';
import { loadTasks } from '@renderer/features/tasks/api/loaders';
import { focusSearchSchema, focusTasksSearch } from '@renderer/features/tasks/api/search';

// Focus: the task list grouped by Focus, or its board (?view=board, with the task sheet at
// ?sheet=tsk_…), with its own filters and sort in the URL (?priority=high&sort=due_date).
export const Route = createFileRoute('/app/$workspaceId/focus')({
  validateSearch: focusSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => loadTasks(context, focusTasksSearch(deps)),
  component: FocusPage,
});
