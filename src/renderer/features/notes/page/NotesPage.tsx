import { PageContent, Page } from '@renderer/components';
import { CLEAR_FILTERS } from '../api/search';
import { useCreateNote } from '../hooks/use-create-note';
import { useNotesSearch } from '../hooks/use-notes-search';
import { NotesHeader } from '../components/views/NotesToolbar';
import { NotesView } from '../components/views/NotesViews';

/**
 * The notes page (`/app/$workspaceId/notes`, Proposals/Quiet/Notes): the header (New note, Filter
 * and Display, the filters that are set) over the notes grouped by when they were last edited, the
 * plain list or the cards, each reading its state from the URL.
 */
export function NotesPage() {
  const { search, resolved, setSearch } = useNotesSearch();
  const createNote = useCreateNote();
  const newNote = () => createNote();
  return (
    <Page title="Notes">
      <NotesHeader resolved={resolved} setSearch={setSearch} onNewNote={newNote} />
      <PageContent layout="list" data-testid="page" data-view={resolved.view}>
        <NotesView
          resolved={resolved}
          search={search}
          onClearFilters={() => setSearch(CLEAR_FILTERS)}
          onNewNote={newNote}
        />
      </PageContent>
    </Page>
  );
}
