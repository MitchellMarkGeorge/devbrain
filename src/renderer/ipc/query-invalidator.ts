import type { Query, QueryClient } from '@tanstack/react-query';
import type { inferRouterInputs } from '@trpc/server';
import type { ChangedEntity } from '@common/ipc/changes';
import type { AppEvents } from '@common/ipc/app-events';
import type { WorkspaceId } from '@common/ids';
import type { AppRouter } from '@main/ipc/router';
import type { EventClient } from './events';

// Keeps what the renderer has cached in step with main (docs/ipc/change-propagation-research.md).
// Main says which entities changed: in a call's response, which the link hands to `onChanged`
// before the call settles, and as `db.changes` for the rest. Each cached query whose route reads
// one of those entities is invalidated, and React Query refetches the ones on screen.

// The routers and their routes: { tasks: { list: …, get: … }, notes: { … }, … }
type Routes = inferRouterInputs<AppRouter>;

// Every router and route, by path: 'tasks', 'tasks.list'. Routers are one level deep.
export type RoutePath = {
  [R in keyof Routes & string]: R | `${R}.${keyof Routes[R] & string}`;
}[keyof Routes & string];

// a route's input, by its path
type InputOf<P extends RoutePath> = P extends `${infer R extends keyof Routes & string}.${infer N}`
  ? N extends keyof Routes[R]
    ? Routes[R][N]
    : never
  : never;

// The entities each route reads, by router, or by full path to override its router. A route listed
// nowhere is refetched on every change: correct by default, and a line here makes it cheaper.
// Read across entities wherever a view shows one entity's rows inside another's. Keyed by
// RoutePath, so a key naming no route (a typo, or a route renamed or removed) fails to compile.
// A route that reads an entity only for some inputs gives a function of its input.
export const ENTITIES_READ_BY_ROUTE: {
  readonly [P in RoutePath]?:
    | readonly ChangedEntity[]
    | ((input: InputOf<P>) => readonly ChangedEntity[]);
} = {
  app: [],
  settings: ['settings'],
  workspaces: ['workspace'],
  // the app's update state, which only its own service changes
  updates: ['update'],
  workspace: [],
  // a task row shows its project, its linked event (in its calendar's colour) or note
  // `timeBlock`: the list's `notScheduledFrom` filter reads the time scheduled for each task
  tasks: ['task', 'project', 'note', 'event', 'calendar', 'timeBlock'],
  // stats count tasks; `withTasks` filters by them as tasks.list does (Focus reads time blocks)
  projects: ['project', 'task', 'timeBlock'],
  // a note row shows its project, its linked task or event (in its calendar's colour)
  notes: ['note', 'task', 'project', 'event', 'calendar'],
  // a note's markdown, from its file: refetched by no change. The note's editor is the only thing
  // that rewrites an existing note's markdown (sync, reattach, a rename's front matter, imports
  // and duplicates leave it alone or make new notes), and its saves write this cache themselves,
  // so a save never reads the file back (docs/editor.md). Anything that comes to rewrite it from
  // outside (a file watcher) must name an entity here.
  'notes.readContent': [],
  // the calendar view shows only visible calendars
  events: ['event', 'calendar'],
  // a note only when it leaves out the meetings with one (a note's Link to): a task page keeps the
  // whole list loaded for its Link to, and must not read it again on every save of a note beside it
  'events.listMeetings': (input) =>
    input.exclude?.linkedFrom?.includes('note')
      ? ['event', 'calendar', 'note']
      : ['event', 'calendar'],
  // a block shows its task's title and status, and leaves when the task is trashed or deleted
  timeBlocks: ['timeBlock', 'task'],
  // a disconnect turns its calendars into local ones
  calendars: ['calendar', 'externalSource'],
  // an event's row is drawn in its calendar's colour, as search's and a mention's are
  favorites: ['task', 'project', 'note', 'event', 'calendar'],
  // titles come from the entities, so an edit or archive changes the list too
  recents: ['recent', 'task', 'project', 'note', 'event', 'calendar'],
  archive: ['task', 'project', 'note'],
  // each match is its entity as its list returns it: a task or note row shows its links
  search: ['task', 'project', 'note', 'event', 'calendar'],
  // a row shows its source as it is now (a task's status, an event in its calendar's colour), and
  // a trashed source drops out
  mentions: ['mention', 'task', 'project', 'note', 'event', 'calendar'],
  integrations: ['integration', 'externalSource'],
  // fixed by the build: refetched by no change
  'integrations.providers': [],
  // counts the synced rows a disconnect would delete or keep, and those notes point at
  'integrations.previewDisconnect': [
    'integration',
    'externalSource',
    'task',
    'project',
    'event',
    'note',
  ],
  // a sync matches kept copies back to the account without writing the tasks, then reports its
  // run ended (externalSource); a reattach or "keep local" changes the tasks' links
  'integrations.keptCopies': ['integration', 'externalSource', 'task'],
  sync: ['integration', 'externalSource'],
  // mutations only: imports report the tasks and notes they create
  transfer: [],
};

// Routers whose data belongs to no workspace, kept when the open one changes.
const ROUTERS_OUTSIDE_WORKSPACES = new Set<string>([
  'app',
  'settings',
  'updates',
  'workspaces',
] satisfies RoutePath[]);

// a tRPC query key starts with its path, split: [['tasks', 'list'], { input, type }]
function routePathOf(query: Query): string[] {
  const [path] = query.queryKey;
  return Array.isArray(path) ? path.map(String) : [];
}

function inputOf(query: Query): unknown {
  return (query.queryKey[1] as { input?: unknown } | undefined)?.input;
}

// the table, looked up by a cached query's path, which may name no route
const ENTITIES_BY_PATH: Readonly<
  Record<
    string,
    readonly ChangedEntity[] | ((input: never) => readonly ChangedEntity[]) | undefined
  >
> = ENTITIES_READ_BY_ROUTE;

export function entitiesReadBy(
  path: readonly string[],
  input?: unknown,
): readonly ChangedEntity[] | 'everything' {
  const read = ENTITIES_BY_PATH[path.join('.')] ?? ENTITIES_BY_PATH[path[0]] ?? 'everything';
  return typeof read === 'function' ? read(input as never) : read;
}

const outsideWorkspaces = (query: Query) => ROUTERS_OUTSIDE_WORKSPACES.has(routePathOf(query)[0]);

/**
 * Cancels what is in flight for the old workspace and drops what was cached, refetching nothing: a
 * page still mounted is the old workspace's (hidden under the splash during a switch, or about to
 * be replaced), and must not fetch the new one's data. Removing a query doesn't tell the hooks
 * holding it, so that page doesn't render again; the next page's loaders fetch its data from the
 * workspace now open.
 */
export async function dropWorkspaceData(queryClient: QueryClient): Promise<void> {
  const filters = { predicate: (query: Query) => !outsideWorkspaces(query) };
  await queryClient.cancelQueries(filters);
  queryClient.removeQueries(filters);
}

export interface QueryInvalidator {
  /** Invalidates the queries reading these entities; resolves once the active ones refetched. */
  onChanged(entities: readonly ChangedEntity[]): Promise<void>;
  /** Drops what was cached for another workspace when `id` is not the one known to be open. */
  workspaceOpened(id: WorkspaceId | null): Promise<void>;
  /** Follows main's events; returns the function that stops. */
  listen(events: EventClient<AppEvents>): () => void;
}

export interface QueryInvalidatorOptions {
  queryClient: QueryClient;
  // where an event's failed refetch goes; the console by default
  onError?: (error: unknown) => void;
}

export function createQueryInvalidator(options: QueryInvalidatorOptions): QueryInvalidator {
  const { queryClient } = options;
  const onError = options.onError ?? ((error: unknown) => console.error(error));
  // the workspace whose data is cached; unknown until main first says
  let cachedWorkspaceId: WorkspaceId | null | undefined;
  // the workspace opening, from workspace.changed: set from the moment a switch starts until it
  // has opened or failed
  let openingWorkspaceId: WorkspaceId | null = null;

  function invalidateQueriesReading(entities: readonly ChangedEntity[]): Promise<void> {
    // While a workspace opens, the old one's data is about to go and the new one's isn't there
    // yet: main has let go of the old one before its sync runs settle, and their last events still
    // come. Refetching its queries then (the old page is still mounted, hidden under the splash)
    // only fails with workspace_not_open, so only what belongs to no workspace refetches.
    const switching = openingWorkspaceId !== null;
    return queryClient.invalidateQueries({
      predicate: (query) => {
        if (switching && !outsideWorkspaces(query)) return false;
        const entitiesRead = entitiesReadBy(routePathOf(query), inputOf(query));
        return (
          entitiesRead === 'everything' || entitiesRead.some((entity) => entities.includes(entity))
        );
      },
    });
  }

  async function workspaceOpened(id: WorkspaceId | null): Promise<void> {
    if (id === cachedWorkspaceId) return;
    cachedWorkspaceId = id;
    // the old workspace's data goes, and the workspace queries (which one is open) refetch
    await Promise.all([dropWorkspaceData(queryClient), invalidateQueriesReading(['workspace'])]);
  }

  // `workspace` here only refetches the workspace list: which workspace is open comes from
  // `workspace.changed` alone, through workspaceOpened
  async function onChanged(entities: readonly ChangedEntity[]): Promise<void> {
    if (entities.length === 0) return;
    await invalidateQueriesReading(entities);
  }

  return {
    onChanged,
    workspaceOpened,
    listen(events) {
      const unsubscribes = [
        events.on('db.changes', ({ entities }) => {
          onChanged(entities).catch(onError);
        }),
        events.on('workspace.changed', ({ id, opening }) => {
          openingWorkspaceId = opening;
          workspaceOpened(id).catch(onError);
        }),
        // a source's sync state (a run starting or ending, its error, its settings) and an
        // account's status change outside any call: what reads them (sync.status, the sidebar's
        // sync line, Integrations) refetches. The rows a run writes come as db.changes.
        events.on('sources.changed', () => {
          onChanged(['externalSource']).catch(onError);
        }),
        events.on('integrations.changed', () => {
          onChanged(['integration', 'externalSource']).catch(onError);
        }),
      ];
      return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    },
  };
}
