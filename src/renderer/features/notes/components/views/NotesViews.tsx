import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { useInfiniteQuery, useQueries, useQueryClient } from '@tanstack/react-query';
import type { NoteListItem } from '@common/types';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  GroupHeading,
  NoteCard,
  NoteList,
  NoteRowSkeleton,
  VirtualCardGrid,
  type NoteListGroup,
  type NoteListHandle,
} from '@renderer/components';
import { KeyScope, useListCommands, type ListPicker } from '@renderer/keyboard';
import { trpc } from '@renderer/ipc';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { NoteMenuItems } from '../menus/NoteMenus';
import { noteGroupQuery, noteListQuery } from '../../api/queries';
import {
  hasFilters,
  isGrouped,
  noteGroups,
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
 * The notes as the page draws them (Proposals/Quiet/Notes): grouped by when each was last edited
 * (the default), the plain list (Display › Grouping › None), or cards (Display › Cards). Each reads
 * its own notes and draws the empty, failed and loading states; a row or card opens its note, and
 * right-click shows its menu.
 */
export function NotesView(props: NotesViewProps) {
  const { resolved } = props;
  if (resolved.view === 'card') return <NotesCards {...props} />;
  if (isGrouped(resolved)) return <NotesGroups {...props} />;
  return <NotesList {...props} />;
}

/** The plain list and the cards' notes: `notes.list`'s pages, the next loading as the end nears. */
function useNotePages(resolved: ResolvedNotesSearch) {
  const query = useInfiniteQuery(noteListQuery(noteListInput(resolved, today())));
  const notes = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const more = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
  };
  return { query, notes, more };
}

/** The menu for the row or card under the pointer; elsewhere, the browser's own is kept off. */
function useNoteContextMenu(notes: readonly NoteListItem[]) {
  const byId = useMemo(() => new Map(notes.map((note) => [note.id as string, note])), [notes]);
  const [menuNote, setMenuNote] = useState<NoteListItem | null>(null);
  const onContextMenu = (event: MouseEvent) => {
    const row = (event.target as Element).closest<HTMLElement>('[data-note-id]');
    const note = row ? (byId.get(row.dataset.noteId ?? '') ?? null) : null;
    setMenuNote(note);
    if (!note) event.preventDefault();
  };
  // the note as it is now, should it have changed since the menu opened
  return { menuNote: menuNote && (byId.get(menuNote.id) ?? menuNote), onContextMenu };
}

/** The cards (Display › Cards): one grid, ungrouped, in the page's sort. */
function NotesCards({ resolved, search, onClearFilters, onNewNote }: NotesViewProps) {
  const { query, notes, more } = useNotePages(resolved);
  const actions = useNoteActions();
  const openEntity = useOpenEntity();
  const { menuNote, onContextMenu } = useNoteContextMenu(notes);
  const open = (note: { id: string }) => openEntity({ id: note.id });

  if (query.isPending) return <NotesLoading view="card" />;
  if (query.isError) return <NotesErrorState onRetry={() => query.refetch()} />;
  if (notes.length === 0)
    return (
      <NotesEmptyState
        filtered={hasFilters(search)}
        onClearFilters={onClearFilters}
        onNewNote={onNewNote}
      />
    );
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <VirtualCardGrid
            items={notes}
            getKey={(note) => note.id}
            gap="md"
            estimateRowHeight={140 + 16}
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
      <ContextMenuContent>
        {menuNote && (
          <NoteMenuItems note={menuNote} actions={actions} onOpen={() => open(menuNote)} />
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The plain list (Display › Grouping › None): every note in the page's sort. */
function NotesList({ resolved, search, onClearFilters, onNewNote }: NotesViewProps) {
  const { query, notes, more } = useNotePages(resolved);
  if (query.isPending) return <NotesLoading view="list" />;
  if (query.isError) return <NotesErrorState onRetry={() => query.refetch()} />;
  if (notes.length === 0)
    return (
      <NotesEmptyState
        filtered={hasFilters(search)}
        onClearFilters={onClearFilters}
        onNewNote={onNewNote}
      />
    );
  return <NoteListFrame notes={notes} onEndReached={more} />;
}

/**
 * The notes grouped by when each was last edited (Today, Yesterday, This week, Earlier; `noteGroups`),
 * each group its own query (`noteGroupQuery`, all four in one `useQueries`, which the route's
 * loader primes), sorted by the page's sort within it. A group with more notes than a page shows
 * "Show more"; one with none for these filters is left out. A date group has no glyph and no "+".
 */
function NotesGroups({ resolved, search, onClearFilters, onNewNote }: NotesViewProps) {
  const queryClient = useQueryClient();
  const day = today();
  const defs = noteGroups(resolved, day);
  // how many pages each group shows; "Show more" adds one
  const [pages, setPages] = useState<Readonly<Record<string, number>>>({});
  const [collapsed, setCollapsed] = useState<readonly string[]>([]);
  const results = useQueries({
    queries: defs.map((def) => {
      const input = noteListInput(resolved, day, def.edited);
      const shown = pages[def.id] ?? 1;
      return {
        ...noteGroupQuery(input, shown),
        // while "Show more" loads the next page, the notes shown so far stay on screen
        placeholderData: () =>
          shown > 1
            ? queryClient.getQueryData(noteGroupQuery(input, shown - 1).queryKey)
            : undefined,
      };
    }),
  });

  const groups: NoteListGroup<NoteListItem>[] = defs.flatMap((def, i) => {
    const result = results[i];
    const notes = result.data?.items ?? [];
    if (result.isPending || result.isError || notes.length === 0) return [];
    const isCollapsed = collapsed.includes(def.id);
    const hasMore = result.data.nextCursor !== null;
    return [
      {
        id: def.id,
        collapsed: isCollapsed,
        heading: (
          <GroupHeading
            label={def.label}
            icon={null}
            // the count once every note in it is loaded
            count={hasMore ? undefined : notes.length}
            collapsed={isCollapsed}
            onCollapsedChange={(value) =>
              setCollapsed((current) =>
                value ? [...current, def.id] : current.filter((id) => id !== def.id),
              )
            }
          />
        ),
        notes,
        footer:
          result.isFetching && result.isPlaceholderData ? (
            <NoteRowSkeleton />
          ) : hasMore ? (
            <div className={styles.more}>
              <Button
                size="sm"
                variant="ghost"
                disabled={result.isFetching}
                onClick={() =>
                  setPages((current) => ({ ...current, [def.id]: (current[def.id] ?? 1) + 1 }))
                }
              >
                Show more
              </Button>
            </div>
          ) : undefined,
      },
    ];
  });

  if (results.some((result) => result.isPending)) return <NotesLoading view="list" grouped />;
  if (results.length > 0 && results.every((result) => result.isError)) {
    return (
      <NotesErrorState
        onRetry={() => queryClient.refetchQueries({ queryKey: trpc.notes.list.pathKey() })}
      />
    );
  }
  if (groups.length === 0)
    return (
      <NotesEmptyState
        filtered={hasFilters(search)}
        onClearFilters={onClearFilters}
        onNewNote={onNewNote}
      />
    );
  return <NoteListFrame groups={groups} />;
}

/**
 * A `NoteList` as the page mounts it, flat or grouped: in an ambient `list` key scope with the
 * list keys (open; Move `m`, favorite `f` and trash ⌘⌫ on the selection or the focused row), which
 * work on arriving at the page, wherever focus was left outside another region; the row's
 * right-click menu, and the selection bar over its bottom.
 */
function NoteListFrame({
  notes: flat,
  groups,
  onEndReached,
}: {
  notes?: NoteListItem[];
  groups?: NoteListGroup<NoteListItem>[];
  onEndReached?: () => void;
}) {
  const notes = useMemo(
    () => flat ?? groups?.flatMap((group) => group.notes) ?? [],
    [flat, groups],
  );
  const actions = useNoteActions();
  const openEntity = useOpenEntity();
  const list = useRef<NoteListHandle<NoteListItem>>(null);
  const { menuNote, onContextMenu } = useNoteContextMenu(notes);
  const open = (note: { id: string }) => openEntity({ id: note.id });
  const [selected, setSelected] = useState<string[]>([]);
  const selectedNotes = notes.filter((note) => selected.includes(note.id));
  // the selection bar's picker that is open: its button's, or its key's (M)
  const [picker, setPicker] = useState<ListPicker | null>(null);

  const keys = useListCommands(list, {
    open,
    toggleFavorite: (rows) => actions.toggleFavorite(rows),
    trash: (rows) => {
      actions.trash(rows).then((moved) => {
        if (moved) setSelected([]);
      });
    },
    openPicker: setPicker,
    pickers: ['project'],
  });

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className={styles.region} />} onContextMenu={onContextMenu}>
        {/* the bar is outside the list's key scope: keys on its buttons (↵ on Clear) are theirs */}
        <KeyScope name="list" ambient commands={keys} render={<div className={styles.region} />}>
          {groups ? (
            <NoteList
              ref={list}
              groups={groups}
              aria-label="Notes"
              data-scroll-restoration-id="grouped-note-list"
              selected={selected}
              onSelectedChange={setSelected}
              onOpen={open}
              onOpenEntity={openEntity}
            />
          ) : (
            <NoteList
              ref={list}
              notes={notes}
              aria-label="Notes"
              data-scroll-restoration-id="note-list"
              selected={selected}
              onSelectedChange={setSelected}
              onOpen={open}
              onOpenEntity={openEntity}
              onEndReached={onEndReached}
            />
          )}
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
          <NoteMenuItems note={menuNote} actions={actions} onOpen={() => open(menuNote)} />
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
