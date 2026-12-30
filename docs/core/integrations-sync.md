# Core: integrations and sync as functions

A proposal for step 4 of [the redesign](redesign.md): what integrations and sync become once they
are functions over the scope, as every area of a workspace's content now is. **Nothing here is
built.** It settles the two questions that note left open (where the network and the keychain are
reached from, and the shape of the provider gate), names the decisions to make first, and splits
the work into pull requests.

## What is there today

About 7,300 lines in `core/integrations` and `core/sync`, and 13,000 of tests. `Workspace` builds it
all by hand:

- `createIntegrationServices` makes the provider registry, the OAuth client, a `CredentialStore`
  and an `IntegrationService`, from four options the runtime passes: `cipher`, `fetch`,
  `openExternal` and (in tests) `providers`.
- `SyncStateManager`, `SyncWriter`, `TaskReconciler`, `SyncEngine`, `EventFetcher`, `DetachService`
  and `SyncScheduler` are each built from the ones before.
- Three listeners in `Workspace` do work for them: a disconnect removes its rows from search and
  mentions, a detach or reattach indexes its tasks' mentions again, and a credential refresh the
  provider rejected moves its integration to `needs_reauth`.
- `close()` waits for `sync.stop()` and `credentials.whenIdle()` before `jobs.shutdown()`, and a
  `closing` signal of the workspace's own is passed into the services.

What these classes hold beyond the database:

| Class                | State                                                                 | What it is                    |
| -------------------- | --------------------------------------------------------------------- | ----------------------------- |
| `CredentialStore`    | `locks`: a queue per integration, so one refresh runs at a time       | work in flight                |
| `IntegrationService` | `oauthFlow`: the one sign-in under way, which a second refuses        | work in flight                |
| `IntegrationService` | `reconnecting`: integrations whose switches are refused meanwhile     | work in flight                |
| `SyncEngine`         | `running`: sources with a run, which a second run skips               | work in flight                |
| `SyncScheduler`      | timers, a run's one follow-up, when runs last ended, backoff restarts | state of its own, as agreed   |
| a syncer             | its cursor and counts for one run                                     | one run's state, made per run |

Everything but the scheduler's is "is this work running now", which the job runner already knows.

## Decision 1: where the network and the keychain are reached from

The redesign drew `ports` on the workspace's scope and flagged it: any command could then reach the
network. Three places it could go:

1. **On `WorkspaceScope`, as `ws.ports` (recommended).** A function that talks to a provider takes
   a slice with `ports` in it; one that does not, cannot. The signature keeps saying who reaches
   the network, which is the property the slices were for.
2. **On `AppScope`.** It is where they come from (the runtime passes them once, for every
   workspace). But most commands already take `app`, to read a setting, so every one of them could
   then reach the network and the slices would say nothing.
3. **Passed as an argument** to each function that needs them. Honest, but every sync function
   takes the scope and a second bag, through four layers.

What `ports` holds, assembled once when the workspace opens, as `createIntegrationServices` does
now:

```ts
export interface WorkspaceScope {
  // …
  // what reaches outside the workspace: only integrations, sync and link opening take it
  ports: {
    // seals and opens credentials; the keychain
    cipher: SecretCipher;
    // each provider's client, sources and auth methods, built over the runtime's fetch
    providers: ProviderRegistry;
    // the browser sign-in
    oauth: OAuthClient;
    // opens an http or https link in the browser
    openUrl: (url: string) => Promise<void>;
  };
}
```

`fetch` and `openExternal` themselves are not on it: nothing uses them but the registry and the
OAuth client, which are built from them. A test passes its fake providers as `ports.providers`, as
it passes `options.providers` today.

## Decision 2: the job runner learns to say what is running

Three of the four pieces of state above answer "refuse this while that is running", not "join what
is running":

- a second sign-in while one waits on the browser is `ConnectInProgressError`;
- switching an integration on or off while it reconnects is `IntegrationBusyError`;
- a second run of a source is skipped as `ALREADY_RUNNING`.

`Jobs.shared` joins, and `Jobs.inOrder` queues; neither refuses. So `Jobs` needs one more method:

```ts
// whether work asked for under this key has not settled yet
isRunning(key: string): boolean;
```

With it:

| State today                         | Becomes                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------ |
| `CredentialStore.locks`             | `ws.jobs.shared('refresh:<integrationId>', …)`: callers share the refresh      |
| `IntegrationService.oauthFlow`      | `isRunning('connect')` refuses; `cancel('connect')` is `cancelConnect`         |
| `IntegrationService.reconnecting`   | `isRunning('reconnect:<integrationId>')` refuses                               |
| `SyncEngine.running`                | `isRunning('sync:<sourceId>')` skips                                           |
| `credentials.whenIdle()` in `close` | gone: a refresh is a job, and ignores its signal so its tokens are stored      |
| `Workspace`'s `closing` signal      | gone: each job has its signal, aborted at shutdown with `WorkspaceClosedError` |

The alternative is a small object of flags somewhere, which is one area's state with no home.

## The gate

One file, `integrations/gate.ts`, is the only way to a provider, as `IntegrationService`'s `with*`
methods are today. Its functions keep their names and what they promise:

```ts
// what a function that talks to a provider takes
export type ProviderAccess = Pick<WorkspaceScope, 'db' | 'changes' | 'jobs' | 'ports' | 'logger'>;

// whether a source's provider may be asked now, without asking it: reads only
export function sourceProvider(
  ws: Pick<WorkspaceScope, 'db' | 'ports'>,
  sourceId: ExternalSourceId,
): SourceProvider | SyncSkipReason;

// one source, with its provider's part for the type and fresh auth
export function withSource<T extends PartSourceType, R>(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  sourceType: T,
  call: (context: SourceCall<SourceParts[T]>) => Promise<R>,
  options?: ProviderCallOptions,
): Promise<ProviderCallResult<R>>;

// every source of a type, each apart; never rejects
export function forEachSource<T extends PartSourceType, R>(/* as withSource, for all */);

// one source, with its provider's own implementation
export function withProvider<P extends Provider, R>(/* as today */);
```

The rule the service enforces stays: each checks the source first, gets fresh auth, and moves the
integration to `needs_reauth` when the provider rejects the credentials. `needs_reauth` is a direct
call (`markNeedsReauth(ws, id)`) from the gate and from the refresh, in place of the
`refresh_rejected` change a listener acts on today.

## What each class becomes

| Today                          | Becomes                                                                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `createIntegrationServices`    | building `ws.ports`, in `Workspace`                                                                                                       |
| `CredentialStore`              | `integrations/credentials.ts`: `getAuth(ws, id)`, `sealCredentials`, `saveCredentials`, `clearCredentials`, `prepareRevoke`, `canDecrypt` |
| `IntegrationService`, reads    | `integrations/queries.ts`: `listIntegrations`, `getIntegration`, `listProviders`, `previewDisconnect`                                     |
| `IntegrationService`, switches | `integrations/commands.ts`: `setIntegrationEnabled`, `setSourceEnabled`, `markNeedsReauth`, `disconnect`                                  |
| `IntegrationService`, sign-in  | `integrations/connect.ts`: `connectWithApiKey`, `connectWithOAuth`, `reconnect`, `cancelConnect`                                          |
| `IntegrationService`, `with*`  | `integrations/gate.ts`                                                                                                                    |
| `DetachService`                | `integrations/detach.ts` as functions: `detachTask`, `reattachTask`, the kept copies                                                      |
| `SyncStateManager`             | `sync/state.ts`: functions of a `Db`, and one command that records how a run ended                                                        |
| `SyncWriter`, `PageWrite`      | `sync/write/*`: functions of a transaction; `PageWrite` stays, the tally of one write                                                     |
| `TaskReconciler`               | `sync/reconcile.ts`: functions                                                                                                            |
| `TaskSyncer`, `EventSyncer`    | stay, made per run for that run's cursor; `EventSyncer` loses its database handle (below)                                                 |
| `SyncEngine`                   | `sync/run.ts`: `runSource(ws, sourceId)`, `reconcileSource(ws, sourceId)`, the syncers in a table                                         |
| `EventFetcher`                 | `sync/history.ts`: `fetchEventHistory(ws, from, calendarIds)`, a job shared per calendar                                                  |
| `SyncScheduler`                | stays a class, built with the scope                                                                                                       |

Their changes go on `ws.changes`, and the three listeners in `Workspace` become direct calls:

- `IntegrationChange` as `area: 'integration'`, `TaskLinkChange` as `area: 'taskLink'`, and sync's
  three (a page committed, a run started, how a run ended) as `area: 'sync'`.
- `disconnect` removes its rows from search and mentions itself, in its transaction.
- Detach and reattach index their tasks' mentions themselves.
- The `ChangeTracker` reads all of it from the one stream, and still sends `sync.progress`,
  `integrations.changed` and `sources.changed` as it does.

## The scheduler

It keeps what is its own: the interval timer, the pass at start, a run's one follow-up, when each
source's run last ended in this session, and where a manual sync restarted a backoff. What changes:

- It is built with the scope, and hears integration changes on `ws.changes`. It is one of the two
  listeners that may start work (the redesign's "Changes"); it writes nothing a caller relies on.
- A run is `ws.jobs.inOrder('sync:<sourceId>', …)`, not `shared`: after a cancel, `shared` frees its
  key at once, so a new run could start while the aborted one settles, and `inOrder` makes the next
  wait. This corrects the table in the redesign's "Jobs".
- `abortRun` is `ws.jobs.cancel('sync:<sourceId>')`. A follow-up queued behind a run still starts
  after its source is switched off; the gate's check at the start of every run is what stops it, as
  it stops any run today.
- `onProgress`, `onStatus` and `onRunStarted` go: they are on `ws.changes`.
- `close()` becomes `sync.stop()` (timers only), `jobs.shutdown()`, then SQLite.

## Two smaller choices

**The calendar read that fetches history.** `listEventsForCalendar` takes a `fetchHistory`
argument today, which the route passes from `Workspace`. Calling the fetch from the events area
instead would make events import sync, which imports events: a circle. So the read stays a pure
query in events, and a use case in sync, `readCalendarRange(ws, …)`, fetches what is missing and
then calls it. The route calls the use case. `listMeetings` the same.

**The clock.** Eight of these classes take a `now` for tests, passed down through their
constructors. As functions that is an option threaded through four calls. The areas converted so
far take `now` as an option where one function needs it; for sync it is proposed as
`ws.ports.now`, the one place the clock is a real dependency of everything. If it should be the same
everywhere, the other areas' options can follow later.

**While in `EventSyncer`.** It holds a database handle for two reads (which listed calendars a run
syncs, and a calendar's row id), which [follow-ups.md](../follow-ups.md) records as a stopgap. Its
recommended fix fits here: the reads move to the sync write functions, and the syncer holds no
database.

## What stays as it is

- The provider contract (`providers/provider.ts`), the clients, sources, mappers and schemas.
- The OAuth client, the loopback listener and PKCE.
- What a run does, page by page, and every rule in
  [the integrations design](../integrations/tech-design.md): cursors, windows, reconcile, the
  removal rule, backoff, rate limits.
- The sync writers still write the tasks, projects and events tables themselves, as the archive
  writes three areas' tables. Sync's rows are the provider's, with rules of their own (links,
  read-only, no mentions), so this is deliberate, and is said so in the code.
- No behaviour a user can see, so nothing on the website.

## Order of work

Three pull requests, one after the other: each needs the one before on `main`.

1. **Ports, credentials, the gate and the integrations area.** `ws.ports`; `Jobs.isRunning`;
   `CredentialStore` and `IntegrationService` as the five files above; `disconnect` indexing for
   itself. Sync, detach and the history fetch still classes, calling the gate's functions. The
   largest of the three: about 1,400 lines of source and their tests.
2. **Sync as functions.** State, writers, reconcile, the run and the syncers' database handle; sync's
   changes on `ws.changes`.
3. **Detach, the history fetch and the scheduler.** `detachTask` and `reattachTask`;
   `fetchEventHistory` and `readCalendarRange`; the scheduler built with the scope and running
   through jobs; `close()` down to its three steps; the last of `Workspace`'s listeners and its
   `closing` signal gone.

After the third, `Workspace` holds a connection, a scope and a scheduler, which is what step 5
turns into `openWorkspace`.

## To decide before it starts

1. **`ports` on the workspace's scope**, as above, or one of the other two places.
2. **`Jobs.isRunning`**, or another home for "refuse while running".
3. **The clock on `ports`**, or `now` as an option of each function, as the other areas have it.
4. **`readCalendarRange` in sync**, or keep passing the fetch into the events read as now.
