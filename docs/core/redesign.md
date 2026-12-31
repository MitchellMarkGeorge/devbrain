# Core: a redesign

A proposal for how `src/main/core` is built: what its code is made of, how it reaches what it
needs, and how two parts of its data model change. The code as it is stays described by `CLAUDE.md`
and the other notes in `docs/`; this note says where it is going and why, so the work can be picked
up a piece at a time. [Order of work](#order-of-work) says how far it has got.

Agreed in outline in December 2026. The structure is done (steps 1 to 5). Of the two parts that
change the data model, the items and links tables wait on the owner's decision
([The items and links spine](#the-items-and-links-spine)), and the notes reconciler is shelved
([Notes as a reconciled source](#notes-as-a-reconciled-source)).

## What stays

The outside of core is sound, and none of it changes:

- The four layers (`runtime` → `ipc` → `core` → `db`) and the ESLint rules that hold them.
- Thin routes: one call into core, with an input schema, returning what core returns.
- Typed errors (`CoreError` and its codes in `src/common/errors.ts`).
- `Db`, synchronous queries, and a Promise only for real async work.
- The provider split: a client, its sources, and the syncers built on them.
- The read models (`details.ts`), filters and pagers (`filter.ts`, `shared/pagination.ts`).
- `ChangeListeners` and the `ChangeTracker`: core says what changed, main turns it into the
  entities the renderer refetches.

## What is wrong today

Each of these is a cost paid again with every feature.

1. **Service classes that hold no state.** `TaskService`, `IntegrationService` and `ArchiveService`
   are about 1,000 lines each. Most services hold a database handle and a `ChangeListeners` and
   nothing else, so the class adds a constructor, wiring and a `this`, and no behaviour. A write
   that must join another's transaction needs a second method beside the first
   (`createTaskTrees` and `insertTaskTrees(tx)`, which hands back an `emitCreated` for the caller
   to call at the right moment).
2. **Wiring by hand.** `Workspace`'s constructor builds some twenty objects in an order that
   matters, and then about 150 lines of `onChange` listeners keep search and mentions in step with
   every service. Search is indexed three ways: through those listeners for the user's writes,
   by `SyncWriter` calling `search` directly, and by `Workspace.onArchiveChange` reading rows again
   after a restore.
3. **Two rules for when a change is sent.** Most are sent after the commit; some "as the
   transaction's last step", so that what a listener writes commits with the rows. Which one a
   change uses is a comment on its type.
4. **Values threaded through constructors.** `taskDefaults` is a closure made in `DevBrain`, passed
   to `WorkspaceService`, then `Workspace`, then `TaskService` and `TransferService`, so that two
   functions can read a setting.
5. **Work in the background, drained by a list.** `Workspace.close()` waits in turn for sync, token
   refreshes, note saves, and search's and mentions' index writes, each through its own `whenIdle`.
   A new kind of background work has to remember to add itself.
6. **Four tables that are one idea.** Tasks, projects, notes and events can all be trashed,
   favorited, viewed, searched, mentioned and linked, and the schema says none of it.
   `shared/stamped.ts` unions the four tables for favorites and recents. `FavoritesService` has
   eight near-identical methods. `mentions` has no foreign keys, so a deleted item's rows are
   removed by hand. "Each task and each event occurrence takes one note" is checked in code
   (`claimLink`), in more than one place.
7. **A note is a file and a row, kept together by care.** Per-note save queues, files removed
   again when a row fails, a drain at close. Nothing watches the folder: an edit made outside
   DevBrain is never read.
8. **Which workspace a call is for is a global.** A route reads `devBrain.currentWorkspace` when
   the call arrives. (Fixed: step 5's first half, in [Order of work](#order-of-work).)

## The design in one page

- **Core's code is functions.** Each area has `queries.ts` and `commands.ts`; a function takes what
  it needs as its first argument.
- **What it needs is a scope.** A scope is a plain object of the reusable things (the database,
  jobs, the change stream, the logger, the settings). There are two: one for the app, one per open
  workspace. A function names the slice of it that it uses.
- **A command does its own follow-on writes.** It updates search and mentions itself, in its
  transaction, by calling them. Nothing is kept in step by a listener.
- **Changes are for telling, not doing.** One change stream per workspace says what changed, for
  the renderer. Anything that must happen because of a write is a direct call.
- **Background work is a job.** One runner per workspace starts it, can cancel it, and waits for
  it at close.
- **A class only where state outlives a call** and no general tool can hold it. In core that is the
  sync scheduler, and the small generic tools (`ChangeListeners`, `Jobs`).
- **The call names its workspace.** The renderer sends the workspace id of its URL with every
  call; main looks the open workspace up by it.
- **Items and links** become tables of their own, and **notes** are brought in line with their
  files by one reconciler. Each is a larger change with its own section and its own condition.

## Scopes

A scope is an easy way to reach the things many areas use. It is not a home for an area's own
state: nothing goes on it that only one area would read.

```ts
// core/scope.ts
export interface AppScope {
  // the DevBrain folder
  rootPath: string;
  // the open settings.json
  settingsFile: SettingsStore;
  // settings and workspace changes
  changes: ChangeListeners<AppChange>;
  logger: Logger;
  // the workspaces open now, by id
  open: Map<WorkspaceId, OpenWorkspace>;
  // app-level work: opening, closing and deleting a workspace run one at a time
  jobs: Jobs;
  // the current time, for what the app stamps outside any workspace
  now: () => Date;
}

export interface WorkspaceScope {
  app: AppScope;
  info: WorkspaceInfo;
  // the connection, or a transaction when one command runs inside another's
  db: Db;
  notesPath: string;
  jobs: Jobs;
  changes: ChangeListeners<Change>;
  logger: Logger;
  // the current time; a test fixes it
  now: () => Date;
  // what the integrations area connects through; nothing else reads it
  integrations: {
    providers: ProviderRegistry;
    oauth: OAuthClient;
    cipher: SecretCipher;
  };
}

// an open workspace: its scope, and the two objects with state of their own
export interface OpenWorkspace {
  scope: WorkspaceScope;
  sync: SyncScheduler;
  reminders: ReminderService;
  // stops its sync, waits for its jobs and closes SQLite, whose connection nothing else here holds
  close: () => Promise<void>;
}
```

**What a workspace is built with is an argument.** The keychain cipher, `fetch`, the providers, the
browser opener, the migrations folder and sync's logger (`WorkspaceOptions`) are on neither scope. They
are passed to what opens, creates or imports a workspace, `openWorkspace(app, workspaceOptions, id)`:
most commands take `app`, so on `AppScope` every one of them could reach the network.

**A function takes the slice it uses.** With every dependency on one object, a function that took
the whole scope would hide what it depends on. So a signature narrows it:

```ts
type TaskWrite = Pick<WorkspaceScope, 'db' | 'changes' | 'app'>;

export function createSubtask(ws: TaskWrite, parentId: TaskId, options: CreateSubTaskOptions): Task;
```

The signature then says this function never touches a file or the network, and its test builds
three fields.

**Settings are read through the scope**, like anything else, which removes the `taskDefaults`
closure:

```ts
// core/settings/queries.ts
export function getSetting<P extends SettingPath>(
  app: Pick<AppScope, 'settingsFile'>,
  path: P,
): SettingAt<P>;

// core/settings/commands.ts
export function setSetting<P extends SettingPath>(
  app: AppScope,
  path: P,
  value: SettingAt<P>,
): void {
  app.settingsFile.set(path, value);
  app.changes.emit({ area: 'settings', type: 'updated', settings: getSetting(app, 'settings') });
}

// in a task command
const inherits = getSetting(ws.app, 'settings.tasks').subtaskInheritanceRules;
```

A workspace's own settings (its manifest) are functions over `WorkspaceScope` in the same way.

### The clock

`ws.now()` is the one clock of a workspace's functions, which a test fixes through `testScope`.
`app.now()` is the app's, for what is stamped outside any workspace (a workspace's `createdAt` and
`lastOpenedAt`, the name of a backup set aside), and an open workspace's `now` reads it, so fixing the
app's (`testAppScope({ now })`) fixes both.

- **A command** reads it once for everything it stamps in a call.
- **A query that needs the time** takes a slice with `db` and `now` (`TaskRead`, `ProjectRead`,
  `SearchRead`, `MentionRead`) and reads it once, so a page is filtered and drawn as of one time.
  `listMeetings` takes the time itself, as sync has already fetched history for the same one.
- **Pure functions and helpers** (`newTaskValues`, `taskFilter`, `withListDetails`) take the time as
  an argument.

What stays outside it:

- **`createdAt` and `updatedAt`**, which the schema stamps (`src/main/db/schema/utils.ts`): it has no
  scope.
- **Measurements and timers**: how long a sync run took, the scheduler's timers (injectable on their
  own) and the OAuth loopback's timeouts.
- **The provider clients and the OAuth client**, built with a clock of their own (`now` in their
  options, the real one by default): when a rate limit ends and when a token expires.
- **What runs before there is a scope**: `openApp` recovers a broken registry or settings file first,
  so the names of the copies it keeps take the real time.

### The call names its workspace

Opening a workspace stays as heavy as it is (a backup, the migrations, sync and the index builds
started), and stays where it is: `/app/$workspaceId`'s `beforeLoad`. What changes is how a call
finds the workspace it is for.

- The renderer's tRPC client is one a workspace, and its link adds that workspace's id to every
  call's envelope, so no route lists it as an input.
- `wsProcedure`'s middleware looks it up: `ctx.app.open.get(workspaceId)`. One that is not open
  fails with `workspace_not_open`. **A call never opens a workspace.**
- `ctx.ws` is that workspace's scope; `ctx.workspace` the `OpenWorkspace`, for the few routes that
  need `sync`.

`app.open` may hold one entry for as long as opening a workspace closes the one before, as it does
now. The gain today is a guarantee: a call made for one workspace cannot run against another during
a switch. It is also what a second window on another workspace would need.

## An area

```
core/tasks/
  index.ts      what other areas and ipc may import
  commands.ts   writes
  queries.ts    reads
  details.ts    rows as the read model (as now)
  filter.ts     a list's conditions and its pager (as now)
  types.ts      the options its functions take
  rules.ts      pure functions: data in, data out, no scope
```

A query takes a `Db`, or a slice with `now` when it needs the time ([The clock](#the-clock)). A
command takes its slice of the scope:

```ts
// core/tasks/queries.ts
export function listTasks(
  ws: TaskRead,
  filter: TaskFilterOptions,
  sort: TaskSortOptions,
  page: PageOptions,
): Page<TaskListItem>;

// core/tasks/commands.ts
export function createTask(ws: TaskWrite, options: CreateTaskOptions): Task {
  const row = ws.db
    .insert(tasks)
    .values(newTaskValues(ws.db, options, ws.now()))
    .returning()
    .get();
  const task = { ...row, external: null };
  indexTask(ws.db, task);
  indexMentions(ws.db, task.id, task.description);
  ws.changes.emit({ area: 'task', type: 'created', task });
  return task;
}
```

**One command inside another's transaction is the same function**, given a scope whose `db` is the
transaction. There is no second method and nothing handed back:

```ts
// core/projects/commands.ts
export function createProject(ws: ProjectWrite, options: CreateProjectOptions): Project {
  return ws.db.transaction((tx) => {
    const inTx = { ...ws, db: tx };
    const project = insertProject(inTx, options);
    for (const task of options.tasks ?? []) createTask(inTx, { ...task, projectId: project.id });
    return project;
  });
}
```

**A command keeps search and mentions in step itself**, by calling `indexTask(tx, task)` and its
like in its own transaction. This is what sync's writes do today, made the one way: the user's
writes, sync's, an import's and a restore's all index by the same call. The cost is that a command
must remember the call. With the spine it is one `indexItem(tx, id)` for every type.

**What can be pure, is.** `newTaskValues`, the recurrence maths, the provider mappers and sync's
selection rules take data and return data. They take no scope, and are kept apart (`rules.ts`,
`recurrence.ts`, `mapper.ts`) so they stay that way. The rest is not pure, as it reads and writes a
database; what the scope gives it is that every dependency is an argument.

**Work across areas is a use case**, a command in the area that owns the idea, calling the others'
commands. Moving to trash, converting a task to a project, disconnecting an integration and
importing are these. An area writes its own tables only; today the archive writes three other
areas' ([Open questions](#open-questions)).

**Areas import each other through `index.ts`**, unless that would make a circle. This is a convention:
no lint rule holds it.

## Changes

One stream per workspace replaces one per service. Its type is the union of today's unions, each
with the area it came from, as their `type` names repeat:

```ts
export type Change =
  | ({ area: 'task' } & TaskChange)
  | ({ area: 'project' } & ProjectChange)
  | ({ area: 'note' } & NoteChange)
  | ({ area: 'event' } & EventChange)
  | ({ area: 'integration' } & IntegrationChange)
  | ({ area: 'sync' } & SyncChange);
// … and the rest
```

`ChangeTracker.listenToWorkspace` then subscribes once, where it subscribes fifteen times now, and
its `entitiesOf*Change` functions sit behind one switch on `area`. Invalidation stays by kind of
row (`ChangedEntity`), as it is.

Two rules replace "after the commit, or as the transaction's last step":

- **A change tells; it never does.** A listener of `ws.changes` only reports (the tracker, a status
  UI). What must happen because of a write is a direct call in the command: an index call, or
  `ws.jobs.run(…)` for a sync a calendar's selection starts.
- **A command emits where it is.** With no listener writing, there is nothing for a change to
  commit with, so a command emits once its rows are written, in a transaction or not. One sent from
  a transaction that then rolls back costs the renderer a refetch, which the tracker already
  allows for ("over-reporting only costs a refetch").

## Jobs

One runner per workspace owns everything that outlives the call that started it.

```ts
// core/shared/jobs.ts
export class Jobs {
  // starts work that is waited for at close; `signal` aborts when the workspace closes
  run<T>(name: string, work: (signal: AbortSignal) => Promise<T>): Promise<T>;
  // one at a time for a key, in the order asked
  inOrder<T>(key: string, work: (signal: AbortSignal) => Promise<T>): Promise<T>;
  // callers with the same key share the one in flight
  shared<T>(key: string, work: (signal: AbortSignal) => Promise<T>): Promise<T>;
  // aborts the work running for a key; false when there is none
  cancel(key: string): boolean;
  // whether work asked for under a key has not settled yet, for work that refuses to start meanwhile
  isRunning(key: string): boolean;
  // aborts everything and resolves once it has all settled
  shutdown(): Promise<void>;
}
```

Closing a workspace is `sync.stop()`, `jobs.shutdown()` and closing SQLite. Work that must
finish whatever happens (a token refresh, whose rotated token has to be stored) ignores the signal
and is still waited for.

Keys take the place of state that areas hold for themselves today:

| Today                                          | With jobs                                           |
| ---------------------------------------------- | --------------------------------------------------- |
| `NoteService.contentSaves`, a queue per note   | `ws.jobs.inOrder('note:<id>', …)`                   |
| `CredentialStore`'s refresh in flight          | `ws.jobs.shared('refresh:<integrationId>', …)`      |
| the pending OAuth connect, and `cancelConnect` | `ws.jobs.shared('connect', …)`, `cancel('connect')` |
| the integrations being reconnected             | `ws.jobs.isRunning('reconnect:<integrationId>')`    |
| a sync run per source                          | `ws.jobs.isRunning('sync:<sourceId>')` refuses one  |
| the scheduler's wait for a source's last run   | `ws.jobs.inOrder('sync-queue:<sourceId>', …)`       |
| search's and mentions' `whenIdle`              | their rebuilds are jobs                             |
| `EventFetcher`'s fetch of older history        | `ws.jobs.shared('history:<calendarId>:<from>', …)`  |

`SyncScheduler` stays a class. It holds what no key can: the interval timers, a run's one follow-up,
when each source's last run ended in this session, and where a manual sync restarted its backoff.
It takes the scope and starts its runs through `ws.jobs`. `ReminderService` (`core/reminders`) stays
a class for the same reason: its minute timer and the reminders it has sent, which no key holds. Its
checks are synchronous reads, so it runs no jobs, and it sends what is due on `ws.changes`
(`area: 'reminder'`). The two are what is beside the scope in an `OpenWorkspace`.

## The items and links spine

**Waits on the owner's decision**, after the measurement in pull request #587 (not for merging).

A second brain is items and what connects them. Two tables say so:

```ts
// db/schema/items.ts
export const items = sqliteTable('items', {
  // a TaskId, ProjectId, NoteId or EventId: the prefix says which
  id: text().primaryKey().$type<ItemId>(),
  type: text().notNull().$type<ItemType>(),
  title: text().notNull(),
  archivedAt: date(),
  favoritedAt: date(),
  viewedAt: date(),
  updatedAt: timesamps.updatedAt,
  createdAt: timesamps.createdAt,
});

// each type keeps a table of what is its own
export const tasks = sqliteTable('tasks', {
  id: text()
    .primaryKey()
    .$type<TaskId>()
    .references(() => items.id, { onDelete: 'cascade' }),
  // status, priority, dueDate, parentTaskId, projectId, …
});

export const links = sqliteTable('links', {
  fromId: text()
    .notNull()
    .references(() => items.id, { onDelete: 'cascade' }),
  toId: text()
    .notNull()
    .references(() => items.id, { onDelete: 'cascade' }),
  // mention: the text of `from` links to `to`
  // note_of: the note `from` is the task note or event note of `to`
  // task_from: the task `from` was made from the note or event `to`
  kind: text().notNull().$type<'mention' | 'note_of' | 'task_from'>(),
  // one occurrence of a series, else null
  originalStart: originalStart(),
});
```

What it replaces:

| Today                                                                     | With the spine                                 |
| ------------------------------------------------------------------------- | ---------------------------------------------- |
| `archivedAt`, `favoritedAt`, `viewedAt` on four tables                    | once, on `items`                               |
| `shared/stamped.ts`'s union of four tables, a pager for each              | one query on `items`                           |
| `FavoritesService`'s eight methods                                        | `setFavorite(ws, id, favorite)`                |
| `ArchiveService` listing and counting per table                           | one query; a type's cascade rules stay its own |
| `mentions` and `occurrence_mentions`, no foreign keys, removed by hand    | rows of `links`, removed by the cascade        |
| `linkedNoteId`, `linkedEventId`, `linkedEventOriginalStart` on two tables | rows of `links`                                |
| "each takes one note", checked by `claimLink`                             | a unique index on `note_of`                    |
| the search index's entry per type                                         | `indexItem(tx, id)`                            |

The areas follow: `archive`, `favorites`, `recents` and `mentions` become one `items` area.

**Before any of it is built:**

- **Measure the join.** Every list of tasks, notes or events joins `items`. On a branch, migrate a
  copy of the large seed workspace (`npm run seed:large`) and run `npm run perf:core` on the task
  list and tree, a calendar range, search and the trash, against the budgets in
  [performance.md](../performance.md). If a hot list loses, keep the columns it sorts by on the
  type's own table and only the shared ones on `items`.
- **Decide what an event's item is.** `events` is the one table that grows to tens of thousands of
  rows, and holds series, overrides and cancelled occurrences. Not every row is something a user
  can favorite or mention. A series and a one-off are items; whether an override is needs deciding
  with [occurrence-links.md](../calendar/occurrence-links.md).
- **The unique index and NULL.** SQLite treats NULLs as distinct, so "one note per task" and "one
  note per occurrence" need two partial indexes, or a stored value for "no occurrence".
- **The migration** follows `CLAUDE.md`'s add, data, constrain steps, for the largest change the
  schema has had. It gets its own plan.

## Notes as a reconciled source

**Shelved for now, by the owner's decision.** Editing notes outside DevBrain is not wanted yet, which
is what this is for. `notes.contentHash`, added on the way to it, stays: search and mentions compare it
to leave a note saved while they were reading its file to that save. What follows is the design as it
was proposed, for when it is taken up.

Today a note's file holds its `id`, its `title` and its content (`core/local/notes.ts`). Its
project, its links, its dates and whether it is in the trash are in its row alone. A save writes
the file, then the row, and undoes the file if the row fails.

The proposal: **the file is the truth for what it holds, and one function brings the row in line
with it.**

```ts
// core/notes/reconcile.ts
// brings one note's row in line with its file; safe to run any number of times
export async function reconcileNote(ws: NoteWrite, id: NoteId): Promise<void> {
  // its front matter, content and a hash of both; null when there is no file
  const file = await readNoteFileOrNull(noteFilePath(ws.notesPath, id));
  ws.db.transaction((tx) => {
    const row = tx.select().from(notes).where(eq(notes.id, id)).get();
    if (!file) return row ? markFileMissing(tx, id) : undefined;
    if (row?.contentHash === file.hash) return;
    const note = upsertNoteRow(tx, id, file);
    indexNote(tx, note, file.content);
    indexMentions(tx, id, file.content);
    ws.changes.emit({ area: 'note', type: row ? 'updated' : 'created', note });
  });
}

// a save is a write of the file, then the reconcile everything else uses
export function saveNoteContent(ws: NoteWrite, id: NoteId, content: string): Promise<void> {
  return ws.jobs.inOrder(`note:${id}`, async () => {
    await updateNoteFile(noteFilePath(ws.notesPath, id), frontmatterOf(ws.db, id), content);
    await reconcileNote(ws, id);
  });
}
```

Three things call it: a save, a pass over the folder when the workspace opens (each file whose
hash differs from its row), and a watcher on the folder while it is open. A crash between the file
and the row is put right by the next pass, so nothing is undone by hand. An edit made in another
editor is read. It is what [workspaces used in place](../follow-ups.md) would stand on.

**To decide first:**

- **What the file holds.** With only `id` and `title` in the front matter, a note's project and
  links cannot be rebuilt from its file. Either the row stays the truth for those (the reconciler
  owns the title, the content and the hash, and the database's backup covers the rest), or the
  front matter grows to hold them. The first is the smaller step and loses nothing that is safe
  today; start there.
- **A file with no row, and a row with no file.** A file that appears with a valid `id` becomes a
  note; one without is ignored or adopted with a new id. A row whose file has gone is marked
  missing, not deleted: a folder that a sync tool has not finished copying must not empty the
  workspace.
- **The watcher's own writes.** A save's write reaches the watcher too. The hash makes that
  reconcile do nothing, which is why the row stores it. The column exists: `notes.contentHash`
  (`hashNoteContent`, `core/local/notes.ts`), of the content alone, set by every write of a note's
  content (a create, an import, a save) and null for a note not written since it was added. An
  index write that reads note files compares it before and after, to leave a note saved meanwhile
  to its save (`core/shared/note-files.ts`). The reconciler has the title to compare too, and
  should expect a file read back to differ in its line endings (CRLF is read as LF).
- **A file changed on disk while its note is open in the editor.** A product decision, not made
  here.

## What each part of core becomes

| Today                                                                  | Becomes                                                                                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `DevBrain`, `WorkspaceService`                                         | `openApp(options): AppScope`; `openWorkspace`, `closeWorkspace`, `createWorkspace`, … over `AppScope` (done)        |
| `Workspace`                                                            | `OpenWorkspace`: built by `connectWorkspace`, with one listener, which syncs a calendar chosen or dropped (done)    |
| `SettingsService`                                                      | `getSetting`, `setSetting`, `resetSettings` over `AppScope` (done)                                                  |
| `TaskService`, `ProjectService`, `CalendarService`, `TimeBlockService` | `queries.ts` and `commands.ts` in each area                                                                         |
| `EventService`                                                         | the same (done); its `fetchHistory` argument is a use case in sync, `readCalendarRange`                             |
| `NoteService`                                                          | queries and commands, its save queue `jobs.inOrder` (done); `reconcile.ts` is shelved                               |
| `ArchiveService`, `FavoritesService`, `RecentsService`                 | functions (done); with the spine, one `items` area                                                                  |
| `SearchService`, `MentionService`                                      | `search(ws, …)`, `listMentions(ws, …)` and `index*(tx, …)`; a rebuild is a job                                      |
| `TransferService`                                                      | functions; an import is a use case over the areas' commands (done)                                                  |
| `IntegrationService`                                                   | four files: `queries.ts`, `commands.ts`, `connect.ts` (the sign-in flows), `gate.ts` (`withSource`) (done)          |
| `CredentialStore`                                                      | `getAuth(ws, integrationId)`; a refresh is `jobs.shared` (done)                                                     |
| `DetachService`, `TaskReconciler`                                      | functions; a reattach is a job (done: `integrations/detach.ts`, `sync/reconcile.ts`)                                |
| `SyncWriter`, `SyncStateManager`                                       | functions over a transaction (`applyTaskPage(ws, sourceId, page)`); `PageWrite` stays, a tally for one write (done) |
| `SyncEngine`                                                           | `runSource(ws, sourceId)`, `reconcileSource(ws, sourceId)`, the syncers in a lookup table (done)                    |
| `EventFetcher`                                                         | `fetchEventHistory` in `sync/history.ts`, run as a job (done)                                                       |
| `SyncScheduler`                                                        | stays a class, in `OpenWorkspace`; its runs are jobs (done)                                                         |
| `ChangeListeners`, the provider registry, the OAuth loopback, errors   | as they are                                                                                                         |

## In IPC

```ts
// routers/tasks.ts
list: wsProcedure
  .input(listInput)
  .query(({ ctx, input: { filter, sort, ...page } }) => listTasks(ctx.ws, filter, sort, page)),

create: wsProcedure
  .input(createTaskInput)
  .mutation(({ ctx, input }) => createTask(ctx.ws, input)),

// routers/settings.ts
set: appProcedure
  .input(setSettingInput)
  .mutation(({ ctx, input }) => setSetting(ctx.app, input.path, input.value)),

// routers/sync.ts: one of the few that reach past the scope
now: wsProcedure
  .input(syncNowInput)
  .mutation(({ ctx, input }) => ctx.workspace.sync.syncNow(input.sourceId)),
```

A route is still one call with an input schema. The `ChangeTracker` keeps its mutation tracking as
it is; it watches `app.changes` and each open workspace's `changes`.

## Testing

- A command's test builds the slice it takes: a database in memory with the migrations run, a
  `changes` that records, a `Jobs` that runs at once.
- A pure function's test needs nothing.
- `core/tests/<area>/` stays the layout. A helper (`testScope()`) builds a whole scope for the
  tests that cross areas.
- A test that crosses areas no longer builds a `Workspace` to get the wiring: there is none.

## Decided against

Considered in the same discussion, and left out as more abstract than what they fix:

- **A unit of work with a recorded change set and projectors.** Every write would run in
  `store.write(uow => …)`, record facts, and have search and mentions updated from them at commit.
  It makes forgetting an index call impossible. A direct call in the command is plainer, and is
  what sync's writes already do.
- **Invalidation by item id.** It follows from the change set; by kind of row is enough.
- **Core in a `utilityProcess`.** Nothing in [performance.md](../performance.md) says the main
  process is short of time at a realistic size. What the runtime hands core (`ws.integrations`, the desktop) keeps it possible.
- **An outbox for writing back to a provider.** Only if DevBrain ever writes to one.

## Open questions

- What the spine waits on, in its section, and the reconciler's, for when it is taken up.
- **Emitting inside a transaction** relies on every listener only telling. This is a convention: no
  lint rule holds it.
- **The archive still writes three areas' tables.** Its commands (`core/archive/commands.ts`) set
  `archivedAt` on tasks, projects and notes and delete their rows, as `ArchiveService` did. Moving
  the writes means each area offering its own steps (stamp these ids, restore those stamped at this
  time, delete these and say what lost a link), with the archive only planning and calling them in
  its transaction. The cascade rules ([deleting.md](../deleting.md)) are what makes that a redesign:
  what goes along and what comes back is read across all three tables, and the order of the deletes
  decides which rows are reported as unlinked. The spine may settle it first, with `archivedAt` on
  `items`.

## Order of work

Each step leaves the app working and changes no behaviour, but the last two. Steps 1 to 5 are done.

1. **The scope and one small area. Done:** `WorkspaceScope` (`core/scope.ts`) with `info`, `db`,
   `changes` and `logger`, built by `Workspace` as `scope`; `ctx.ws`; and `calendars` as functions,
   with the classes still there for the rest. The scope gains a field when the first area needs it
   (`jobs` came with step 3, `now` and `integrations` with step 4). `AppScope` is there too, with `rootPath`,
   `settingsFile`, `changes` and `logger`: built by `DevBrain` as `app`, `ctx.app` in a route and
   `ws.app` on each workspace's scope. Its map of open workspaces, its jobs and its
   clock came with step 5.
2. **The other areas. Done**, one a pull request: time blocks, recents, projects, tasks, notes, events,
   search, mentions, transfer, archive. As each went, its listeners in `Workspace` became index calls in
   its commands, and its `onChange` became `ws.changes`. As built: recents, favorites
   (`setTaskFavorite` and its like, one a type until the spine), time blocks, search and mentions
   (sync's writes call search's on their transaction); settings, over `AppScope`; events; tasks, which
   read `getSetting(ws.app, 'settings.tasks')` themselves; notes, without the reconciler (step 6);
   projects; transfer, whose imports are use cases over the task and note commands and send no
   change of their own; and the archive, which still writes three areas' tables
   ([Open questions](#open-questions)). The last classes, `DevBrain`, `Workspace` and
   `WorkspaceService`, with the workspace's own settings (its manifest), went at step 5.
3. **Jobs**, then note saves, index rebuilds and the history fetch onto it, and `Workspace.close()`
   onto `jobs.shutdown()`. **Done:** `Jobs` (`core/shared/jobs.ts`), on the scope; every
   index write that waits on note files (search's and mentions' rebuilds, the notes read after a
   restore) is a job; so is every write of a note's file but a create's, in its note's order
   (`inNoteOrder`, `core/notes/order.ts`). The rest followed with step 4: token refreshes and sign-ins
   with its first pull request, each sync run with its second, and the history fetch, reattaches and
   the scheduler's queue with its third. `close()` is now `sync.stop()`, `jobs.shutdown()` and SQLite.
   It yields once before the shutdown, as a job asked for later in the turn it was called in (a
   restored note's index) would otherwise be refused.
4. **Integrations and sync. Done**, as [integrations-sync.md](integrations-sync.md) sets out, in three
   pull requests: the gate, the split of `IntegrationService` and credentials; then the writer and
   the run as functions; then detach, the history fetch and the scheduler onto the scope.
   `EventFetcher` becomes a function in sync, and a use case there, `readCalendarRange`, fetches
   what is missing and then calls `listEventsForCalendar`, in place of the `fetchHistory` argument
   its callers pass. **Done, the first:** `now` and `integrations` on the scope, `Jobs.isRunning`,
   and the integrations area as functions: `queries.ts`, `commands.ts`, `connect.ts`, `gate.ts` and
   `credentials.ts`, its changes on `ws.changes` and its refreshes and sign-ins jobs; the link
   opener is `Desktop.openUrl`, in the IPC layer. **Done, the second:** sync's state, writes,
   reconcile and runs as functions (`core/sync`: `state.ts`, `write/apply.ts`, `reconcile.ts`,
   `run.ts`), a run a job of its source's key, and sync's changes on `ws.changes`. **Done, the third:**
   detaching (`integrations/detach.ts`), the history fetch and `readCalendarRange`
   (`sync/history.ts`) as functions, and the scheduler's runs as jobs, queued per source.
5. **The workspace named by the call**, and `DevBrain`, `WorkspaceService` and `Workspace` as
   functions over the app's scope. **Done**, in two halves. The first: each workspace has a client of
   its own in the renderer (`createWorkspaceApi`), which names it on every call, and `wsProcedure` looks
   it up, failing with `workspace_not_open`
   ([ipc/design.md](../ipc/design.md#the-workspace-a-call-is-for)). The second: `openApp` and `closeApp`
   (`core/app.ts`) in place of `DevBrain`; `core/workspace` as functions over `AppScope` in place of
   `WorkspaceService`, its queue `app.jobs.inOrder` under one key (`order.ts`), its changes on
   `app.changes` and which workspace is open `app.open`; and an `OpenWorkspace` in place of
   `Workspace`, built in `connection.ts`, which alone holds the SQLite connection. One listener is left
   there: a calendar chosen or dropped asks `sync` for a run of its source, as the scheduler is not on
   the scope a command takes. The app's jobs are never shut down: closing the app closes its workspace,
   and it can open one again.
6. **The notes reconciler. Shelved** by the owner's decision, as editing notes outside DevBrain is not
   wanted yet ([Notes as a reconciled source](#notes-as-a-reconciled-source)). `notes.contentHash` stays
   in use by search and mentions.
7. **The spine**, which waits on the owner's decision after the measurement in pull request #587.

## What changes with it

- `CLAUDE.md`: "Main layout" (what an area's files hold), "Database access" (who takes a `Db`, who
  a scope), "Change events" (one stream, the two rules) and "Settings" (read through the scope).
- [ipc/design.md](../ipc/design.md): the context, and the workspace id on a call.
- [testing.md](../testing.md): the scope helper.
