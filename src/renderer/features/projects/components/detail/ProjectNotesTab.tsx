import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Add } from '@renderer/components/ui/icons';
import type { NoteListItem, Project } from '@common/types';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  EmptyIllustration,
  EmptyState,
  Inert,
  NoteList,
  PageContent,
  type NoteListHandle,
} from '@renderer/components';
import { KeyScope, useListCommands, type ListPicker } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useCreateNote } from '@renderer/features/notes/hooks/use-create-note';
import { useNoteActions } from '@renderer/features/notes/hooks/use-note-actions';
import { NoteMenuItems } from '@renderer/features/notes/components/menus/NoteMenus';
import { NotesSelectionBar } from '@renderer/features/notes/components/views/NotesSelectionBar';
import {
  NotesErrorState,
  NotesLoading,
} from '@renderer/features/notes/components/views/NotesStates';
import { projectNotesQuery } from '../../api/queries';
import { ProjectTabsBar } from './ProjectTabs';
import styles from './ProjectPage.module.css';

/**
 * The Notes tab: the project's tabs with New note at the row's end, over the Notes page's rows, the
 * most recently edited first, each without its project (every one is this project's). Rows select
 * as on the Notes page (the checkbox strip, the selection bar, the list keys), and right-click
 * shows a note's menu. A trashed project's notes are drawn inert.
 */
export function ProjectNotesTab({
  project,
  tabs,
  trashed,
}: {
  project: Project;
  /** the project's tabs, at the start of the row */
  tabs: ReactNode;
  trashed: boolean;
}) {
  const createNote = useCreateNote();
  const newNote = () => createNote({ projectId: project.id });
  return (
    <>
      <ProjectTabsBar
        tabs={tabs}
        end={
          !trashed && (
            <Button icon={Add} onClick={() => newNote()}>
              New note
            </Button>
          )
        }
      />
      <Inert when={trashed}>
        <PageContent layout="list" data-testid="project-notes">
          <ProjectNotesList project={project} onNewNote={newNote} />
        </PageContent>
      </Inert>
    </>
  );
}

function ProjectNotesList({ project, onNewNote }: { project: Project; onNewNote: () => void }) {
  const query = useInfiniteQuery(projectNotesQuery(project.id));
  const notes = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const byId = useMemo(() => new Map(notes.map((note) => [note.id as string, note])), [notes]);
  // the rows as drawn: without their project, which is this page's
  const rows = useMemo(() => notes.map((note) => ({ ...note, project: null })), [notes]);
  const actions = useNoteActions();
  const openEntity = useOpenEntity();
  const list = useRef<NoteListHandle<NoteListItem>>(null);
  // the note whose row was right-clicked: the menu is drawn for it
  const [menuNote, setMenuNote] = useState<NoteListItem | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const selectedNotes = notes.filter((note) => selected.includes(note.id));
  // the selection bar's picker that is open: its button's, or its key's (M)
  const [picker, setPicker] = useState<ListPicker | null>(null);
  const open = (note: { id: string }) => openEntity({ id: note.id });

  // the list keys, as the Notes page's: on the selected rows, or the focused one
  const keys = useListCommands(list, {
    open,
    toggleFavorite: (items) => actions.toggleFavorite(items.map((n) => byId.get(n.id) ?? n)),
    trash: (items) => {
      actions.trash(items.map((n) => byId.get(n.id) ?? n)).then((moved) => {
        if (moved) setSelected([]);
      });
    },
    openPicker: setPicker,
    pickers: ['project'],
  });

  if (query.isPending) return <NotesLoading view="list" />;
  if (query.isError) return <NotesErrorState onRetry={() => query.refetch()} />;
  if (notes.length === 0) {
    return (
      <EmptyState
        illustration={<EmptyIllustration name="pages" />}
        title="No notes yet"
        description="Notes you file in this project show up here."
        action={
          <Button size="sm" icon={Add} onClick={onNewNote}>
            New note
          </Button>
        }
      />
    );
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div className={styles.region} />}
        onContextMenu={(event) => {
          const row = (event.target as Element).closest<HTMLElement>('[data-note-id]');
          const note = row ? (byId.get(row.dataset.noteId ?? '') ?? null) : null;
          setMenuNote(note);
          if (!note) event.preventDefault();
        }}
      >
        {/* the bar is outside the list's key scope: keys on its buttons (↵ on Clear) are theirs */}
        <KeyScope name="list" ambient commands={keys} render={<div className={styles.region} />}>
          <NoteList
            ref={list}
            notes={rows}
            aria-label="Notes"
            data-scroll-restoration-id="project-note-list"
            selected={selected}
            onSelectedChange={setSelected}
            onOpen={open}
            onOpenEntity={openEntity}
            onEndReached={() => {
              if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
            }}
          />
        </KeyScope>
        <NotesSelectionBar
          notes={selectedNotes}
          actions={actions}
          picker={picker}
          onPickerChange={setPicker}
          onClear={() => {
            setSelected([]);
            // the bar is going: focus back to the list's focused row
            list.current?.moveFocus(0);
          }}
        />
      </ContextMenuTrigger>
      <ContextMenuContent>
        {menuNote && (
          <NoteMenuItems
            note={byId.get(menuNote.id) ?? menuNote}
            actions={actions}
            onOpen={() => open(menuNote)}
          />
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
