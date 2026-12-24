import { useMemo, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  Tasks,
  Failed,
  Notes,
  Projects,
  Add,
  type IconComponent,
} from '@renderer/components/ui/icons';
import type { SearchCounts, SearchEntityType, SearchResult } from '@common/types';
import {
  Button,
  Command,
  CommandCollection,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandHint,
  CommandInput,
  CommandList,
  CommandToolbar,
  EmptyIllustration,
  EmptyState,
  Kbd,
  ToggleGroup,
  useFormat,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { KeyScope, useCommandList, useRunCommand } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import { eventEntityRef, type EntityRef } from '@renderer/shared/lib/entities';
import { meetingsAround } from '@renderer/shared/lib/calendar/link-occurrences';
import { originalStartKey } from '@common/original-starts';
import { useDebouncedValue } from '@renderer/shared/hooks/use-debounced-value';
import { GROUP_LABELS, groupResults, nextFilter, withAll, type SearchFilter } from '../lib/results';
import { useAtRest, type AtRest } from '../hooks/use-at-rest';
import styles from './SearchDialog.module.css';
import { NEW_NOTE, Row, SearchRow, entityMeta, foundEventRef } from './SearchRow';
import { useGoToRows } from '../hooks/use-go-to-rows';

/**
 * How long typing pauses before a search is asked for. Long enough that results change when the
 * user stops, not mid-word at a normal typing speed (a key every 150–250ms); a search itself
 * takes a few milliseconds.
 */
export const SEARCH_DEBOUNCE_MS = 300;
// the most results one search returns (the route's page limit); search.counts counts them all
const SEARCH_LIMIT = 200;
const RECENT_LIMIT = 5;

interface ShownSearch {
  query: string;
  // the type it was searched for
  filter: SearchFilter;
  results: SearchResult[];
}

const NO_RESULTS: SearchResult[] = [];
const NO_COUNTS: SearchCounts = { task: 0, note: 0, project: 0, event: 0 };

interface Group {
  value: string;
  count?: number;
  items: Row[];
}

export interface SearchDialogProps extends ModalProps {
  /** opens a result or a recent entity where it lives (`useOpenEntity`) */
  onOpenEntity: (entity: EntityRef) => void;
  /** the no-results state's "New task": Create task with what was searched as its title */
  onNewTask?: (title: string) => void;
}

/**
 * ⌘K search (Figma `7170:14844`): `search.search` as the user types, debounced, grouped by type
 * with the type filter (Tab and ⇧Tab switch it); "Recent" and "Go to" while nothing is typed; and
 * New task / New note when nothing matches. ↑↓ move, ↵ opens. Shown with `useOpenSearch`.
 */
export function SearchDialog({ onOpenEntity, onNewTask, ...props }: SearchDialogProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const searched = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const format = useFormat('minute');
  const runCommand = useRunCommand();
  const close = () => props.onOpenChange(false);

  // the selected type's results (every type's for "All"), and how many of each type match
  const search = useQuery({
    ...trpc.search.search.queryOptions({
      query: searched,
      entityType: filter === 'all' ? [] : [filter],
      limit: SEARCH_LIMIT,
      withMeetings: true,
    }),
    enabled: searched !== '',
  });
  const countsQuery = useQuery({
    ...trpc.search.counts.queryOptions({ query: searched }),
    enabled: searched !== '',
  });
  const recents = useQuery({
    ...trpc.recents.list.queryOptions({ limit: RECENT_LIMIT }),
    enabled: query.trim() === '',
  });
  const goTo = useGoToRows();
  const commands = useCommandList();
  const canNewNote = commands.some(({ id }) => id === NEW_NOTE);

  const typed = query.trim() !== '';
  // The last search that finished, and what it found; and the last counts. While something is
  // typed, the dialog draws them (results or the no-results state, and the filter's counts) until
  // the next ones finish, so typing or switching the filter never blanks the list or flashes "No
  // results". They are kept when the box is emptied (which shows Recent and Go to), so typing
  // again shows them until the new search lands. A query search cannot read ("(") finds nothing
  // in core rather than failing.
  const [shown, setShown] = useState<ShownSearch | null>(null);
  const finished = search.data;
  if (
    typed &&
    finished &&
    (shown?.results !== finished || shown.query !== searched || shown.filter !== filter)
  ) {
    setShown({ query: searched, filter, results: finished });
  }
  const [shownCounts, setShownCounts] = useState<SearchCounts | null>(null);
  const counted = countsQuery.isError ? NO_COUNTS : countsQuery.data;
  if (typed && counted && shownCounts !== counted) setShownCounts(counted);
  const results = shown?.results ?? NO_RESULTS;
  // the type they are of: the filter before, until the selected one's search lands
  const resultsFilter = shown?.filter ?? filter;
  // the search failed (after React Query's retries): said so in place of the list, never as "No
  // results", until a search finishes
  // Retry's search, until it settles: a query with no results goes back to pending as it is read
  // again, which would drop the message and show Recent and Go to meanwhile
  const [retrying, setRetrying] = useState<string | null>(null);
  const retryingHere = retrying !== null && retrying === searched;
  const failed = typed && (search.isError || retryingHere);

  // Recent and Go to (or a type filter's latest) while nothing is typed, and while the dialog's
  // first search runs
  const showEmptyQuery = !typed || (shown === null && !failed);
  // the counts go with results, so none show beside Recent and Go to, even when search.counts
  // answers before the first search does
  const counts = !showEmptyQuery && shownCounts ? withAll(shownCounts) : undefined;
  // With a type filter, the type's latest instead of Recent and Go to (null). As with the results,
  // the list before stays until the next one is read, so switching the filter never empties the
  // dialog for a frame.
  const latest = useAtRest(showEmptyQuery && filter !== 'all' ? filter : null);
  const [atRest, setAtRest] = useState<AtRest | null>(null);
  const nextAtRest = filter === 'all' ? null : latest;
  if (showEmptyQuery && nextAtRest !== undefined && nextAtRest !== atRest) setAtRest(nextAtRest);
  const groups = useMemo<Group[]>(() => {
    if (failed) return [];
    if (showEmptyQuery && atRest) {
      if (!atRest.items.length) return [];
      return [
        {
          value: atRest.label,
          items: atRest.items.map(
            (item): Row => ({
              kind: 'entity',
              key: item.entity.id,
              item,
              meta:
                atRest.by === 'updated'
                  ? format.formatRelative(item.entity.updatedAt)
                  : entityMeta(item, format),
            }),
          ),
        },
      ];
    }
    if (showEmptyQuery) {
      const recent = (recents.data?.items ?? []).map(
        (item): Row => ({
          kind: 'entity',
          key: item.entity.id,
          item,
          meta: entityMeta(item, format),
        }),
      );
      return [
        ...(recent.length ? [{ value: 'Recent', count: recent.length, items: recent }] : []),
        ...(goTo.length ? [{ value: 'Go to', items: goTo }] : []),
      ];
    }
    return groupResults(results, resultsFilter, shownCounts).map(
      ({ label, count, results: matches }) => ({
        value: label,
        count,
        items: matches.flatMap((result): Row[] => {
          const { id } = result.entity;
          const meetings =
            result.entityType === 'event' ? meetingsAround(result.meetings ?? [], format.now) : [];
          // none around now: the event alone, opening on its next meeting or its last
          if (meetings.length === 0) return [{ kind: 'result', key: id, result }];
          return meetings.map((meeting) => ({
            kind: 'result',
            key: `${id}:${originalStartKey(meeting.originalStart)}`,
            result,
            meeting,
          }));
        }),
      }),
    );
  }, [
    failed,
    showEmptyQuery,
    atRest,
    recents.data,
    goTo,
    results,
    resultsFilter,
    shownCounts,
    format,
  ]);

  const open = (row: Row) => {
    close();
    switch (row.kind) {
      case 'result':
        onOpenEntity(
          row.result.entityType === 'event'
            ? foundEventRef(row.result.entity, row.meeting, format.now)
            : { id: row.result.entity.id },
        );
        break;
      case 'entity':
        onOpenEntity(
          row.item.entityType === 'events'
            ? eventEntityRef(row.item.entity, format.now)
            : { id: row.item.entity.id },
        );
        break;
      case 'command':
        runCommand(row.command.id);
        break;
    }
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    setFilter((current) => nextFilter(current, event.shiftKey ? -1 : 1));
  };

  // the search shown found nothing (it stays, as results do, while the next one runs)
  const noResults = !failed && typed && shown !== null && results.length === 0;
  // a type filter with nothing typed, and none of that type to list
  const noneAtRest =
    showEmptyQuery && atRest && !atRest.failed && atRest.items.length === 0 ? atRest.type : null;

  return (
    <CommandDialog {...props}>
      <KeyScope name="dialog">
        <Command
          bare
          items={groups}
          filter={null}
          value={query}
          onValueChange={(next: string, details) => {
            if (details.reason !== 'item-press') setQuery(next);
          }}
        >
          <CommandInput
            placeholder="Search tasks, notes, projects and events…"
            aria-label="Search"
            onKeyDown={onInputKeyDown}
            trailing={<Kbd variant="raised">Esc</Kbd>}
          />
          <CommandToolbar>
            <ToggleGroup
              variant="views"
              aria-label="Result type"
              value={filter}
              onValueChange={(value: string) => setFilter(value as SearchFilter)}
              items={[
                { value: 'all', label: 'All', count: counts?.all },
                filterItem('task', 'Tasks', Tasks, counts?.task),
                filterItem('note', 'Notes', Notes, counts?.note),
                filterItem('project', 'Projects', Projects, counts?.project),
                filterItem('event', 'Events', Calendar, counts?.event),
              ]}
            />
          </CommandToolbar>
          {noneAtRest && (
            <CommandEmpty>
              {noneAtRest === 'event'
                ? 'No events viewed yet'
                : `No ${GROUP_LABELS[noneAtRest].toLowerCase()} yet`}
            </CommandEmpty>
          )}
          {failed && (
            <CommandEmpty>
              <EmptyState
                placement="inline"
                className={styles.empty}
                icon={Failed}
                title="Search failed"
                description="Something went wrong searching this workspace."
                data-testid="search-error"
                action={
                  <Button
                    size="sm"
                    disabled={retryingHere}
                    onClick={() => {
                      const query = searched;
                      setRetrying(query);
                      void search
                        .refetch()
                        .finally(() =>
                          setRetrying((current) => (current === query ? null : current)),
                        );
                      if (countsQuery.isError) void countsQuery.refetch();
                    }}
                  >
                    {retryingHere ? 'Retrying…' : 'Retry'}
                  </Button>
                }
              />
            </CommandEmpty>
          )}
          {noResults && (
            <CommandEmpty>
              <EmptyState
                placement="inline"
                className={styles.empty}
                illustration={<EmptyIllustration name="search" />}
                title={`No ${resultsFilter === 'all' ? 'results' : GROUP_LABELS[resultsFilter].toLowerCase()} for “${shown?.query}”`}
                description="Try fewer words, or check the spelling. Items in the trash aren’t searched."
                action={
                  (onNewTask || canNewNote) && (
                    <span className={styles.actions}>
                      {onNewTask && (
                        <Button
                          size="sm"
                          icon={Add}
                          onClick={() => {
                            close();
                            onNewTask(shown?.query ?? '');
                          }}
                        >
                          New task “{shown?.query}”
                        </Button>
                      )}
                      {canNewNote && (
                        <Button
                          size="sm"
                          icon={Notes}
                          onClick={() => {
                            close();
                            runCommand(NEW_NOTE);
                          }}
                        >
                          New note
                        </Button>
                      )}
                    </span>
                  )
                }
              />
            </CommandEmpty>
          )}
          <CommandList aria-label="Results">
            {(group: Group) => (
              <CommandGroup
                key={group.value}
                items={group.items}
                label={group.value}
                count={group.count}
              >
                <CommandCollection>
                  {(row: Row) => <SearchRow key={row.key} row={row} onOpen={open} />}
                </CommandCollection>
              </CommandGroup>
            )}
          </CommandList>
          <CommandFooter>
            <CommandHint keys="↑↓">Navigate</CommandHint>
            <CommandHint keys="↵">Open</CommandHint>
            <CommandHint keys="Tab">Change filter</CommandHint>
          </CommandFooter>
        </Command>
      </KeyScope>
    </CommandDialog>
  );
}

// a filter item, with its count once a search has finished
function filterItem(
  value: SearchEntityType,
  label: string,
  icon: IconComponent,
  count: number | undefined,
) {
  return { value, label, icon, count };
}
