/**
 * The experimental `items` and `links` tables of docs/core/redesign.md ("The items and links
 * spine"), as SQL over a copy of a workspace's database, for scripts/perf_spine.mts to measure.
 * An experiment: nothing in the app uses it, and it isn't the migration (docs/core/spine-measurement.md).
 */

import type Database from 'better-sqlite3';

type Sqlite = Database.Database;

/**
 * Where the shared columns live:
 *
 * - `today`: on the four tables, as now.
 * - `full`: the note's proposal. All of them on `items` alone.
 * - `narrow`: only the stamps move to `items`, with a second copy of `archived_at`, so favorites,
 *   recents and the trash read `items`. What a list sorts or filters by stays on its table.
 * - `stamps`: as `narrow`, with nothing stored twice: `archived_at` stays on the types' tables alone.
 */
export const LAYOUTS = ['today', 'full', 'narrow', 'stamps'] as const;
export type Layout = (typeof LAYOUTS)[number];
export type SpineLayout = Exclude<Layout, 'today'>;

const TYPES = [
  { table: 'tasks', type: 'task', rows: 'task_rows' },
  { table: 'projects', type: 'project', rows: 'project_rows' },
  { table: 'notes', type: 'note', rows: 'note_rows' },
  { table: 'events', type: 'event', rows: 'event_rows' },
] as const;

/** the columns each layout takes off the types' tables, all of them on `items` */
const MOVED: Record<SpineLayout, readonly string[]> = {
  full: ['title', 'updated_at', 'created_at', 'favorited_at', 'viewed_at', 'archived_at'],
  narrow: ['favorited_at', 'viewed_at'],
  stamps: ['favorited_at', 'viewed_at'],
};

const ITEM_COLUMNS: Record<SpineLayout, readonly string[]> = {
  full: MOVED.full,
  narrow: ['favorited_at', 'viewed_at', 'archived_at'],
  stamps: MOVED.stamps,
};

const DEFINITIONS: Record<string, string> = {
  title: 'title text NOT NULL',
  updated_at: 'updated_at integer DEFAULT (unixepoch() * 1000) NOT NULL',
  created_at: 'created_at integer DEFAULT (unixepoch() * 1000) NOT NULL',
  favorited_at: 'favorited_at integer',
  viewed_at: 'viewed_at integer',
  archived_at: 'archived_at integer',
};

const SHAPE = `original_start IS date(original_start) OR original_start IS strftime('%Y-%m-%dT%H:%M:%fZ', original_start)`;

/**
 * `links` with a stored value for "no occurrence" (''): the recommended form. The column is never
 * NULL, so one unique index says both "one note per task" and "one note per occurrence".
 */
export const LINKS_SQL = `
  CREATE TABLE links (
    from_id text NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    to_id text NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    kind text NOT NULL,
    original_start text DEFAULT '' NOT NULL,
    PRIMARY KEY (from_id, kind, to_id, original_start),
    CONSTRAINT link_kind CHECK (kind IN ('mention', 'note_of', 'task_from')),
    CONSTRAINT original_start_shape CHECK (original_start = '' OR ${SHAPE}),
    CONSTRAINT instance_named CHECK (
      CASE
        WHEN substr(to_id, 1, 4) <> 'evt_' THEN original_start = ''
        WHEN kind = 'mention' THEN 1
        ELSE original_start <> ''
      END
    )
  );
  CREATE INDEX idx_links_to ON links (to_id, kind, original_start);
  CREATE UNIQUE INDEX uq_links_note_of ON links (to_id, original_start) WHERE kind = 'note_of';
  CREATE UNIQUE INDEX uq_links_from_one ON links (from_id) WHERE kind <> 'mention';
`;

/** `links` as the note draws it, NULL for "no occurrence", with the pairs of partial indexes it needs. */
export const NULLABLE_LINKS_SQL = `
  CREATE TABLE links_nullable (
    from_id text NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    to_id text NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    kind text NOT NULL,
    original_start text,
    CONSTRAINT link_kind CHECK (kind IN ('mention', 'note_of', 'task_from')),
    CONSTRAINT original_start_shape CHECK (original_start IS NULL OR ${SHAPE})
  );
  CREATE UNIQUE INDEX uq_ln_row ON links_nullable (from_id, kind, to_id) WHERE original_start IS NULL;
  CREATE UNIQUE INDEX uq_ln_row_occurrence ON links_nullable (from_id, kind, to_id, original_start)
    WHERE original_start IS NOT NULL;
  CREATE INDEX idx_ln_from ON links_nullable (from_id, kind);
  CREATE INDEX idx_ln_to ON links_nullable (to_id, kind, original_start);
  CREATE UNIQUE INDEX uq_ln_note_of ON links_nullable (to_id)
    WHERE kind = 'note_of' AND original_start IS NULL;
  CREATE UNIQUE INDEX uq_ln_note_of_occurrence ON links_nullable (to_id, original_start)
    WHERE kind = 'note_of' AND original_start IS NOT NULL;
`;

/** step 1 (add): the two tables, with no rows and none of the indexes a bulk insert would maintain */
export function addSql(layout: SpineLayout): string {
  const columns = ITEM_COLUMNS[layout].map((name) => DEFINITIONS[name]).join(', ');
  return `CREATE TABLE items (id text PRIMARY KEY NOT NULL, type text NOT NULL, ${columns}); ${LINKS_SQL}`;
}

/**
 * Step 2 (data): an item for every row, and the links. A mention of something deleted is kept today
 * and has nothing to point at here, so those rows are left out. EXISTS, not IN: with
 * `a IN (SELECT id FROM items) AND b IN (SELECT id FROM items)` over the key (a, b), SQLite tries
 * every pair of items.
 */
export function dataSql(layout: SpineLayout): string {
  const columns = ITEM_COLUMNS[layout];
  const items = TYPES.map(({ table, type }) => {
    const values = columns.map((name) =>
      // events have no trash
      table === 'events' && name === 'archived_at' ? 'NULL' : name,
    );
    return `INSERT INTO items (id, type, ${columns.join(', ')}) SELECT id, '${type}', ${values.join(', ')} FROM ${table};`;
  });
  const isItem = (column: string) => `EXISTS (SELECT 1 FROM items WHERE id = ${column})`;
  return `${items.join('\n')}
    INSERT INTO links (from_id, to_id, kind)
      SELECT mentioned_in_id, target_id, 'mention' FROM mentions
      WHERE ${isItem('mentioned_in_id')} AND ${isItem('target_id')};
    INSERT INTO links (from_id, to_id, kind, original_start)
      SELECT mentioned_in_id, event_id, 'mention', original_start FROM occurrence_mentions
      WHERE ${isItem('mentioned_in_id')} AND ${isItem('event_id')};
    INSERT INTO links (from_id, to_id, kind)
      SELECT id, linked_task_id, 'note_of' FROM notes WHERE linked_task_id IS NOT NULL;
    INSERT INTO links (from_id, to_id, kind, original_start)
      SELECT id, linked_event_id, 'note_of', linked_event_original_start FROM notes
      WHERE linked_event_id IS NOT NULL;
    INSERT INTO links (from_id, to_id, kind)
      SELECT id, linked_note_id, 'task_from' FROM tasks WHERE linked_note_id IS NOT NULL;
    INSERT INTO links (from_id, to_id, kind, original_start)
      SELECT id, linked_event_id, 'task_from', linked_event_original_start FROM tasks
      WHERE linked_event_id IS NOT NULL;`;
}

function itemIndexes(layout: SpineLayout): string {
  const active = layout === 'stamps' ? '' : ' AND archived_at IS NULL';
  const stamps = ['favorited_at', 'viewed_at'].map(
    (stamp) =>
      `CREATE INDEX idx_items_${stamp} ON items (${stamp}, id) WHERE ${stamp} IS NOT NULL${active};`,
  );
  if (layout !== 'stamps') {
    stamps.push(
      'CREATE INDEX idx_items_archived_at ON items (archived_at, id) WHERE archived_at IS NOT NULL;',
    );
  }
  if (layout === 'full') {
    stamps.push(
      'CREATE INDEX idx_items_updated_at ON items (type, updated_at, id) WHERE archived_at IS NULL;',
      'CREATE INDEX idx_items_created_at ON items (type, created_at, id) WHERE archived_at IS NULL;',
      "CREATE INDEX idx_items_title ON items (title, id) WHERE type = 'note' AND archived_at IS NULL;",
    );
  }
  return stamps.join('\n');
}

/** the parts of a CREATE TABLE's body: its columns and constraints, split at the outer commas */
function definitionsOf(create: string): string[] {
  const body = create.slice(create.indexOf('(') + 1, create.lastIndexOf(')'));
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (char === "'") quoted = !quoted;
    if (quoted) continue;
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (char === ',' && depth === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(body.slice(start).trim());
  return parts;
}

/** the name a column's definition starts with, or null for a table constraint */
const columnOf = (definition: string) => /^[`"]([a-z_]+)[`"]/.exec(definition)?.[1] ?? null;

/**
 * Step 3 (constrain): each type's table rebuilt without the columns moved, its id a foreign key to
 * `items`, as drizzle-kit rebuilds one: a new table, a copy of the rows, a drop and a rename. The
 * link columns stay, so what a list costs here is the join alone; `links` is measured apart.
 */
export function constrain(sqlite: Sqlite, layout: SpineLayout): void {
  const moved = new Set(MOVED[layout]);
  for (const { table } of TYPES) {
    const { sql: create } = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(table) as { sql: string };
    const indexes = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql <> ''`)
      .all(table) as { sql: string }[];
    const kept = definitionsOf(create).filter((part) => !moved.has(columnOf(part) ?? ''));
    const columns = kept.flatMap((part) => columnOf(part) ?? []).join(', ');
    const body = kept
      .map((part) =>
        columnOf(part) === 'id' ? `${part} REFERENCES items(id) ON DELETE CASCADE` : part,
      )
      .join(',\n')
      .replaceAll(`"${table}".`, `"__new_${table}".`);
    sqlite.exec(`CREATE TABLE __new_${table} (${body});
      INSERT INTO __new_${table} (${columns}) SELECT ${columns} FROM ${table};
      DROP TABLE ${table};
      ALTER TABLE __new_${table} RENAME TO ${table};`);

    const keys = new Set<string>();
    for (const { sql } of indexes) {
      const [, head, where = ''] = /^([\s\S]*?\))(\s+WHERE[\s\S]*)?$/i.exec(sql.trim())!;
      const key = head.slice(head.indexOf('('));
      if ([...moved].some((name) => key.includes(name))) continue;
      // a partial index can't name a column of another table: it becomes a full one, once
      const partial = [...moved].some((name) => where.includes(name)) ? '' : where;
      const unique = /UNIQUE/i.test(head) ? 'unique ' : '';
      if (keys.has(unique + key + partial)) continue;
      keys.add(unique + key + partial);
      sqlite.exec(head + partial);
    }
  }
  sqlite.exec(itemIndexes(layout));
}

/**
 * The rebuilt tables under names of their own, and views with the names and columns core reads, so
 * core runs unchanged over the layout. SQLite flattens the view into the query, so the plan is the
 * one a join written out has. `full` must join (its filters are on `items`); the others use a LEFT
 * JOIN, which SQLite leaves out of a query that reads none of its columns.
 */
export function addViews(sqlite: Sqlite, layout: SpineLayout): void {
  const moved = new Set(MOVED[layout]);
  const join = layout === 'full' ? 'JOIN' : 'LEFT JOIN';
  for (const { table, rows } of TYPES) {
    sqlite.exec(`ALTER TABLE ${table} RENAME TO ${rows}`);
    const own = (sqlite.pragma(`table_info(${rows})`) as { name: string }[]).map(
      ({ name }) => `r.${name}`,
    );
    const shared = [...moved]
      .filter((name) => !(table === 'events' && name === 'archived_at'))
      .map((name) => `i.${name}`)
      .concat('i.type AS item_type', 'i.id AS item_id');
    sqlite.exec(
      `CREATE VIEW ${table} AS SELECT ${[...own, ...shared].join(', ')} FROM ${rows} r ${join} items i ON i.id = r.id`,
    );
  }
}

export interface Rewritten {
  sql: string;
  /** the rewritten statement's parameters, from those core bound */
  params: (params: unknown[]) => unknown[];
}

const same = (params: unknown[]) => params;

const ROWS = Object.fromEntries(TYPES.map(({ table, rows }) => [table, rows]));

/**
 * `narrow` and `stamps`: a table read for its own columns alone is read without `items`. SQLite
 * leaves an unused LEFT JOIN out of a plain SELECT but not out of an aggregate, so it is said here.
 */
function withoutItems(source: string): string {
  const stamps = /"(favorited_at|viewed_at)"/.test(source);
  return source.replace(
    /\b(from|join) "(tasks|projects|notes|events)"( "\w+")?/gi,
    (read, verb: string, table: string, alias?: string) =>
      // the statement that asks for the stamps reads them for its main table, never an aliased one
      stamps && !alias ? read : `${verb} "${ROWS[table]}"${alias ?? ` as "${table}"`}`,
  );
}

/**
 * `full`: a join written so SQLite takes the order that suits it, which it can't tell without
 * statistics (DevBrain never runs ANALYZE).
 */
function withItems(source: string): string {
  const item = 'cross join "items" as "ti" on "ti"."id" = "tasks"."id"';
  // the tree's walk and the counts: down the tasks' own index, then each one's item
  if (source.includes('indexed by idx_tasks_parent_task_id')) {
    return source
      .replaceAll('"tasks" indexed by', '"task_rows" as "tasks" indexed by')
      .replace(/(indexed by idx_tasks_parent_task_id)(\s+where)/, `$1 ${item}$2`)
      .replace('"tasks"."parent_task_id" = sub.id', `$& ${item}`)
      .replaceAll('"tasks"."archived_at"', '"ti"."archived_at"');
  }
  if (/^select count\(\*\) from "tasks" where/i.test(source)) {
    return source
      .replace('from "tasks"', `from "task_rows" as "tasks" ${item}`)
      .replaceAll('"tasks"."archived_at"', '"ti"."archived_at"');
  }
  // a joined table's title, without building the whole view first
  if (source.includes('left join "projects" on')) {
    return source
      .replace('left join "projects" on', 'left join "project_rows" as "projects" on')
      .replace('"projects"."title"', '"pi"."title"')
      .replace(' where ', ' left join "items" as "pi" on "pi"."id" = "projects"."id" where ');
  }
  // sorted by a column of `items`: its index leads with the type
  const sorted =
    /order by "(tasks|projects|notes)"\."(?:updated_at|created_at|title)" (?:asc|desc)/.exec(
      source,
    );
  if (sorted && !source.includes('"parent_task_id" = ?')) {
    const [, table] = sorted;
    const { type } = TYPES.find((entry) => entry.table === table)!;
    return source
      .replace(
        `from "${table}" where `,
        `from "${table}" where "${table}"."item_type" = '${type}' and `,
      )
      .replace(/(order by .*)"id"/, '$1"item_id"');
  }
  return source;
}

/**
 * The statements the spine would write otherwise than as today's SQL over a view's join: favorites,
 * recents and the trash as one read of `items` in place of a union, and what `withItems` and
 * `withoutItems` say. Null for a statement that runs as it is.
 */
export function rewrite(source: string, layout: SpineLayout): Rewritten | null {
  if (!source.includes('union all')) {
    const sql = layout === 'full' ? withItems(source) : withoutItems(source);
    return sql === source ? null : { sql, params: same };
  }

  // a column of an item's own table, looked up for the rows returned only
  const own = (name: string) =>
    `CASE i.type WHEN 'task' THEN (SELECT ${name} FROM task_rows WHERE id = i.id)
      WHEN 'project' THEN (SELECT ${name} FROM project_rows WHERE id = i.id)
      WHEN 'note' THEN (SELECT ${name} FROM note_rows WHERE id = i.id) END`;
  const after = (column: string) => `AND (i.${column} < ? OR (i.${column} = ? AND i.id < ?))`;

  const stamp = /"(favorited_at|viewed_at)" is not null/.exec(source)?.[1];
  if (stamp) {
    const paged = source.includes(' < ?');
    const active =
      layout === 'stamps' ? `(${own('archived_at')}) IS NULL` : 'i.archived_at IS NULL';
    return {
      sql: `SELECT i.id, i.type || 's', i.${stamp} FROM items i
        WHERE i.${stamp} IS NOT NULL AND ${active} ${paged ? after(stamp) : ''}
          AND (i.type <> 'event' OR NOT EXISTS (
            SELECT 1 FROM external_links WHERE event_id = i.id AND state = 'removed'))
        ORDER BY i.${stamp} DESC, i.id DESC LIMIT ?`,
      // the first branch's cursor, after its type, and the limit
      params: (params) => [...(paged ? params.slice(1, 4) : []), params.at(-1)],
    };
  }
  if (source.includes('"archived_at" is not null') && layout !== 'stamps') {
    const paged = source.includes(' < ?');
    return {
      sql: `SELECT i.id, ? AS entity, ${layout === 'full' ? 'i.title' : own('title')}, i.archived_at
        FROM items i WHERE i.archived_at IS NOT NULL ${paged ? after('archived_at') : ''}
        ORDER BY i.archived_at DESC, i.id DESC LIMIT ?`.replace(
        '? AS entity',
        // core names the types 'task' or 'tasks', by list; its first parameter shows which
        'i.type || substr(?, 5)',
      ),
      params: (params) => [params[0], ...(paged ? params.slice(1, 4) : []), params.at(-1)],
    };
  }
  return null;
}
