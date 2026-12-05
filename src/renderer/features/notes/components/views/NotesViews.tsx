import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { NoteListItem } from '@common/types';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  NoteCard,
  NoteList,
  VirtualCardGrid,
  type NoteListHandle,
} from '@renderer/components';
import { KeyScope, useListCommands } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { NoteMenuItems } from '../menus/NoteMenus';
import { noteListQuery } from '../../api/queries';
import {
  hasFilters,
  noteListInput,
  type NotesSearch,
  type ResolvedNotesSearch,
} from '../../api/search';
import { today } from '@renderer/features/tasks/api/loaders';
import { useNoteActions } from '../../hooks/use-note-actions';
import { NotesEmptyState, NotesErrorState, NotesLoading } from './NotesStates';
import { NotesSelectionBar } from './NotesSelectionBar';
import styles from './NotesView.module.css';

export interface NotesViewProps {
  resolved: ResolvedNotesSearch;
  search: NotesSearch;
  onClearFilters: () => void;
  onNewNote: () => void;
}

/**
 * The notes, as a list (Figma `7158:11693`) or cards (`7158:12276`), over `notes.list`'s pages,
 * loading the next as the end comes near. A row or card opens its note; right-click shows its menu
 * (`7175:29569`). In the list, rows select (their checkbox, or X) with the selection bar over the
 * bottom, and the list keys move, open (↵), favorite (`f`) and trash (⌘⌫) the selection or the
 * focused row, from arriving at the page (its scope is ambient).
 */
export function NotesView({ resolved, search, onClearFilters, onNewNote }: NotesViewProps) {
  const query = useInfiniteQuery(noteListQuery(noteListInput(resolved, today())));
  const notes = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const byId = useMemo(() => new Map(notes.map((note) => [note.id as string, note])), [notes]);
  const actions = useNoteActions();
  const openEntity = useOpenEntity();
  const list = useRef<NoteListHandle<NoteListItem>>(null);
  // the note whose row or card was right-clicked: the menu is drawn for it
  const [menuNote, setMenuNote] = useState<NoteListItem | null>(null);
  const open = (note: { id: string }) => openEntity({ id: note.id });
  const more = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
  };

  // the selected notes, by id; on the list view only
  const [selected, setSelected] = useState<string[]>([]);
  const selectedNotes = notes.filter((note) => selected.includes(note.id));

  // the list keys, the list's own: on the selected rows, or the focused one. Its scope is ambient,
  // so they work on arriving at the page, wherever focus was left outside another region
  const keys = useListCommands(list, {
    open,
    toggleFavorite: (rows) => actions.toggleFavorite(rows),
    trash: (rows) => {
      actions.trash(rows).then((moved) => {
        if (moved) setSelected([]);
      });
    },
  });

  if (query.isPending) return <NotesLoading view={resolved.view} />;
  if (query.isError) return <NotesErrorState onRetry={() => query.refetch()} />;
  if (notes.length === 0)
    return (
      <NotesEmptyState
        filtered={hasFilters(search)}
        onClearFilters={onClearFilters}
        onNewNote={onNewNote}
      />
    );

  // the menu is for the row or card under the pointer; elsewhere, the browser's own is kept off
  const onContextMenu = (event: MouseEvent) => {
    const row = (event.target as Element).closest<HTMLElement>('[data-note-id]');
    const note = row ? (byId.get(row.dataset.noteId ?? '') ?? null) : null;
    setMenuNote(note);
    if (!note) event.preventDefault();
  };

  return (
    <ContextMenu>
      {resolved.view === 'card' ? (
        <ContextMenuTrigger
          render={
            <VirtualCardGrid
              items={notes}
              getKey={(note) => note.id}
              gap="md"
              estimateRowHeight={156 + 16}
              aria-label="Notes"
              onEndReached={more}
              renderItem={(note) => (
                <NoteCard
                  note={note}
                  data-note-id={note.id}
                  role="link"
                  aria-label={note.title || 'Untitled'}
                  onOpen={() => open(note)}
                  onOpenEntity={openEntity}
                />
              )}
            />
          }
          onContextMenu={onContextMenu}
        />
      ) : (
        <ContextMenuTrigger
          render={<div className={styles.region} />}
          onContextMenu={onContextMenu}
        >
          {/* the bar is outside the list's key scope: keys on its buttons (↵ on Clear) are theirs */}
          <KeyScope name="list" ambient commands={keys} render={<div className={styles.region} />}>
            <NoteList
              ref={list}
              notes={notes}
              aria-label="Notes"
              selected={selected}
              onSelectedChange={setSelected}
              onOpen={open}
              onOpenEntity={openEntity}
              onEndReached={more}
            />
          </KeyScope>
          <NotesSelectionBar
            notes={selectedNotes}
            actions={actions}
            onClear={() => {
              setSelected([]);
              // the bar is going: focus back to the list's focused row
              list.current?.moveFocus(0);
            }}
          />
        </ContextMenuTrigger>
      )}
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
