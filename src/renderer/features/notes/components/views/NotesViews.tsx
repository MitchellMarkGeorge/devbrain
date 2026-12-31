import { GroupLoadError } from '@renderer/components';
import { useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { NoteListItem } from '@common/types';
import {
  Button,
  GroupHeading,
  ItemContextMenu,
  NoteCard,
  NoteList,
  NoteRowSkeleton,
  VirtualCardGrid,
  type NoteListGroup,
  type NoteListHandle,
} from '@renderer/components';
import { KeyScope, useListCommands, type ListPicker } from '@renderer/keyboard';
import { useGroupedPages } from '@renderer/shared/hooks/use-grouped-pages';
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
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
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
 * The notes as the page draws them (pages.md "Notes"): grouped by when each was last edited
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
  const query = useInfiniteQuery(
    noteListQuery(useWorkspaceApi(), noteListInput(resolved, today())),
  );
  const notes = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const more = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
  };
  return { query, notes, more };
}

/** The cards (Display › Cards): one grid, ungrouped, in the page's sort. */
function NotesCards({ resolved, search, onClearFilters, onNewNote }: NotesViewProps) {
  const { query, notes, more } = useNotePages(resolved);
  const actions = useNoteActions();
  const openEntity = useOpenEntity();
  const open = (note: { id: string }) => openEntity({ id: note.id });

  if (query.isPending) return <NotesLoading view="card" />;
  if (query.isLoadingError) return <NotesErrorState onRetry={() => query.refetch()} />;
  if (notes.length === 0)
    return (
      <NotesEmptyState
        filtered={hasFilters(search)}
        onClearFilters={onClearFilters}
        onNewNote={onNewNote}
      />
    );
  return (
    <VirtualCardGrid
      items={notes}
      getKey={(note) => note.id}
      gap="md"
      estimateRowHeight={140 + 16}
      aria-label="Notes"
      onEndReached={more}
      renderItem={(note) => (
        <ItemContextMenu
          render={
            <NoteCard
              note={note}
              data-note-id={note.id}
              role="link"
              aria-label={note.title || 'Untitled'}
              onOpen={() => open(note)}
              onOpenEntity={openEntity}
            />
          }
          menu={<NoteMenuItems note={note} actions={actions} onOpen={() => open(note)} />}
        />
      )}
    />
  );
}

/** The plain list (Display › Grouping › None): every note in the page's sort. */
function NotesList({ resolved, search, onClearFilters, onNewNote }: NotesViewProps) {
  const { query, notes, more } = useNotePages(resolved);
  if (query.isPending) return <NotesLoading view="list" />;
  if (query.isLoadingError) return <NotesErrorState onRetry={() => query.refetch()} />;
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
 * each group its own infinite query (`noteGroupQuery`, all four at once through `useGroupedPages`,
 * which the route's loader primes), sorted by the page's sort within it. A group with more notes than a page shows
 * "Show more"; one with none for these filters is left out. A date group has no glyph and no "+".
 */
function NotesGroups({ resolved, search, onClearFilters, onNewNote }: NotesViewProps) {
  const api = useWorkspaceApi();
  const day = today();
  const defs = noteGroups(resolved, day);
  const [collapsed, setCollapsed] = useState<readonly string[]>([]);
  // every group at once: there are four
  const grouped = useGroupedPages(
    defs.map((def) => ({
      id: def.id,
      query: (pages: number) =>
        noteGroupQuery(api, noteListInput(resolved, day, def.edited), pages),
    })),
  );

  const groups: NoteListGroup<NoteListItem>[] = defs.flatMap((def) => {
    const state = grouped.groups[def.id];
    const notes = state.items;
    // a group whose read failed stays, to say so: left out, the list would only look shorter
    if (!state.error && (state.pending || notes.length === 0)) return [];
    const isCollapsed = collapsed.includes(def.id);
    const hasMore = state.hasNextPage;
    return [
      {
        id: def.id,
        collapsed: isCollapsed,
        heading: (
          <GroupHeading
            label={def.label}
            icon={null}
            // the count once every note in it is loaded
            count={hasMore || state.error ? undefined : notes.length}
            collapsed={isCollapsed}
            onCollapsedChange={(value) =>
              setCollapsed((current) =>
                value ? [...current, def.id] : current.filter((id) => id !== def.id),
              )
            }
          />
        ),
        notes,
        footer: state.error ? (
          <GroupLoadError
            noun="notes"
            onRetry={() => grouped.retryGroup(def.id)}
            retrying={state.fetching}
          />
        ) : state.loadingMore ? (
          <NoteRowSkeleton />
        ) : hasMore ? (
          <div className={styles.more}>
            <Button
              size="sm"
              variant="ghost"
              disabled={state.fetching}
              onClick={() => grouped.showMore(def.id)}
            >
              Show more
            </Button>
          </div>
        ) : undefined,
      },
    ];
  });

  if (grouped.priming) return <NotesLoading view="list" grouped />;
  if (defs.length > 0 && defs.every((def) => grouped.groups[def.id].error)) {
    return <NotesErrorState onRetry={grouped.retry} />;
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
  const open = (note: { id: string }) => openEntity({ id: note.id });
  const [selected, setSelected] = useState<string[]>([]);
  const selectedNotes = notes.filter((note) => selected.includes(note.id));
  // the selection bar's picker that is open: its button's, or its key's (M)
  const [picker, setPicker] = useState<ListPicker | null>(null);

  const rowMenu = (note: NoteListItem) => (
    <NoteMenuItems note={note} actions={actions} onOpen={() => open(note)} />
  );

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
    <div className={styles.region}>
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
            rowMenu={rowMenu}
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
            rowMenu={rowMenu}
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
    </div>
  );
}
