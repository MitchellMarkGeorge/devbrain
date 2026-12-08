import { createFileRoute } from '@tanstack/react-router';
import { FocusPage } from '@renderer/features/tasks/page/FocusPage';
import { loadTasks } from '@renderer/features/tasks/api/loaders';
import { focusSearchSchema, focusTasksSearch } from '@renderer/features/tasks/api/search';

// Focus: the period's tasks, grouped by Focus (or ?group_by=project; ?group_by=none for one
// list), or their board
// (?view=board, with the task sheet at ?sheet=tsk_…), with its own filters and sort in the URL
// (?priority=high&sort=due_date).
export const Route = createFileRoute('/app/$workspaceId/focus')({
  validateSearch: focusSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps, preload }) =>
    loadTasks({ ...context, preload }, focusTasksSearch(deps), 'focus'),
  component: FocusPage,
});
