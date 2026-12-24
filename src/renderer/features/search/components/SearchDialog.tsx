import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  Tasks,
  Failed,
  Focus,
  Notes,
  Projects,
  Home,
  Add,
  Settings,
  Trash,
  Integrations,
  type IconComponent,
} from '@renderer/components/ui/icons';
import {
  TaskStatus,
  type Event,
  type ExternalRef,
  type Meeting,
  type SearchCounts,
  type SearchEntityType,
  type SearchResult,
} from '@common/types';
import {
  Button,
  ColourBar,
  Command,
  CommandCollection,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandHint,
  CommandInput,
  CommandItem,
  CommandList,
  CommandToolbar,
  EmptyIllustration,
  EmptyState,
  glyphColor,
  Icon,
  Kbd,
  isDetached,
  providerOf,
  resolveColor,
  SourcePill,
  StatusIcon,
  ToggleGroup,
  useFormat,
  type Format,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import {
  commandShortcut,
  KeyScope,
  useCommandList,
  useKeyboard,
  useKeyboardState,
  useRunCommand,
  type Command as AppCommand,
} from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import { eventEntityRef, type EntityRef } from '@renderer/shared/lib/entities';
import { meetingsAround } from '@renderer/shared/lib/calendar/link-occurrences';
import { originalStartKey } from '@common/original-starts';
import { useDebouncedValue } from '@renderer/shared/hooks/use-debounced-value';
import {
  GROUP_LABELS,
  groupResults,
  occurrenceOfResult,
  type ResultOccurrence,
  nextFilter,
  withAll,
  type SearchFilter,
} from '../lib/results';
import { highlightToText } from '@renderer/editor/highlight';
import { SearchHighlight } from './SearchHighlight';
import { useAtRest, type AtRest, type EntityItem } from '../hooks/use-at-rest';
import styles from './SearchDialog.module.css';

/**
 * How long typing pauses before a search is asked for. Long enough that results change when the
 * user stops, not mid-word at a normal typing speed (a key every 150–250ms); a search itself
 * takes a few milliseconds.
 */
export const SEARCH_DEBOUNCE_MS = 300;
// the most results one search returns (the route's page limit); search.counts counts them all
const SEARCH_LIMIT = 200;
const RECENT_LIMIT = 5;

// "Go to" lists the commands that go to a page, `nav.<page>`, with these icons
const PAGE_ICONS: Record<string, IconComponent> = {
  'nav.home': Home,
  'nav.focus': Focus,
  'nav.tasks': Tasks,
  'nav.projects': Projects,
  'nav.notes': Notes,
  'nav.calendar': Calendar,
  'nav.integrations': Integrations,
  'nav.settings': Settings,
  'nav.trash': Trash,
};
const NEW_NOTE = 'note.new';

type Row =
  // `meeting`: the one of a repeating event the row is
  | { kind: 'result'; key: string; result: SearchResult; meeting?: Meeting }
  // a recent entity, or a type's latest while nothing is typed; `meta` is its right-hand text
  | { kind: 'entity'; key: string; item: EntityItem; meta: string }
  | { kind: 'command'; key: string; command: AppCommand; shortcut?: string };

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

  // The list drawn isn't for what is typed yet: Recent and Go to before the first search lands,
  // or the search before's results. Enter then would open the row highlighted there, something
  // the user never looked for (type a title and press Enter at once: a Recent opened). It waits
  // for the search of what is typed instead, and opens its first result.
  const stale = typed && !failed && (shown === null || shown.query !== query.trim());
  const awaited = useRef<string | null>(null);
  const firstRow = groups[0]?.items[0];
  useEffect(() => {
    if (awaited.current === null || stale) return;
    const wanted = awaited.current;
    awaited.current = null;
    // typed on since: that Enter was for another text
    if (wanted === query.trim() && firstRow && !showEmptyQuery) open(firstRow);
  });

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && stale && !event.nativeEvent.isComposing) {
      event.preventDefault();
      (event as { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
      awaited.current = query.trim();
      return;
    }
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

/** The registry's "go to a page" commands, with the keys the keymap binds them to. */
function useGoToRows(): Row[] {
  const commands = useCommandList();
  const { keymap, platform } = useKeyboard();
  const { mode } = useKeyboardState();
  return useMemo(
    () =>
      commands
        .filter(({ id }) => id in PAGE_ICONS)
        .map((command) => ({
          kind: 'command' as const,
          key: command.id,
          command,
          shortcut: commandShortcut(keymap, command.id, mode, platform),
        })),
    [commands, keymap, mode, platform],
  );
}

/**
 * A result's occurrence on the right of its row: the event's bar in its colour (green when it has
 * none, as its pill draws it), then "Weekly 1:1, Jun 16".
 */
function OccurrenceMeta({ title, day, color }: ResultOccurrence) {
  return (
    <span className={styles.occurrence}>
      <ColourBar color={resolveColor(color, 'green')} />
      <span className={styles.occurrenceText}>
        {title}, {day}
      </span>
    </span>
  );
}

function SearchRow({ row, onOpen }: { row: Row; onOpen: (row: Row) => void }) {
  const format = useFormat();
  const shared = { value: row, onClick: () => onOpen(row) };
  switch (row.kind) {
    case 'result': {
      const { result } = row;
      const { entity } = result;
      const occurrence = occurrenceOfResult(result, format.formatDate);
      return (
        <CommandItem
          {...shared}
          variant="result"
          icon={entityIcon(
            result.entityType,
            result.entityType === 'task' ? result.entity.status : null,
            result.entityType === 'project'
              ? result.entity.color
              : result.entityType === 'event'
                ? (result.entity.color ?? result.entity.calendar.color)
                : null,
          )}
          trailing={'external' in entity ? sourcePill(entity.external, result.key) : undefined}
          description={result.body ? <SearchHighlight html={result.body} /> : undefined}
          meta={
            result.entityType === 'event'
              ? eventTime(
                  foundEventRef(result.entity, row.meeting, format.now).startAt,
                  result.entity.allDay,
                  format,
                )
              : occurrence && <OccurrenceMeta {...occurrence} />
          }
        >
          <SearchHighlight html={result.title} />
        </CommandItem>
      );
    }
    case 'entity': {
      const { item } = row;
      const { entity } = item;
      const status = item.entityType === 'tasks' ? item.entity.status : null;
      const color =
        item.entityType === 'projects'
          ? item.entity.color
          : item.entityType === 'events'
            ? (item.entity.color ?? item.entity.calendar.color)
            : null;
      return (
        <CommandItem
          {...shared}
          variant="result"
          icon={entityIcon(TYPE_OF[item.entityType], status, color)}
          trailing={'external' in entity ? sourcePill(entity.external) : undefined}
          meta={row.meta}
        >
          {entity.title || 'Untitled'}
        </CommandItem>
      );
    }
    case 'command':
      return (
        <CommandItem {...shared} icon={PAGE_ICONS[row.command.id]} shortcut={row.shortcut}>
          {row.command.title.replace(/^Go to /, '')}
        </CommandItem>
      );
  }
}

const TYPE_OF: Record<EntityItem['entityType'], SearchEntityType> = {
  tasks: 'task',
  notes: 'note',
  projects: 'project',
  events: 'event',
};

const TYPE_NAMES: Record<EntityItem['entityType'], string> = {
  tasks: 'Task',
  notes: 'Note',
  projects: 'Project',
  events: 'Event',
};

// a recent row's right side: an event's day and time ("Today 10:30 AM"), else what it is
function entityMeta(item: EntityItem, format: Format): string {
  if (item.entityType !== 'events') return TYPE_NAMES[item.entityType];
  return eventTime(item.entity.startAt, item.entity.allDay, format);
}

// when an event is: "Today 10:30 AM", or its day alone for an all-day one
function eventTime(startAt: Date, allDay: boolean, format: Format): string {
  return allDay
    ? format.formatDue(startAt)
    : `${format.formatDue(startAt)} ${format.formatTime(startAt)}`;
}

/**
 * What a found event's row opens, and so the time it shows: the meeting it is, or the event where
 * it opens with none named (a one-off, or a repeating event with no meeting around now).
 */
function foundEventRef(
  event: Event,
  meeting: Meeting | undefined,
  now: Date,
): EntityRef & { startAt: Date } {
  if (meeting) return { id: event.id, ...meeting };
  const ref = eventEntityRef(event, now);
  return { ...ref, startAt: ref.startAt ?? event.startAt };
}

/**
 * An entity's glyph: a task's status, a note's page, a project's folder in its colour, an event's
 * bar in its colour. Colours from core are untrusted; resolveColor parses them as #rrggbb.
 */
function entityIcon(
  type: SearchEntityType,
  status: TaskStatus | null,
  color: string | null,
): ReactNode {
  switch (type) {
    case 'task':
      return <StatusIcon status={status ?? TaskStatus.NOT_STARTED} />;
    case 'note':
      return <Icon icon={Notes} />;
    case 'project':
      return <Icon icon={Projects} style={{ color: glyphColor(resolveColor(color, 'blue')) }} />;
    case 'event':
      return (
        <span className={styles.bar}>
          <ColourBar color={resolveColor(color, 'green')} height={14} />
        </span>
      );
  }
}

/**
 * A synced item's key ("ENG-124") as its source pill; none for a local one or one with no key. A
 * search result's `keyHtml` is that key with what the query matched in bold, drawn in its place
 * when it is the same key: the index follows every write, so it differs only for a moment.
 */
function sourcePill(external: ExternalRef | null | undefined, keyHtml?: string | null): ReactNode {
  if (!external?.key) return undefined;
  return (
    <SourcePill provider={providerOf(external)} detached={isDetached({ external })}>
      {keyHtml && highlightToText(keyHtml) === external.key ? (
        <SearchHighlight html={keyHtml} />
      ) : (
        external.key
      )}
    </SourcePill>
  );
}
