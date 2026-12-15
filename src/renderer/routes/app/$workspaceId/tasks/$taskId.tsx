import { createFileRoute } from '@tanstack/react-router';
import { TaskPage } from '@renderer/features/tasks/page/TaskPage';
import { TaskPagePending } from '@renderer/features/tasks/page/TaskPagePending';
import { loadTask, parseTaskParams } from '@renderer/features/tasks/api/loaders';

// A task's page; a missing or deleted task is its not-found. It shows no sheet: its task note
// opens on its own page. While its loader is slow it shows the page's own skeleton.
export const Route = createFileRoute('/app/$workspaceId/tasks/$taskId')({
  params: parseTaskParams,
  loader: ({ context, params }) => loadTask(context, params.taskId),
  component: TaskPage,
  pendingComponent: TaskPagePending,
});
