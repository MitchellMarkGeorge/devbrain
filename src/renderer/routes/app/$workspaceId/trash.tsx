import { createFileRoute } from '@tanstack/react-router';
import { TrashPage } from '@renderer/features/trash/page/TrashPage';
import { loadTrash } from '@renderer/features/trash/api/loaders';
import { trashSearchSchema } from '@renderer/features/trash/api/search';

// The trash, by kind in ?tab=projects|tasks|notes (every kind without it).
export const Route = createFileRoute('/app/$workspaceId/trash')({
  validateSearch: trashSearchSchema,
  loaderDeps: ({ search }) => ({ tab: search.tab }),
  loader: ({ context, deps }) => loadTrash(context, deps.tab),
  component: TrashPage,
});
