import { notFound } from '@tanstack/react-router';
import { isId, type NoteId } from '@common/ids';
import type { WorkspaceContext } from '@renderer/app/router';
import { loadPage, primeLinks, primeMentions } from '@renderer/shared/api/loaders';
import { noteContentQuery, noteGroupQuery, noteListQuery, noteTasksQuery } from './queries';
import {
  isGrouped,
  noteGroups,
  noteListInput,
  resolveNotesSearch,
  type NotesSearch,
} from './search';
import { today } from '@renderer/features/tasks/api/loaders';
import { primeSheet } from '@renderer/sheets/load-sheet';
import type { SheetId } from '@renderer/shared/lib/sheet';

// What the notes routes load before their first frame (routes/app/$workspaceId/notes/): they only
// prime React Query's cache, which the pages read.

/**
 * The list page (`loadPage`): the first page of notes, for the view's filters and sort; grouped,
 * each group's first page. A slower read draws the page's header at once and the list's loading
 * state under it.
 */
export function loadNotes(context: WorkspaceContext, search: NotesSearch) {
  return loadPage(primeNotes(context, search));
}

async function primeNotes(context: WorkspaceContext, search: NotesSearch) {
  const { queryClient } = context;
  const resolved = resolveNotesSearch(search);
  const day = today();
  if (isGrouped(resolved)) {
    await Promise.all(
      noteGroups(resolved, day).map((group) =>
        queryClient.query({
          ...noteGroupQuery(context, noteListInput(resolved, day, group.edited), 1),
          staleTime: 'static',
        }),
      ),
    );
    return;
  }
  await queryClient.infiniteQuery({
    ...noteListQuery(context, noteListInput(resolved, day)),
    staleTime: 'static',
  });
}

/** The note page's id, checked: anything but a note id is no page. */
export const parseNoteParams = {
  parse: ({ noteId }: { noteId: string }): { noteId: NoteId } => {
    if (!isId('note', noteId)) throw notFound();
    return { noteId };
  },
  stringify: ({ noteId }: { noteId: NoteId }) => ({ noteId }),
};

/**
 * The note page (`loadPage`): the note and its markdown, the task or event it links to, the tasks
 * made from it and what mentions it (the pills under the title), and what its sheet (a task made
 * from it) draws from. The tasks and mentions are read alongside the note, as they don't depend on
 * it. A missing note is the page's to show (its not-found).
 */
export function loadNote(context: WorkspaceContext, id: NoteId, sheet?: SheetId) {
  const { queryClient, trpc } = context;
  return loadPage(
    queryClient.infiniteQuery({ ...noteTasksQuery(context, id), staleTime: 'static' }),
    primeMentions(context, id),
    queryClient.query({ ...noteContentQuery(context, id), staleTime: 'static' }),
    queryClient
      .query({ ...trpc.notes.get.queryOptions({ id }), staleTime: 'static' })
      .then((note) => primeLinks(context, note)),
    primeSheet(context, { id: sheet }),
  );
}
