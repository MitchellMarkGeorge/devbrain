# Core: integrations and sync as functions

The plan for step 4 of [the redesign](redesign.md), with sample code. **All three of its pull requests are built; the code here is a sketch from before them, and was never compiled.** It uses the names the codebase had, so each sample can be read against the class it replaces. The four decisions it needed are made, and are written in below.

Where the first pull request differs from its sketch, the code is right:

- **The `connect` job ends once the account query has answered.** Storing the connection is a job after it, as a database write can't be cancelled and never held the one sign-in at a time.
- **What a sign-in waits on outside is raced with its signal** (`untilAborted`, `core/shared/abort.ts`), so a provider or keychain that ignores cancellation doesn't hold up a close.
- **Only a refresh the provider rejected calls `markNeedsReauth`** in `getAuth`. Credentials that can't be read are reported to the caller, and the gate and a run mark those.
- **`reconnect` reads its row inside its job**, so a call after the workspace closed rejects before it reads.

Where the second differs:

- **`runSource` takes its source's key itself** (`sync:<sourceId>`, `startRun` in `core/sync/run.ts`): it is skipped as `already_running` when the key is held, else runs as that job. The sketch of a run has no such check, which the table of what each piece of state becomes asks for. `SyncScheduler` still tracks its own runs, and starts a source's next one only after the last has settled, so it never meets a held key.
- **A run's signal is the caller's and its job's together**, so the scheduler still stops one, and closing the workspace would too.
- **A syncer is given the scope at each call** (`start(ws, …)`, `apply(ws, page)`), not when it is made as in the sketch, so it holds no database and a page is applied with the run's transaction as `db`. It is made with the provider's source and the clock.
- **A write takes `db` and `now`** (`SyncWrite`), not a transaction. A write's own functions, one per kind of row, take its `PageWrite`.
- **`applyEventPage` takes the provider's calendar id** and finds the row itself. Which calendars a run syncs is a pure function, `calendarsToSync` (`core/sync/calendar-selection.ts`), over what `readSelections` reads.
- **The writer's `reattachTasks` is `applyReattach`**, as the reconciler had a `reattachTasks` too, and its `removeTasks` is `removeSyncedTasks`.
- **How a run ended is `status_changed`**, as the area says it is sync's.
- **A page's listener that throws is logged by the workspace's stream**, in one line for every area, so it no longer names the source.
- **A run that throws is logged twice**, by its job and by the scheduler: only for a source that is gone, or a database that can't be written.

Where the third differs:

- **The scheduler queues under a key of its own**, `sync-queue:<sourceId>` (`queueKey`, `core/sync/scheduler.ts`), and `runSource` and `reconcileSource` keep `sync:<sourceId>`. As sketched, with one key for both, every run would have been skipped as already running. Two keys are two rules: `sync:` refuses a second run whoever asks, a direct call included, and the queue makes the scheduler's own runs wait for each other. Giving the scheduler the only key would have left a direct call unguarded.
- **A run's follow-up is in its job**, not a job queued behind it: the job is the run, its reconcile pass, then the follow-up if one was asked for. So switching the source off drops the follow-up with the run, as before, where the sketch's would have started and been skipped by the gate. `run_started` is sent once for the job.
- **The scheduler keeps an `aborted` flag for each source's run.** `Jobs.cancel` leaves a job waiting its turn to run. Without the flag, a source switched off, on, off and on again during a run would sync twice after it.
- **The gate still stops a queued run** in one case: a sync asked for by id once its source is off, behind the run that switching it off aborted.
- **A job starts in its caller's turn**, so the scheduler's yields first: the caller may be an integration change's listener, inside the command that sent it.
- **`stop()` aborts the runs**, and no longer waits for them.
- **The history fetch's key has the read's start in it** (`history:<calendarId>:<from>`), as a read that reaches further back is other work. Sharing is new: before, two reads of one gap each asked the provider. The read that joined leaves the announcement (`events_fetched`) and any log line to the one that started the fetch.
- **`fetchEventHistory` announces what it saved**, and the meetings' use case is `readMeetings`.
- **A reattach's refusal is thrown outside its job**, which would otherwise log it as failed. Closing the workspace stops a reattach waiting on its provider.
- **`close()` yields once before `jobs.shutdown()`**, which the sketch lacks. A note restored in the turn that closes the workspace is indexed by a job, and one asked for after the shutdown is refused.
- **Both log lines the second left are put right**: `Workspace`'s stream names the source when a listener throws on a sync change, and a run that throws is logged by its job alone (`Job sync:<sourceId> failed`).

## The plan in brief

- **Step 4 covers** about 7,300 lines in `core/integrations` and `core/sync`, and 13,000 lines of tests.
- **Every class but one becomes functions** over the workspace's scope. `SyncScheduler` stays a class, as agreed.
- **Almost all the state these classes hold is "is this work running now".** The job runner already tracks that, so it takes the state over.
- **Three pull requests, one after another.** Each needs the one before on `main`.
- **The four decisions are made.** They are summarised at the end.

## What is there today

`Workspace` builds eight objects by hand, each from the ones before, and wires three listeners to do work for them:

```ts
// core/workspace/workspace.ts, today
const { credentials, integrations } = createIntegrationServices(db, options, this.closing.signal);
integrations.onChange((change) => {
  if (change.type !== 'disconnected') return;
  const { taskIds, projectIds, eventIds } = change.deleted;
  removeFromIndex(this.scope.db, [...taskIds, ...projectIds, ...eventIds]);
  removeMentionItems(this.scope, [...taskIds, ...projectIds, ...eventIds]);
});
const syncState = new SyncStateManager(db, { logger });
const writer = new SyncWriter(db);
this.eventFetcher = new EventFetcher({
  db,
  integrations,
  writer,
  signal: this.closing.signal,
  logger,
});
const engine = new SyncEngine(db, { integrations, syncState, writer, logger });
this.detach = new DetachService(db, new TaskReconciler({ db, integrations, writer, logger }), {
  logger,
});
this.sync = new SyncScheduler({ engine, integrations, syncState, logger });
```

What those classes hold beyond the database:

| Class                | State                                | What it really is                                 |
| -------------------- | ------------------------------------ | ------------------------------------------------- |
| `CredentialStore`    | `locks`, a queue per integration     | One token refresh at a time                       |
| `IntegrationService` | `oauthFlow`                          | The one sign-in under way                         |
| `IntegrationService` | `reconnecting`                       | Integrations whose switches are refused meanwhile |
| `SyncEngine`         | `running`                            | Sources with a run in flight                      |
| `SyncScheduler`      | Timers, follow-ups, backoff restarts | State of its own                                  |

## What the integrations area connects through

The runtime hands a workspace four things today: a cipher, `fetch`, a browser opener and, in tests, a provider registry. They are two unrelated groups, and they part ways.

**Three belong to integrations.** The keychain cipher, the provider registry and the OAuth client are only ever used together, and only by the integrations area: sync reaches a provider through the gate and never touches them. They go on the workspace's scope as one field, named for the area that owns it.

```ts
// core/scope.ts
export interface WorkspaceScope {
  app: AppScope;
  info: WorkspaceInfo;
  db: Db;
  notesPath: string;
  changes: ChangeListeners<Change>;
  jobs: Jobs;
  logger: Logger;
  // the current time; a test fixes it
  now: () => Date;
  // what the integrations area connects through; nothing else reads it
  integrations: IntegrationAccess;
}

export interface IntegrationAccess {
  // each provider's client, sources and auth methods, built over the runtime's fetch
  providers: ProviderRegistry;
  // the browser sign-in
  oauth: OAuthClient;
  // seals and opens credentials; the keychain
  cipher: SecretCipher;
}
```

Building it is what `createIntegrationServices` does now, without the two services:

```ts
// core/integrations/access.ts
export function createIntegrationAccess(options: WorkspaceOptions): IntegrationAccess {
  const fetchFn = options.fetch ?? fetch;
  return {
    providers: options.providers ?? createProviderRegistry({ fetch: fetchFn }),
    oauth: createOAuthClient({
      fetch: fetchFn,
      // only http and https URLs reach the browser
      openExternal: guardOpenExternal(options.openExternal ?? unavailableBrowser),
    }),
    cipher: options.cipher ?? unavailableCipher,
  };
}
```

An ESLint rule holds the comment: only `core/integrations` reads `ws.integrations`. A signature then says who can reach a provider:

```ts
// cannot reach a provider
function createSubtask(ws: Pick<WorkspaceScope, 'db' | 'changes' | 'app'>, …): Task

// can, through the gate
function reattachTask(ws: ProviderAccess, id: TaskId): Promise<Task>
```

It is not on `AppScope`, though that is where it comes from: most commands take `app` to read a setting, so every one of them could then reach the network.

**The link opener leaves the scope.** `Workspace.openUrl` opens a link the user clicked, for one route. That is a desktop action, like showing a file in the file manager, so it joins the IPC layer's `Desktop`. Core keeps the check that a URL is http or https.

```ts
// ipc/desktop.ts
export interface Desktop {
  // …openFolder, showItem, the dialogs, as they are
  // opens a link in the browser; only http and https URLs are opened
  openUrl(url: string): Promise<void>;
}

// runtime/desktop.ts
openUrl: guardOpenExternal((url) => shell.openExternal(url)),

// ipc/routers/workspace.ts
openUrl: wsProcedure.input(urlInput).mutation(({ ctx, input }) => ctx.desktop.openUrl(input.url)),
```

## The clock

`ws.now()` is one function at the top of the scope, for any function that takes it. A test fixes it once, where it passes `now` to eight constructors today.

The areas converted before this get the time in their own ways: an option of the function in search and transfer, `new Date()` in tasks. One sweep after step 4 moves them onto `ws.now()`. A query takes a `Db`, not the scope, so one that needs the time takes it as an argument or takes a slice with `db` and `now`.

## The job runner says what is running

Three of the four pieces of state mean "refuse this while that is running". `Jobs.shared` joins and `Jobs.inOrder` queues, and neither refuses, so `Jobs` gains one method:

```ts
// core/shared/jobs.ts
export class Jobs {
  // …run, inOrder, shared, cancel, shutdown as they are

  /** Whether work asked for under `key` has not settled yet, waiting its turn included. */
  isRunning(key: string): boolean {
    for (const job of this.jobs) if (job.key === key) return true;
    return false;
  }
}
```

What each piece of state becomes:

| State today                           | Becomes                                                     |
| ------------------------------------- | ----------------------------------------------------------- |
| `CredentialStore.locks`               | `ws.jobs.shared('refresh:<integrationId>', …)`              |
| `IntegrationService.oauthFlow`        | `isRunning('connect')` refuses; `cancel('connect')` cancels |
| `IntegrationService.reconnecting`     | `isRunning('reconnect:<integrationId>')` refuses            |
| `SyncEngine.running`                  | `isRunning('sync:<sourceId>')` skips                        |
| `SyncScheduler.unsettledRuns`         | `inOrder('sync-queue:<sourceId>')`; `close()` waits for it  |
| `credentials.whenIdle()` in `close()` | Gone: a refresh is a job                                    |
| `Workspace`'s `closing` signal        | Gone: each job has its own signal                           |

## The gate

One file is the only way to a provider, as `IntegrationService`'s `with*` methods are today. The rule it enforces is unchanged: check the source, get fresh auth, and move the integration to `needs_reauth` when the provider rejects the credentials.

```ts
// core/integrations/gate.ts

// what a function that talks to a provider takes
export type ProviderAccess = Pick<
  WorkspaceScope,
  'db' | 'changes' | 'jobs' | 'integrations' | 'now' | 'logger'
>;

/**
 * Whether a source's provider may be asked now, without asking it: the source and its provider, or
 * why not. Reads only. Throws NotFoundError for an unknown source.
 */
export function sourceProvider(
  ws: Pick<WorkspaceScope, 'db' | 'integrations' | 'now'>,
  sourceId: ExternalSourceId,
): SourceProvider | SyncSkipReason {
  const target = readSyncTarget(ws.db, sourceId);
  const blocked = syncSkipReason(target, ws.now());
  if (blocked) return blocked;
  const provider = ws.integrations.providers.get(target.provider);
  return provider ? { target, provider } : SyncSkipReason.UNSUPPORTED;
}

/** Runs `call` for one source with its provider's part for `sourceType` and fresh auth. */
export async function withSource<T extends PartSourceType, R>(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  sourceType: T,
  call: (context: SourceCall<SourceParts[T]>) => Promise<R>,
  options: ProviderCallOptions = {},
): Promise<ProviderCallResult<R>> {
  const found = sourceProvider(ws, sourceId);
  if (typeof found === 'string') return { ok: false, reason: found };
  const { target, provider } = found;
  const source = target.sourceType === sourceType ? sourcePartOf(provider, sourceType) : undefined;
  if (source === undefined) return { ok: false, reason: SyncSkipReason.UNSUPPORTED };
  const { integrationId } = target;
  try {
    const auth = await getAuth(ws, integrationId, options);
    return { ok: true, value: await call({ sourceId, integrationId, target, source, auth }) };
  } catch (error) {
    // only a reconnect fixes rejected credentials
    if (error instanceof IntegrationAuthError) markNeedsReauth(ws, integrationId);
    throw error;
  }
}
```

`forEachSource` and `withProvider` follow the same shape. A caller reads the same as today, with the scope in front:

```ts
// before
const lookup = await this.integrations.withSource(sourceId, SourceType.TASKS, ({ source, auth }) =>
  source.resolveTasks(auth, externalIds, { signal }),
);

// after
const lookup = await withSource(ws, sourceId, SourceType.TASKS, ({ source, auth }) =>
  source.resolveTasks(auth, externalIds, { signal }),
);
```

## Credentials

`CredentialStore` becomes functions. Its queue of refreshes is one shared job per integration.

```ts
// core/integrations/credentials.ts

/**
 * Auth for an integration's provider calls. An OAuth token about to expire is refreshed first, one
 * refresh of an integration at a time: callers share the one running. `signal` only stops this
 * caller waiting: the refresh goes on and stores its tokens, as a provider that rotates refresh
 * tokens has replaced the old one by the time it answers.
 */
export async function getAuth(
  ws: ProviderAccess,
  integrationId: IntegrationId,
  { signal }: { signal?: AbortSignal } = {},
): Promise<Auth> {
  signal?.throwIfAborted();
  const current = await readCredentials(ws, integrationId);
  if (!needsRefresh(current.credentials, ws.now())) return toAuth(current.credentials);

  const refreshed = ws.jobs.shared(`refresh:${integrationId}`, async () => {
    // the job's own signal is ignored on purpose: a refresh always finishes and stores its tokens
    const latest = await readCredentials(ws, integrationId);
    if (!needsRefresh(latest.credentials, ws.now())) return toAuth(latest.credentials);
    try {
      return toAuth(await refresh(ws, integrationId, latest));
    } catch (error) {
      // a refresh the provider rejected: a direct call, where a listener acted on a change before
      if (error instanceof IntegrationAuthError) markNeedsReauth(ws, integrationId);
      throw error;
    }
  });
  return untilAborted(refreshed, signal);
}
```

The `refresh_rejected` change, and the listener in `createIntegrationServices` that acted on it, both go.

## Signing in

The one piece of `IntegrationService` with a flow of its own. "One sign-in at a time" and "Cancel" both come from the job's key.

```ts
// core/integrations/connect.ts
const CONNECT = 'connect';

export function connectWithOAuth(
  ws: ProviderAccess,
  providerId: Provider,
  options: ConnectOptions = {},
): Promise<Integration> {
  const provider = oauthProvider(ws, providerId); // throws UnsupportedByProviderError
  // a second sign-in is refused, not joined
  if (ws.jobs.isRunning(CONNECT)) throw new ConnectInProgressError();
  return ws.jobs.shared(CONNECT, async (signal) => {
    // signal aborts when cancelConnect cancels the key, or the workspace closes
    const authenticated = await authenticate(ws, provider, { type: AuthType.OAUTH }, signal);
    return storeConnection(ws, provider, authenticated, options);
  });
}

/** Cancels the sign-in waiting on the browser; false when there is none. */
export function cancelConnect(ws: Pick<WorkspaceScope, 'jobs'>): boolean {
  return ws.jobs.cancel(CONNECT);
}
```

A reconnect holds its integration's key, which the switches check:

```ts
// core/integrations/commands.ts
export function setIntegrationEnabled(
  ws: IntegrationWrite,
  id: IntegrationId,
  enabled: boolean,
  options: EnableOptions = {},
): Integration {
  // a reconnect writes the status when it ends
  if (ws.jobs.isRunning(`reconnect:${id}`)) throw new IntegrationBusyError(id);
  // …the write, as today
}
```

One detail to settle while building: `cancel` aborts with an `AbortError`, and today a cancelled sign-in rejects with `ConnectCancelledError`. The sign-in maps one to the other.

## Disconnecting

`Workspace` listens for `disconnected` today and removes the deleted rows from search and mentions. The command does it itself, in its transaction:

```ts
// core/integrations/commands.ts, inside disconnect's transaction
const deleted = removeMirroredRows(tx, id, options);
const ids = [...deleted.taskIds, ...deleted.projectIds, ...deleted.eventIds];
removeFromIndex(tx, ids);
removeMentionItems({ ...ws, db: tx }, ids);
ws.changes.emit({ area: 'integration', type: 'disconnected', integrationId: id, deleted, changed });
```

## A sync run

`SyncEngine.runSource` as a function. The syncers stay small objects made per run, since each holds one run's cursor.

```ts
// core/sync/run.ts
export async function runSource(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  options: RunOptions = {},
): Promise<SyncRunResult> {
  const run = new RunTally(sourceId);
  const finish = finisher(ws, run);
  const skip = (skipReason: SyncSkipReason) =>
    finish({ outcome: SyncRunOutcome.SKIPPED, skipReason });

  // an aborted run does no work at all: no reads, no auth, no pull
  if (options.signal?.aborted) return finish({ outcome: SyncRunOutcome.ABORTED });

  // 1. nothing runs for a source that is off, or for an integration that is off or rejected
  const found = sourceProvider(ws, sourceId);
  if (typeof found === 'string') return skip(found);
  const syncer = SYNCERS[found.target.sourceType].create(ws, found);
  if (!syncer) return skip(SyncSkipReason.UNSUPPORTED);

  // 2. and 3.
  const cursor = parseCursor(syncer, found.target);
  try {
    await pullPages(ws, sourceId, found.target, syncer, cursor, run, options.signal);
  } catch (error) {
    // whatever failed after an abort was cut short by it; report the abort, record nothing
    if (options.signal?.aborted) return finish({ outcome: SyncRunOutcome.ABORTED });
    return finish(recordFailure(ws, sourceId, found.target, error));
  }
  if (options.signal?.aborted) return finish({ outcome: SyncRunOutcome.ABORTED });

  // 4. success
  recordSyncOutcome(ws, sourceId, { ok: true, at: ws.now() });
  return finish({ outcome: SyncRunOutcome.COMPLETED });
}
```

A committed page is announced on the workspace's one stream, where the engine has listeners of its own today:

```ts
// core/sync/run.ts, after a page commits
ws.changes.emit({ area: 'sync', type: 'progress', sourceId, phase, itemsApplied, summary });
```

And the change tracker reads it there, sending the same events it sends now:

```ts
// ipc/changes.ts
case 'sync':
  if (change.type === 'progress') this.sendToWindows('sync.progress', syncProgressEvent(change));
  else this.sendToWindows('sources.changed', { sourceId: change.sourceId });
  return change.type === 'progress' ? change.summary.changed : ['externalSource'];
```

## The scheduler

It keeps its timers and its decisions. What it loses is its own bookkeeping of runs: the job runner has it.

```ts
// core/sync/scheduler.ts
export class SyncScheduler {
  // a follow-up asked for while a source's run is under way or queued
  private readonly pending = new Map<
    ExternalSourceId,
    { reconcile: boolean; settled: Promise<void> }
  >();

  constructor(private readonly ws: ProviderAccess) {}

  start(): void {
    // one of the two listeners that may start work; it writes nothing a caller relies on
    this.unsubscribe = this.ws.changes.add((change) => {
      if (change.area === 'integration') this.handleIntegrationChange(change);
    });
    // …the pass at start and the interval, as today
  }

  private requestRun(sourceId: ExternalSourceId, reconcile: boolean): Promise<void> {
    const waiting = this.pending.get(sourceId);
    // any number of triggers during a run ask for exactly one follow-up
    if (waiting) {
      waiting.reconcile ||= reconcile;
      return waiting.settled;
    }
    const request = { reconcile, settled: Promise.resolve() };
    this.pending.set(sourceId, request);
    request.settled = this.ws.jobs
      // inOrder, not shared: the next run waits for an aborted one to settle
      .inOrder(`sync:${sourceId}`, async (signal) => {
        this.pending.delete(sourceId);
        await runSource(this.ws, sourceId, { signal });
        if (request.reconcile) await reconcileSource(this.ws, sourceId, { signal });
        this.lastRunFinishedAt.set(sourceId, this.timers.now());
      })
      .catch(() => undefined);
    return request.settled;
  }

  private abortRun(sourceId: ExternalSourceId): void {
    this.ws.jobs.cancel(`sync:${sourceId}`);
  }

  /** Stops the timers. The runs are jobs, which closing the workspace waits for. */
  stop(): void {
    this.timers.clearInterval(this.tickInterval);
    this.unsubscribe?.();
  }
}
```

Two things this relies on:

- **`inOrder`, not `shared`.** After a cancel, `shared` frees its key at once, so a new run could start while the aborted one is still settling. The redesign note's jobs table said `shared`.
- **The gate stops a queued follow-up.** A follow-up waiting behind a run still starts after its source is switched off. `sourceProvider`'s check at the start of every run is what stops it, as it stops any run today.

## The calendar read that fetches history

The redesign note says `listEventsForCalendar` should call the fetch itself. That would make events import sync, which already imports events. So the read stays a plain query, and a use case in sync does both:

```ts
// core/sync/history.ts

/** Fetches each calendar's events from `from` up to what it has, a job shared per calendar. */
export function fetchEventHistory(
  ws: ProviderAccess,
  from: Date,
  calendarIds?: CalendarId[],
): Promise<CalendarId[]> {
  /* EventFetcher.fetchHistory, as a function */
}

/** A calendar range, fetching first what synced calendars have not loaded that far back. */
export async function readCalendarRange(
  ws: ProviderAccess,
  start: Date,
  end: Date,
  options: CalendarRangeOptions = {},
): Promise<Event[]> {
  await fetchEventHistory(ws, start, options.calendarIds);
  return listEventsForCalendar(ws.db, start, end, options);
}
```

```ts
// ipc/routers/events.ts
// before
listForCalendar: wsProcedure.input(rangeInput).query(({ ctx, input }) =>
  listEventsForCalendar(ctx.ws.db, input.start, input.end, input, ctx.workspace.fetchHistory)),

// after
listForCalendar: wsProcedure.input(rangeInput).query(({ ctx, input }) =>
  readCalendarRange(ctx.ws, input.start, input.end, input)),
```

## What `Workspace` is left with

```ts
// core/workspace/workspace.ts, after the third pull request
private constructor(
  private readonly sqliteClient: SqliteDatabaseClient,
  db: BetterSQLite3Database,
  readonly info: WorkspaceInfo,
  options: WorkspaceOptions,
) {
  const logger = options.logger ?? consoleLogger;
  this.scope = {
    app: options.app,
    info,
    db,
    notesPath: path.join(info.path, 'notes'),
    changes: new ChangeListeners<Change>('Workspace', { logger }),
    jobs: new Jobs(logger),
    logger,
    now: () => new Date(),
    integrations: createIntegrationAccess(options),
  };
  this.sync = new SyncScheduler(this.scope);
  // a synced calendar chosen or dropped syncs its source at once
  this.scope.changes.add((change) => {
    if (change.area !== 'calendar' || change.type !== 'selection_changed') return;
    const { sourceId } = change.calendar;
    if (sourceId !== null) this.sync.trigger('connected', sourceId);
  });
}

close(): Promise<void> {
  this.closePromise ??= (async () => {
    this.sync.stop();
    await this.scope.jobs.shutdown();
    this.sqliteClient.close();
  })();
  return this.closePromise;
}
```

That is a connection, a scope and a scheduler, which is what step 5 turns into `openWorkspace`.

## In a test

A test passes fake providers and a fixed clock on the scope, where it passes constructor options to five classes today:

```ts
// core/tests/sync/run.test.ts
const provider = fakeProvider({ tasks: [issue('ENG-1'), issue('ENG-2')] });
const ws = testScope(db, {
  integrations: { providers: registryOf(provider) },
  now: () => NOW,
});
const sourceId = connectFake(ws, provider);

const result = await runSource(ws, sourceId);

expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, itemsApplied: 2 });
expect(listTasks(db, { origin: 'external' }).items).toHaveLength(2);
```

## What each class becomes

| Today                          | Becomes                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `createIntegrationServices`    | `createIntegrationAccess`, called by `Workspace`                                                         |
| `Workspace.openUrl`            | `Desktop.openUrl`, in the IPC layer                                                                      |
| `CredentialStore`              | `integrations/credentials.ts`: `getAuth`, `sealCredentials`, `saveCredentials`, `prepareRevoke`          |
| `IntegrationService`, reads    | `integrations/queries.ts`: `listIntegrations`, `getIntegration`, `listProviders`                         |
| `IntegrationService`, switches | `integrations/commands.ts`: `setIntegrationEnabled`, `setSourceEnabled`, `markNeedsReauth`, `disconnect` |
| `IntegrationService`, sign-in  | `integrations/connect.ts`: `connectWithApiKey`, `connectWithOAuth`, `reconnect`, `cancelConnect`         |
| `IntegrationService`, `with*`  | `integrations/gate.ts`                                                                                   |
| `DetachService`                | `integrations/detach.ts` as functions                                                                    |
| `SyncStateManager`             | `sync/state.ts`                                                                                          |
| `SyncWriter`                   | `sync/write/*` as functions of a transaction; `PageWrite` stays                                          |
| `TaskReconciler`               | `sync/reconcile.ts`                                                                                      |
| `SyncEngine`                   | `sync/run.ts`: `runSource`, `reconcileSource`                                                            |
| `TaskSyncer`, `EventSyncer`    | Stay, made per run; `EventSyncer` loses its database handle                                              |
| `EventFetcher`                 | `sync/history.ts`: `fetchEventHistory`, `readCalendarRange`                                              |
| `SyncScheduler`                | Stays a class, built with the scope                                                                      |

## What stays as it is

- The provider contract, the clients, sources, mappers and schemas.
- The OAuth client, the loopback listener and PKCE.
- What a run does page by page: cursors, windows, reconcile, the removal rule, backoff and rate limits.
- The sync writers keep writing the tasks, projects and events tables themselves. Synced rows are the provider's, with rules of their own, so this is deliberate.
- Nothing a user can see changes.

## Three pull requests

Each needs the one before on `main`, so they cannot run in parallel.

1. **The scope's two fields, credentials, the gate and the integrations area.** `ws.integrations`, `ws.now`, `Jobs.isRunning`, the link opener on `Desktop`, and `CredentialStore` and `IntegrationService` as the files above. Sync, detach and the history fetch stay classes for now and call the gate's functions. This is the largest of the three.
2. **Sync as functions.** State, writers, reconcile and the run, with sync's changes on `ws.changes`.
3. **Detach, the history fetch and the scheduler.** `Workspace`'s last listeners and its `closing` signal go, and `close()` is down to three steps.

## What was decided

1. **`ws.integrations`** holds the provider registry, the OAuth client and the cipher. It is on the workspace's scope, not `AppScope`, and only the integrations area reads it. The link opener moves to the IPC layer's `Desktop`.
2. **`Jobs.isRunning(key)`** is how a second sign-in, a switch during a reconnect and a second run of a source are refused.
3. **`ws.now()`** is the clock, one function on the scope for every function that takes it. The areas already converted move onto it in a sweep of their own.
4. **`readCalendarRange` lives in sync.** It fetches older history when the range needs it, then calls the events area's plain read, so events never imports sync.
