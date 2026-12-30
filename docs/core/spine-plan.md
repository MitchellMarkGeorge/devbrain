# The items and links spine: the build plan

How to build the spine [redesign.md](redesign.md#the-items-and-links-spine) proposes, in the narrower
form [the measurement](spine-measurement.md) recommends and the owner chose. **Nothing here is built.**
The code is a sketch and was never compiled; the migrations were generated and run (see
[The migrations were tried](#the-migrations-were-tried)).

## The plan in brief

| #   | Pull request                                                              | Schema                                 | What a user sees | Needs                     |
| --- | ------------------------------------------------------------------------- | -------------------------------------- | ---------------- | ------------------------- |
| 1   | [`items`, kept by triggers](#1-items-kept-by-triggers)                    | New table; four tables rebuilt         | Nothing          | #596                      |
| 2   | [Favorites and recents on `items`](#2-favorites-and-recents-on-items)     | Two columns move                       | Nothing          | 1                         |
| 3   | [`links`, with the mentions](#3-links-with-the-mentions)                  | New table; two dropped                 | Nothing          | 1                         |
| 4   | [One place for note and task links](#4-one-place-for-note-and-task-links) | None                                   | Nothing          | #596                      |
| 5   | [Note and task links in `links`](#5-note-and-task-links-in-links)         | Six columns move; tasks, notes rebuilt | Nothing          | 3, 4                      |
| 6   | [One `item_id` on `external_links`](#6-one-item_id-on-external_links)     | Three columns become one               | Nothing          | 1, and the last of step 4 |

- **Each one leaves the app working and changes no behaviour,** so any of them can be the last for a
  while. After 3, mentions are done; after 2, favorites and recents.
- **2, 3 and 4 don't depend on each other.** Two that both add migrations can't merge at once, though:
  the later one deletes its own and generates them again.
- **Pull requests as items** come after 6, as their own feature ([What a new type
  takes](#what-a-new-type-takes)).
- **When to start:** after #596 (sync as functions) merges, as 1 changes the tables it writes and 4
  its files. 6 waits for the pull request after it (detach, the history fetch and the scheduler), as
  it changes the same lines.

## The schema at the end

```ts
// db/schema/items.ts: a row for every task, project, note and event, kept by triggers
export const items = sqliteTable('items', {
  id: text().primaryKey().$type<ItemId>(),
  type: text().notNull().$type<ItemType>(),
  favoritedAt: date(),
  viewedAt: date(),
}); // a partial index on (stamp, id) for each

// db/schema/links.ts
export const links = sqliteTable(
  'links',
  {
    fromId: text()
      .notNull()
      .$type<ItemId>()
      .references(() => items.id, { onDelete: 'cascade' }),
    toId: text()
      .notNull()
      .$type<ItemId>()
      .references(() => items.id, { onDelete: 'cascade' }),
    // mention: the text of `from` links to `to`
    // note_of: the note `from` is the task note or event note of `to`
    // task_from: the task `from` was made from the note or event `to`
    kind: text().notNull().$type<LinkKind>(),
    // one occurrence of a series; '' for none, so the indexes below hold for every row
    originalStart: text().notNull().default(''),
  },
  (table) => [
    primaryKey({ columns: [table.fromId, table.kind, table.toId, table.originalStart] }),
    index('idx_links_to').on(table.toId, table.kind, table.originalStart),
    // a task, and an occurrence, has one note
    uniqueIndex('uq_links_note_of')
      .on(table.toId, table.originalStart)
      .where(sql`${table.kind} = 'note_of'`),
    // a note is the note of one thing, and a task comes from one
    uniqueIndex('uq_links_from_one')
      .on(table.fromId)
      .where(sql`${table.kind} <> 'mention'`),
    // and CHECKs: the kinds, the start's shape, and that a note_of or task_from an event names a start
  ],
);
```

The four tables lose their stamps, and tasks and notes their link columns. `title`, `archivedAt`,
`createdAt` and `updatedAt` stay: they are what lists sort and filter by.

### Items are made and removed by triggers

```sql
CREATE TRIGGER tasks_add_item AFTER INSERT ON tasks
  BEGIN INSERT INTO items (id, type) VALUES (new.id, 'task'); END;
CREATE TRIGGER tasks_remove_item AFTER DELETE ON tasks
  BEGIN DELETE FROM items WHERE id = old.id; END;
```

Each table's `id` is also a foreign key to `items`, `ON DELETE CASCADE`. SQLite checks it at the end of
the statement, after the trigger, so an insert works and one with no trigger behind it fails at once
in place of leaving a row with no item.

- **Why triggers.** Rows are made in eleven places in core and removed in more, some by a cascade no
  code sees: a subtask with its parent, an event with its calendar. Triggers cover them all, and the code
  that makes and deletes rows doesn't change.
- **The catch: rebuilding a table drops its triggers**, and drizzle-kit neither knows of them nor
  says so. A migration that rebuilds one of the four adds them back in a custom migration after it. A
  test compares the triggers in a fully migrated database with the list there should be, and
  `CLAUDE.md`'s migration rules say it.

## The pull requests

### 1. `items`, kept by triggers

The table with `id` and `type`, a row for everything there is, the foreign keys and the triggers. Nothing
reads it yet.

**Migrations**

1. Generated: add `items`; drop `idx_tasks_due_date_nulls_last_id` and
   `idx_projects_due_date_nulls_last_id`, which a rebuild writes wrongly.
2. Custom: fill `items` from the four tables.
3. Generated: the four `id`s as foreign keys. The one step that rebuilds all four tables.
4. Generated: the two indexes again.
5. Custom: the eight triggers.

**Code:** `db/schema/items.ts`, `ItemId` and `ItemType` in `src/common/types`, and an ItemType for an id
from its prefix (today's `stampedEntityTypeOf`).

**Tests:** in `migrations.test.ts`, every row, relationship, index and check kept, as for the rebuilds
before; the triggers present; and an item made and removed for each type, with a subtree and an emptied
calendar.

**Risk:** the highest of the migrations and the least code, which is why it goes first and alone.

### 2. Favorites and recents on `items`

**Migrations:** add the two columns and their indexes (generated); copy the stamps (custom); drop the
columns and indexes from the four tables (generated). These are plain `DROP COLUMN`s: no rebuild, so the
triggers stay.

**Code**

- `core/items/` is a new area, and takes over `favorites`, `recents` and `shared/stamped.ts`:

  ```ts
  // core/items/commands.ts: one function for the four
  export function setFavorite(ws: ItemWrite, id: ItemId, favorite: boolean): void;
  export function recordView(ws: ItemWrite, id: ItemId): RecentEntity;

  // core/items/queries.ts
  export function listFavorites(db: Db, filter: FavoritesFilterOptions, page: PageOptions);
  export function listRecents(db: Db, filter: RecentsFilterOptions, page: PageOptions);

  // core/items/details.ts: the stamps of a page of rows, in one lookup
  export function withStamps<T extends { id: ItemId }>(db: Db, rows: T[]): (T & Stamps)[];
  ```

- `withStamps` is called where rows become what core returns, beside `withExternalRefs`. `Task`,
  `Project`, `Note` and `Event` keep their fields, so the renderer doesn't change.
- **The work is in finding every read.** Some 40 writes return rows with `.returning()`, and
  `select().from(tasks)` no longer gives a whole `Task`. TypeScript finds each: the row lacks
  `favoritedAt`. A read that only needs an id or a status should select that, not gain a lookup.
- Two things to carry over: a trashed item refuses a change of favorite (`assertRowNotTrashed`), and
  turning a task into a project gives the project its favorite, which is now a write after the insert.
- The routes `tasks.setFavorite` and its like stay and call the one function.

**Check:** `perf:core` at heavy, before and after. The measurement joined the stamps inside each list; a
lookup after the page should do as well or better, and this is where it is first seen.

### 3. `links`, with the mentions

**Migrations:** add `links` (generated); copy `mentions` and `occurrence_mentions`, leaving out those
whose item is gone, with `EXISTS` and not `IN` (custom); drop the two tables (generated). No rebuild.

**Code,** all in `core/mentions`:

- `rows.ts`: one kind of row, with a start or `''`, in place of two.
- `commands.ts`: `indexMentions` replaces the source's `mention` rows, leaving out a link to
  something that doesn't exist, which the foreign key would refuse.
- `removeMentionItems` keeps only its other half: naming the targets of what is being deleted, for
  `ws.changes`. The rows go by the cascade, so it has to read them before the delete.
- `queries.ts` and `rebuild.ts`: read and write one table.

**Tests:** the area's own, unchanged but for the tables they look in; a mention of a deleted item; the
migration with such a mention in it.

**Behaviour to know of:** a mention of something deleted is no longer stored. Nothing shows one today,
and its text is untouched.

### 4. One place for note and task links

No schema change. About twenty files in core read or write `linkedNoteId`, `linkedTaskId`,
`linkedEventId` and `linkedEventOriginalStart` directly. This puts that behind one area first, so that 5
changes how links are stored in one place.

```ts
// core/links/commands.ts
/** makes `note` the note of a task or an instance, or of nothing; refuses a second (claimLink) */
export function setNoteLink(tx: Db, noteId: NoteId, to: LinkTarget | null): LinkChanges;
/** says which note or instance a task came from */
export function setTaskOrigin(tx: Db, taskIds: TaskId[], from: LinkTarget | null): LinkChanges;

// core/links/queries.ts
export function noteOf(db: Db, target: LinkTarget): NoteId | null;
/** the conditions a list filters by: linked to this, to anything, to nothing */
export function isLinkedTo(column: SQLWrapper, target: LinkFilter): SQL;
```

- Moves here: `claimLink` (`notes/commands.ts`), and what writes links in `events/refs.ts`
  (`moveRefs`, `shiftRefs`, `clearRefs`, `isLinked`). What names an occurrence (`normalize`,
  `resolve`, `instanceOf`) stays there.
- Goes through it after: `tasks` (`values.ts`, `filter.ts`), `notes` (`queries.ts`), the archive,
  search's "leave out what is already linked", `events/meetings.ts` and `disconnect.ts`.

**Tests:** none should change. That is the check.

### 5. Note and task links in `links`

**Migrations**

1. Custom: copy the notes' links as `note_of` and the tasks' as `task_from`.
2. Generated: drop `idx_tasks_due_date_nulls_last_id`.
3. Generated: drop the six columns, which rebuilds tasks and notes.
4. Generated: the index again.
5. Custom: the triggers of tasks and notes again.

**Code**

- `core/links` over the table in place of the columns, and `withLinks(db, rows)` beside
  `withStamps`, which puts `linkedNoteId` and the rest back on a page of tasks or notes. `Task` and
  `Note` keep their fields.
- `claimLink` stays: the index refuses a second note, but this names the error and takes the link
  from a note in the trash.
- Deleting an event no longer clears its links first; the cascade does. The delete still has to
  read them before, to say which notes and tasks lost one (`unlinkedTaskIds`, `unlinkedNoteIds`).
- Moving an occurrence's links changes `original_start`, which is in the primary key. An `UPDATE`
  that moves several at once can meet a start not moved yet. `shiftRefs` moves them one at a time, in
  an order that avoids it: keep that.

**Tests:** the seeds have few of these cases, so the existing link, series and archive tests carry it. Add
the two unique indexes refusing a second note, from the experiment's `spine.test.mts`.

**Check:** `perf:core` at heavy on the task and note lists, `tasks.list` by note, and search with
"Link to". `links` was measured one statement at a time, never inside a whole list.

**Risk:** the most code. If it grows, notes' links and tasks' can be two pull requests: `kind`
separates them, and each then rebuilds one table.

### 6. One `item_id` on `external_links`

**Migrations:** add `item_id` (generated); fill it (custom); make it unique and a foreign key, drop the
three columns, and put a CHECK of the id's prefix in place of `one_entity` (generated, rebuilds
`external_links`, which has no triggers).

**Code:** some 50 uses in 14 files. `LINK_COLUMNS` in `integrations/refs.ts` goes, and `hasLinkInState`
and `getRefs` take any item. A test for "is a task's" becomes one of the prefix, in one helper.
Disconnect tells what it detached apart by id in place of by column.

**Tests:** sync's, detach's and disconnect's. The last two weren't run in the measurement.

**Check:** `scripts/perf_external_links.mts` showed the half-hourly reconcile perhaps slower, over few
runs. Time it again here (`DEVBRAIN_PERF=1`, the sync performance tests).

## Every pull request

- Migrations follow `CLAUDE.md`: generated ones not edited, a second generate finding nothing, and
  a case in `migrations.test.ts` seeded at the one before.
- Open a copy of the heavy and large seeds with it, and compare `perf:core` with `main` in the same
  sitting. The budgets are [performance.md](../performance.md#budgets)'s. A list more than 10% slower
  at heavy is looked into before merging.
- The docs change with the code: `CLAUDE.md` ("Database migrations", "Main layout") with 1, 2 and 4;
  `deleting.md` with 3 and 5; `calendar/occurrence-links.md` with 3 and 5; `integrations/tech-design.md`
  with 6; and `redesign.md`'s order of work with each.
- No website change: nothing a user sees, sends or stores about them is different.

A workspace is backed up before its migrations run, and an older DevBrain refuses to open one a newer
version has migrated. So going back after one of these means the backup, not a second migration.

## The migrations were tried

All six pull requests' migrations were generated by drizzle-kit from edited copies of `main`'s schema (at
0054), in this order, and run on copies of two seeds, each pull request's in one transaction as
`runMigrations` does:

| Pull request | Files | Tables rebuilt                 | Heavy, ms | Large, ms |
| ------------ | ----- | ------------------------------ | --------- | --------- |
| 1            | 5     | Tasks, projects, notes, events | 62        | 157       |
| 2            | 3     | None                           | 22        | 59        |
| 3            | 3     | None                           | 48        | 118       |
| 5            | 5     | Tasks, notes                   | 46        | 143       |
| 6            | 3     | `external_links`               | 2         | 3         |

After each: no broken reference; three nested tasks inserted in one statement; and a parent task, a
project and a calendar deleted, with `items` matching the four tables throughout. All 67 favorites and
36,558 links of the large seed came through, and a mention of a deleted item was left out. A last generate
found nothing to change.

The seeds have no external links, so 6's time is of an empty table: with 11,516 links the rebuild took
45 ms. The schemas were edited for this only and left out some of the CHECKs above, so each pull request
still generates its own.

## What a new type takes

A pull request as an item, once these are in:

- **Its table** (repository, number, state, branch, …), its `id` a foreign key to `items`, its two
  triggers, an `ItemType` and an id prefix. Favorites and recents then list it, given how to read one.
- **Its links:** a `kind` (say `pr_for`), so `link_kind`'s CHECK and `links` rebuilt; mentions need
  only the editor and `extractMentions` to know the prefix.
- **Its sync:** the prefix added to the CHECK on `external_links`, so that rebuilt too.
- **The rest is a feature like any other:** search entries, a list, a sheet, the provider's client.

## For the owner

1. **Triggers for `items`,** as above, or inserts in core's code. The plan takes triggers: less code to
   change and no path missed, at the price of remembering them on a rebuild.
2. **Overrides and favorites.** An edited occurrence keeps its own favorite and view, as the code does
   today and [occurrence-links.md](../calendar/occurrence-links.md) says it doesn't. The plan
   leaves the code and corrects the note, in 2.
