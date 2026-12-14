import { createFileRoute } from '@tanstack/react-router';
import { NotePage } from '@renderer/features/notes/page/NotePage';
import { NotePagePending } from '@renderer/features/notes/page/NotePagePending';
import { loadNote, parseNoteParams } from '@renderer/features/notes/api/loaders';
import { sheetLoaderDeps } from '@renderer/features/tasks/api/loaders';
import { notePageSearchSchema } from '@renderer/features/notes/api/search';

// A note's page; a missing or deleted note is its not-found. A task made from it opens in the
// sheet at ?sheet=tsk_…. While its loader is slow it shows the page's own skeleton.
export const Route = createFileRoute('/app/$workspaceId/notes/$noteId')({
  params: parseNoteParams,
  validateSearch: notePageSearchSchema,
  loaderDeps: sheetLoaderDeps,
  loader: ({ context, params, deps }) => loadNote(context, params.noteId, deps.sheet),
  component: NotePage,
  pendingComponent: NotePagePending,
});
