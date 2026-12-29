/**
 * Measures the `items` and `links` tables docs/core/redesign.md proposes ("The items and links
 * spine") against today's schema, for docs/core/spine-measurement.md. An experiment.
 *
 *   npm run seed:large -- --path=.perf --reset
 *   tsx scripts/run-with-vite.mts scripts/perf_spine.mts --path=.perf [--rounds=8] [--runs=10]
 *     [--plans] [--json=out.json]
 *
 * It copies the seeded folder once per layout (scripts/lib/spine.mts) and changes only the copies.
 * Core's own code then runs over each, the four tables of a layout being views with today's names,
 * so a figure is a whole call as scripts/perf_core.mts times one. A read must return the same bytes
 * under every layout, or the script fails. The layouts take turns, a round at a time.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { openDevBrain } from '@main/core';
import { listFavorites } from '@main/core/favorites';
import { listRecents } from '@main/core/recents';
import { devCipher } from '@main/runtime/dev-cipher';
import { openElectronSettingsStore } from '@main/runtime/settings-store';
import type { Workspace } from '@main/core/workspace/workspace';
import { toDateString } from '@common/dates';
import type { Page } from '@common/types';
import {
  addSql,
  addViews,
  constrain,
  dataSql,
  LAYOUTS,
  NULLABLE_LINKS_SQL,
  rewrite,
  type Layout,
} from './lib/spine.mts';

type Sqlite = Database.Database;

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name: string, fallback: string) =>
  argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const SOURCE = path.resolve(REPO_ROOT, opt('path', '.perf'));
const ROUNDS = Number(opt('rounds', '8'));
const RUNS = Number(opt('runs', '10'));
const PLANS = argv.includes('--plans');
const JSON_OUT = opt('json', '');

const DAY = 24 * 60 * 60 * 1000;
const output: Record<string, unknown> = {};

function quantiles(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  return { p50: at(0.5), p95: at(0.95) };
}

function section(name: string, rows: Record<string, Record<string, unknown>>) {
  output[name] = rows;
  console.log(`\n## ${name}`);
  for (const [row, cells] of Object.entries(rows)) {
    const text = Object.entries(cells).map(([key, value]) => {
      if (value !== null && typeof value === 'object') {
        const { p50, p95 } = value as { p50: number; p95: number };
        return `${key} ${p50.toFixed(3)} / ${p95.toFixed(3)}`;
      }
      return `${key} ${typeof value === 'number' ? +value.toFixed(3) : value}`;
    });
    console.log(`${row}: ${text.join(' | ')}`);
  }
}

/**
 * What the seeds lack and the questions need, added to the copy every layout is made from: edited
 * occurrences (overrides), which no seed has, and, where a seed has none, a trash, favorites and
 * recents in the large seed's proportions.
 */
function addMissing(sqlite: Sqlite) {
  const now = Date.now();
  const count = (sql: string) => (sqlite.prepare(sql).get() as { n: number }).n;
  sqlite.transaction(() => {
    const series = sqlite
      .prepare(`SELECT * FROM events WHERE recurrence_rule IS NOT NULL AND all_day = 0`)
      .all() as Record<string, unknown>[];
    for (const row of series) {
      // every third week's occurrence moved an hour; every fourth of those renamed too
      for (let week = 0; ; week += 3) {
        const slot = (row.start_at as number) + week * 7 * DAY;
        if (slot > now + 8 * 7 * DAY) break;
        const id = `evt_ovr${String(week).padStart(4, '0')}${(row.id as string).slice(4)}`;
        const renamed = week % 12 === 0;
        const override = {
          ...row,
          id,
          title: renamed ? `${row.title as string} (moved)` : row.title,
          start_at: slot + 60 * 60 * 1000,
          end_at: slot + 90 * 60 * 1000,
          recurrence_rule: null,
          series_id: row.id,
          original_start_at: new Date(slot).toISOString(),
          favorited_at: null,
          viewed_at: null,
        };
        const names = Object.keys(override);
        sqlite
          .prepare(`INSERT INTO events (${names}) VALUES (${names.map((name) => `@${name}`)})`)
          .run(override);
        if (renamed) {
          sqlite
            .prepare(`INSERT INTO search_index VALUES (?, ?, '', ?, 'event')`)
            .run(override.title, (row.description as string | null) ?? '', id);
        }
      }
    }

    if (count(`SELECT count(*) AS n FROM tasks WHERE archived_at IS NOT NULL`) === 0) {
      sqlite.exec(`
        CREATE TEMP TABLE trashed AS WITH RECURSIVE sub(id, stamp) AS (
          SELECT id, ${now} - rowid * 1000 FROM tasks WHERE parent_task_id IS NULL AND rowid % 12 = 0
          UNION SELECT t.id, sub.stamp FROM tasks t JOIN sub ON t.parent_task_id = sub.id
        ) SELECT * FROM sub;
        INSERT INTO trashed SELECT id, ${now} - rowid * 1000 FROM notes
          WHERE linked_task_id IN (SELECT id FROM trashed)
          OR (linked_task_id IS NULL AND linked_event_id IS NULL AND rowid % 10 = 0);
        UPDATE tasks SET archived_at = (SELECT stamp FROM trashed WHERE id = tasks.id)
          WHERE id IN (SELECT id FROM trashed);
        UPDATE notes SET archived_at = (SELECT stamp FROM trashed WHERE id = notes.id)
          WHERE id IN (SELECT id FROM trashed);
        DELETE FROM search_index WHERE entity_id IN (SELECT id FROM trashed);
        DROP TABLE trashed;`);
    }
    const stamped = { tasks: [30, 120], projects: [12, 30], notes: [20, 60], events: [5, 20] };
    for (const [table, sizes] of Object.entries(stamped)) {
      ['favorited_at', 'viewed_at'].forEach((stamp, i) => {
        if (count(`SELECT count(*) AS n FROM ${table} WHERE ${stamp} IS NOT NULL`) > 0) return;
        const active = table === 'events' ? '1' : 'archived_at IS NULL';
        sqlite.exec(`UPDATE ${table} SET ${stamp} = ${now} - rowid * 60000 WHERE id IN
          (SELECT id FROM ${table} WHERE ${active} ORDER BY substr(id, -6) LIMIT ${sizes[i]})`);
      });
    }
  })();
}

/** a table's pages and its indexes', in MB, from SQLite's dbstat */
function sizeOf(sqlite: Sqlite, table: string) {
  const rows = sqlite
    .prepare(
      `SELECT m.type AS type, sum(s.pgsize) AS bytes FROM dbstat s JOIN sqlite_master m ON m.name = s.name
       WHERE m.tbl_name = ? GROUP BY m.type`,
    )
    .all(table) as { type: string; bytes: number }[];
  const of = (type: string) => (rows.find((row) => row.type === type)?.bytes ?? 0) / 1e6;
  return { table: of('table'), indexes: of('index') };
}

async function databaseIn(root: string): Promise<string> {
  const workspaces = path.join(root, 'workspaces');
  const files = await Promise.all(
    (await fs.readdir(workspaces)).map(async (name) => {
      const file = path.join(workspaces, name, 'db.sqlite');
      return { file, size: (await fs.stat(file)).size };
    }),
  );
  return files.sort((a, b) => b.size - a.size)[0].file;
}

function finish(sqlite: Sqlite) {
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.exec('VACUUM');
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
}

/** a copy of the workspace per layout, each migrated from the same rows; and what migrating cost */
async function makeLayouts(root: string) {
  const base = path.join(root, 'today');
  await fs.cp(SOURCE, base, { recursive: true });
  const baseDb = await databaseIn(base);
  const seeded = new Database(baseDb);
  addMissing(seeded);
  finish(seeded);
  seeded.close();

  const relative = path.relative(base, baseDb);
  const files = { today: baseDb } as Record<Layout, string>;
  const migration: Record<string, Record<string, unknown>> = {};
  for (const layout of LAYOUTS) {
    if (layout === 'today') continue;
    await fs.cp(base, path.join(root, layout), { recursive: true });
    files[layout] = path.join(root, layout, relative);
    const times: Record<string, number[]> = { add: [], data: [], constrain: [], check: [] };
    // three times over a fresh copy; the last is kept
    for (let i = 0; i < 3; i++) {
      await fs.copyFile(baseDb, files[layout]);
      const sqlite = new Database(files[layout]);
      sqlite.pragma('foreign_keys = OFF');
      const step = (name: string, run: () => unknown) => {
        const start = performance.now();
        run();
        times[name].push(performance.now() - start);
      };
      // one transaction, as runMigrations applies them
      sqlite.exec('BEGIN');
      step('add', () => sqlite.exec(addSql(layout)));
      step('data', () => sqlite.exec(dataSql(layout)));
      step('constrain', () => constrain(sqlite, layout));
      sqlite.exec('COMMIT');
      step('check', () => {
        const broken = sqlite.pragma('foreign_key_check') as unknown[];
        if (broken.length > 0) throw new Error(`${layout}: ${broken.length} broken references`);
      });
      if (i === 2) {
        sqlite.exec(NULLABLE_LINKS_SQL);
        sqlite.exec(`INSERT INTO links_nullable
          SELECT from_id, to_id, kind, nullif(original_start, '') FROM links`);
        addViews(sqlite, layout);
        finish(sqlite);
      }
      sqlite.close();
    }
    migration[layout] = Object.fromEntries(
      Object.entries(times).map(([name, ms]) => [`${name} ms`, quantiles(ms).p50]),
    );
  }
  section('Migration (p50 of 3)', migration);
  return files;
}

interface Statement {
  sql: string;
  params: unknown[];
}

let capturing: Statement[] | null = null;

/** hands core's statements to `rewrite` for the layout, and records what ran while `capturing` */
function intercept(sqlite: Sqlite, layout: Layout) {
  const prepare = sqlite.prepare.bind(sqlite);
  sqlite.prepare = ((source: string) => {
    const rewritten =
      layout === 'today' || source.startsWith('EXPLAIN') ? null : rewrite(source, layout);
    const sql = rewritten?.sql ?? source;
    const statement = prepare(sql) as unknown as Record<string, unknown>;
    for (const method of ['all', 'get', 'run', 'iterate']) {
      const original = statement[method] as (...args: unknown[]) => unknown;
      statement[method] = function (this: unknown, ...bound: unknown[]) {
        const params = rewritten ? rewritten.params(bound) : bound;
        capturing?.push({ sql, params });
        return original.apply(this, params);
      };
    }
    return statement;
  }) as unknown as typeof sqlite.prepare;
}

function planOf(sqlite: Sqlite, { sql, params }: Statement): string[] {
  const rows = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[];
  return rows.map(({ detail }) => detail);
}

/** the inputs every layout's reads take, read once from today's copy */
function inputsFrom(sqlite: Sqlite) {
  const id = (sql: string) => (sqlite.prepare(sql).get() as { id: string } | undefined)?.id;
  return {
    project:
      id(`SELECT project_id AS id FROM tasks WHERE archived_at IS NULL AND project_id IS NOT NULL
      GROUP BY project_id ORDER BY count(*) DESC LIMIT 1`),
    parent:
      id(`SELECT parent_task_id AS id FROM tasks WHERE archived_at IS NULL AND parent_task_id IS NOT NULL
      GROUP BY parent_task_id ORDER BY count(*) DESC LIMIT 1`),
    // a task with a project, a link and subtasks, where there is one
    task: id(`SELECT id FROM tasks t WHERE archived_at IS NULL ORDER BY
      (project_id IS NOT NULL) + (linked_note_id IS NOT NULL) +
      EXISTS (SELECT 1 FROM tasks WHERE parent_task_id = t.id) DESC, id LIMIT 1`),
    note: id(`SELECT linked_note_id AS id FROM tasks WHERE archived_at IS NULL AND linked_note_id IS NOT NULL
      GROUP BY linked_note_id ORDER BY count(*) DESC LIMIT 1`),
  };
}

type Call = () => unknown;

function readsOf(w: Workspace, ids: ReturnType<typeof inputsFrom>, now: Date): [string, Call][] {
  const day = (offset: number) => {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + offset);
    return date;
  };
  const focus = {
    today: toDateString(day(0)),
    from: toDateString(day(0)),
    until: toDateString(day(6)),
  };
  const byPriority = { sortBy: 'priority', direction: 'desc' } as const;
  const byDueDate = { sortBy: 'dueDate', direction: 'asc' } as const;
  const byUpdate = { sortBy: 'updatedAt', direction: 'desc' } as const;
  type Pages = (page: { cursor?: string; limit: number }) => Page<unknown>;
  /** the page three fifths of the way down a list, its cursor found once */
  const deep = (list: Pages, limit = 100): Call => {
    const cursors: string[] = [];
    let cursor: string | null | undefined;
    do {
      cursor = list({ cursor: cursor ?? undefined, limit }).nextCursor;
      if (cursor) cursors.push(cursor);
    } while (cursor);
    const at = cursors[Math.floor(cursors.length * 0.6)];
    return () => list({ cursor: at, limit });
  };
  const byPriorityPage: Pages = (page) => w.tasks.listTasks({}, byPriority, page);
  const openByDue: Pages = (page) => w.tasks.listTasks({ excludeClosed: true }, byDueDate, page);
  const byUpdatePage: Pages = (page) => w.tasks.listTasks({}, byUpdate, page);
  const tree: Pages = (page) => w.tasks.listTaskTree({}, byPriority, page);
  const openTree: Pages = (page) => w.tasks.listTaskTree({ excludeClosed: true }, byDueDate, page);
  const notes: Pages = (page) => w.notes.listNotes({}, byUpdate, page);
  const trash: Pages = (page) => w.archive.listArchived({ entityType: 'all' }, page);
  const recents: Pages = (page) => listRecents(w.scope.db, {}, page);
  const favorites: Pages = (page) => listFavorites(w.scope.db, {}, page);
  const first = { limit: 100 };

  return [
    ['tasks.list: by priority, 100', () => byPriorityPage(first)],
    ['tasks.list: by priority, a deep page', deep(byPriorityPage)],
    ['tasks.list: open, by due date, 100', () => openByDue(first)],
    ['tasks.list: open, by due date, a deep page', deep(openByDue)],
    ['tasks.list: last changed, 100', () => byUpdatePage(first)],
    ['tasks.list: last changed, a deep page', deep(byUpdatePage)],
    [
      'tasks.list: open local roots, last changed (a picker)',
      () =>
        w.tasks.listTasks(
          { excludeSubtasks: true, excludeClosed: true, origin: 'local' },
          byUpdate,
          first,
        ),
    ],
    [
      'tasks.list: a board column',
      () => w.tasks.listTasks({ excludeSubtasks: true, status: 2 }, byPriority, first),
    ],
    [
      'tasks.list: a project group',
      () => w.tasks.listTasks({ projectId: ids.project as never }, byPriority, first),
    ],
    ['tasks.tree: by priority, 100 roots', () => tree(first)],
    ['tasks.tree: by priority, a deep page', deep(tree)],
    ['tasks.tree: open, by due date, 100 roots', () => openTree(first)],
    ['tasks.tree: open, by due date, a deep page', deep(openTree)],
    ...(['todo', 'overdue'] as const).map((bucket): [string, Call] => [
      `tasks.tree: Focus, ${bucket}`,
      () => w.tasks.listTaskTree({ focus: { ...focus, bucket } }, byPriority, first),
    ]),
    [
      'tasks.subtree: the parent with the most subtasks',
      () => w.tasks.listSubtree(ids.parent as never, {}, byPriority),
    ],
    [
      'tasks.listDueBetween: a month grid',
      () => w.tasks.listDueBetween(toDateString(day(-21)), toDateString(day(21))),
    ],
    [
      'tasks.count: due today, open',
      () => w.tasks.countTasks({ dueBefore: toDateString(day(1)), excludeClosed: true }),
    ],
    ['tasks.count: Focus', () => w.tasks.countTasks({ focus })],
    ['tasks.get', () => w.tasks.getById(ids.task as never, { includeArchived: true })],
    [
      'projects.list: 200, open',
      () => w.projects.listProjects({ excludeCompleted: true }, undefined, { limit: 200 }),
    ],
    ['notes.list: last edited, 100', () => notes(first)],
    ['notes.list: last edited, a deep page', deep(notes)],
    ['events.listForCalendar: a week', () => w.events.listForCalendar(day(-7), day(0))],
    ['events.listForCalendar: a month grid', () => w.events.listForCalendar(day(-21), day(21))],
    [
      'search.search: "design system"',
      () => w.search.search({ query: 'design system', entityType: [], limit: 50 }),
    ],
    ['search.search: "d"', () => w.search.search({ query: 'd', entityType: [], limit: 50 })],
    [
      'search.search: "standup", ⌘K',
      () => w.search.search({ query: 'standup', entityType: [], limit: 200, withMeetings: true }),
    ],
    ['archive.listArchived, 50', () => trash({ limit: 50 })],
    ['archive.listArchived, a deep page', deep(trash, 50)],
    ['favorites.list, 5', () => favorites({ limit: 5 })],
    ['favorites.list, 50', () => favorites({ limit: 50 })],
    ['recents.list, 5', () => recents({ limit: 5 })],
    ['recents.list, 50', () => recents({ limit: 50 })],
  ];
}

async function measureReads(root: string, files: Record<Layout, string>) {
  const plain = new Database(files.today, { readonly: true });
  const ids = inputsFrom(plain);
  plain.close();
  const now = new Date();
  const times = new Map<string, Record<Layout, number[]>>();
  const hashes = new Map<string, string>();
  const statements: Record<string, Partial<Record<Layout, { sql: string; plan: string[] }[]>>> = {};

  // a round of its own first, untimed, for the results and the plans
  for (let round = 0; round <= ROUNDS; round++) {
    const order = LAYOUTS.map((_, i) => LAYOUTS[(i + round) % LAYOUTS.length]);
    for (const layout of order) {
      const devBrain = await openDevBrain({
        settingsStore: openElectronSettingsStore,
        path: path.join(root, layout),
        createIfMissing: false,
        workspace: {
          migrationsPath: path.join(REPO_ROOT, 'src/main/db/migrations'),
          cipher: devCipher,
          fetch,
        },
      });
      const info = devBrain.workspaces
        .listAll({ limit: 100 })
        .items.find(({ path: folder }) => path.join(folder, 'db.sqlite') === files[layout]);
      if (!info) throw new Error(`${layout}: the copy's workspace isn't the one that would open`);
      const workspace = await devBrain.workspaces.open(info.id);
      const sqlite = (workspace as unknown as { sqliteClient: Sqlite }).sqliteClient;
      intercept(sqlite, layout);

      for (const [name, call] of readsOf(workspace, ids, now)) {
        if (round === 0) {
          capturing = [];
          const result = createHash('sha1')
            .update(JSON.stringify(await call()))
            .digest('hex');
          const ran = capturing;
          capturing = null;
          const expected = hashes.get(name) ?? result;
          if (expected !== result) throw new Error(`${layout}: ${name} returned something else`);
          hashes.set(name, result);
          (statements[name] ??= {})[layout] = ran.map((statement) => ({
            sql: statement.sql.replace(/\s+/g, ' ').replace(/(\?, ){5,}\?/g, '?…'),
            plan: planOf(sqlite, statement),
          }));
          continue;
        }
        if (!times.has(name)) {
          times.set(name, Object.fromEntries(LAYOUTS.map((l) => [l, []])) as never);
        }
        await call();
        for (let i = 0; i < RUNS; i++) {
          const start = performance.now();
          await call();
          times.get(name)![layout].push(performance.now() - start);
        }
      }
      await devBrain.close();
    }
  }
  const rows = [...times].map(([name, byLayout]) => [
    name,
    Object.fromEntries(LAYOUTS.map((layout) => [layout, quantiles(byLayout[layout])])),
  ]);
  section(
    `Reads, ms p50 / p95 over ${ROUNDS * RUNS} runs (${hashes.size} reads, the same results under every layout)`,
    Object.fromEntries(rows),
  );
  output.statements = statements;
  if (!PLANS) return;
  for (const [name, byLayout] of Object.entries(statements)) {
    console.log(`\n### ${name}`);
    for (const layout of LAYOUTS) {
      for (const { sql, plan } of byLayout[layout] ?? []) {
        console.log(`  [${layout}] ${sql.slice(0, 160)}`);
        for (const detail of plan) console.log(`      ${detail}`);
      }
    }
  }
}

/** a statement as core runs one: prepared for the call, its rows read as arrays */
const all = (sqlite: Sqlite, sql: string, ...params: unknown[]) =>
  sqlite
    .prepare(sql)
    .raw()
    .all(...params) as unknown[][];

/** `mentions` and the link columns against `links`, statement by statement over the same items */
function measureLinks(files: Record<Layout, string>) {
  const today = new Database(files.today);
  const spine = new Database(files.narrow);
  const sample = (sql: string) =>
    (today.prepare(`${sql} ORDER BY substr(id, -8) LIMIT 200`).all() as { id: string }[]).map(
      ({ id }) => [id],
    );
  const occurrences = today
    .prepare(`SELECT event_id, original_start FROM occurrence_mentions LIMIT 200`)
    .raw()
    .all() as string[][];
  const eventNotes = today
    .prepare(
      `SELECT linked_event_id, linked_event_original_start FROM notes
       WHERE linked_event_id IS NOT NULL AND archived_at IS NULL LIMIT 200`,
    )
    .raw()
    .all() as string[][];
  const page = (
    today
      .prepare(
        `SELECT id FROM tasks WHERE archived_at IS NULL ORDER BY priority DESC, id DESC LIMIT 100`,
      )
      .all() as { id: string }[]
  ).map(({ id }) => id);
  const marks = page.map(() => '?').join(', ');

  const mentioningTitles = ['tasks', 'projects', 'notes'].map(
    (table) => `SELECT id, title, updated_at FROM ${table}
      WHERE id IN (SELECT mentioned_in_id FROM mentions WHERE target_id = ?) AND archived_at IS NULL`,
  );
  // [today, `links`, `links_nullable`], with the inputs each is run for
  const cases: [string, unknown[][], [string, string, string]][] = [
    [
      'What mentions this item (ids)',
      sample(`SELECT DISTINCT target_id AS id FROM mentions`),
      [
        `SELECT mentioned_in_id FROM mentions WHERE target_id = ?`,
        `SELECT from_id FROM links WHERE to_id = ? AND kind = 'mention' AND original_start = ''`,
        `SELECT from_id FROM links_nullable WHERE to_id = ? AND kind = 'mention' AND original_start IS NULL`,
      ],
    ],
    [
      'What mentions this occurrence (ids)',
      occurrences,
      [
        `SELECT mentioned_in_id FROM occurrence_mentions WHERE event_id = ? AND original_start = ?`,
        `SELECT from_id FROM links WHERE to_id = ? AND kind = 'mention' AND original_start = ?`,
        `SELECT from_id FROM links_nullable WHERE to_id = ? AND kind = 'mention' AND original_start = ?`,
      ],
    ],
    [
      'The note of this task',
      sample(`SELECT linked_task_id AS id FROM notes
        WHERE linked_task_id IS NOT NULL AND archived_at IS NULL`),
      [
        `SELECT id, title FROM notes WHERE linked_task_id = ? AND archived_at IS NULL`,
        ...(['links', 'links_nullable'].map(
          (table) => `SELECT n.id, n.title FROM ${table} l JOIN note_rows n ON n.id = l.from_id
            WHERE l.to_id = ? AND l.kind = 'note_of' AND n.archived_at IS NULL`,
        ) as [string, string]),
      ],
    ],
    [
      'The note of this occurrence',
      eventNotes,
      [
        `SELECT id, title FROM notes WHERE linked_event_id = ? AND linked_event_original_start = ?
          AND archived_at IS NULL`,
        ...(['links', 'links_nullable'].map(
          (table) => `SELECT n.id, n.title FROM ${table} l JOIN note_rows n ON n.id = l.from_id
            WHERE l.to_id = ? AND l.original_start = ? AND l.kind = 'note_of' AND n.archived_at IS NULL`,
        ) as [string, string]),
      ],
    ],
    [
      'The tasks made from this note',
      sample(`SELECT DISTINCT linked_note_id AS id FROM tasks
        WHERE linked_note_id IS NOT NULL AND archived_at IS NULL`),
      [
        `SELECT id, title, status FROM tasks WHERE linked_note_id = ? AND archived_at IS NULL
          ORDER BY created_at, id`,
        ...(['links', 'links_nullable'].map(
          (
            table,
          ) => `SELECT t.id, t.title, t.status FROM ${table} l JOIN task_rows t ON t.id = l.from_id
            WHERE l.to_id = ? AND l.kind = 'task_from' AND t.archived_at IS NULL
            ORDER BY t.created_at, t.id`,
        ) as [string, string]),
      ],
    ],
    [
      // a list row draws its link, which the row itself no longer holds
      "A page of 100 tasks, with each one's link",
      [page],
      [
        `SELECT id, title, linked_note_id, linked_event_id, linked_event_original_start FROM tasks
          WHERE id IN (${marks})`,
        `SELECT t.id, t.title, l.to_id, l.original_start FROM task_rows t
          LEFT JOIN links l ON l.from_id = t.id AND l.kind = 'task_from' WHERE t.id IN (${marks})`,
        `SELECT t.id, t.title, l.to_id, l.original_start FROM task_rows t
          LEFT JOIN links_nullable l ON l.from_id = t.id AND l.kind = 'task_from' WHERE t.id IN (${marks})`,
      ],
    ],
  ];

  const rows: Record<string, Record<string, unknown>> = {};
  const plans: Record<string, string[][]> = {};
  for (const [name, inputs, sqls] of cases) {
    if (inputs.length === 0) continue;
    const databases = [today, spine, spine];
    const counts = sqls.map((sql, i) =>
      inputs.reduce((sum, input) => sum + all(databases[i], sql, ...input).length, 0),
    );
    if (new Set(counts).size > 1) throw new Error(`${name}: ${counts.join(', ')} rows`);
    const times: number[][] = [[], [], []];
    const repeats = Math.ceil(2000 / inputs.length);
    for (let i = 0; i < repeats; i++) {
      for (const input of inputs) {
        sqls.forEach((sql, at) => {
          const start = performance.now();
          all(databases[at], sql, ...input);
          times[at].push(performance.now() - start);
        });
      }
    }
    rows[name] = {
      today: quantiles(times[0]),
      links: quantiles(times[1]),
      nullable: quantiles(times[2]),
      calls: times[0].length,
      'rows each': counts[0] / inputs.length,
    };
    plans[name] = sqls.map((sql, i) => planOf(databases[i], { sql, params: inputs[0] }));
  }

  // Mentioned in, whole: the sources with their titles, a query per type against one
  {
    const targets = sample(`SELECT DISTINCT target_id AS id FROM mentions`);
    const joined = `SELECT i.id, i.type, i.title, i.updated_at FROM links l JOIN items i ON i.id = l.from_id
      WHERE l.to_id = ? AND l.kind = 'mention' AND l.original_start = '' AND i.archived_at IS NULL
      ORDER BY i.updated_at DESC`;
    const full = new Database(files.full);
    const times: number[][] = [[], []];
    for (let i = 0; i < 10; i++) {
      for (const input of targets) {
        let start = performance.now();
        for (const sql of mentioningTitles) all(today, sql, ...input);
        times[0].push(performance.now() - start);
        start = performance.now();
        all(full, joined, ...input);
        times[1].push(performance.now() - start);
      }
    }
    rows['What mentions this item, with titles (`full`: from `items`)'] = {
      today: quantiles(times[0]),
      links: quantiles(times[1]),
      calls: times[0].length,
    };
    full.close();
  }
  section('Links, ms p50 / p95', rows);
  output.linkPlans = plans;
  if (PLANS) console.log(JSON.stringify(plans, null, 1));
  today.close();
  spine.close();
}

/** what the same writes cost each layout: SQL alone, inside a transaction rolled back after */
function measureWrites(files: Record<Layout, string>) {
  const rows: Record<string, Record<string, unknown>> = {};
  const open = Object.fromEntries(
    LAYOUTS.map((layout) => [layout, new Database(files[layout])]),
  ) as Record<Layout, Sqlite>;
  const { today } = open;
  const ids = (
    today
      .prepare(
        `SELECT id FROM tasks WHERE archived_at IS NULL AND parent_task_id IS NULL
        ORDER BY substr(id, -8) LIMIT 200`,
      )
      .all() as { id: string }[]
  ).map(({ id }) => id);
  const busiest = today
    .prepare(`SELECT mentioned_in_id AS id FROM mentions GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`)
    .get() as { id: string };
  const targets = all(
    today,
    `SELECT target_id FROM mentions WHERE mentioned_in_id = ?`,
    busiest.id,
  ).flat() as string[];
  const now = Date.now();
  const list = (count: number) => JSON.stringify(ids.slice(0, count));
  const picked = 'id IN (SELECT value FROM json_each(?))';

  type Write = (layout: Layout) => [string, ...unknown[]][];
  const rowsOf = (layout: Layout) => (layout === 'today' ? 'tasks' : 'task_rows');
  const status =
    (count: number): Write =>
    (layout) =>
      layout === 'full'
        ? [
            [`UPDATE task_rows SET status = 2, completed_at = NULL WHERE ${picked}`, list(count)],
            [`UPDATE items SET updated_at = ? WHERE ${picked}`, now, list(count)],
          ]
        : [
            [
              `UPDATE ${rowsOf(layout)} SET status = 2, completed_at = NULL, updated_at = ? WHERE ${picked}`,
              now,
              list(count),
            ],
          ];
  const writes: [string, Write][] = [
    ['The status of one task', status(1)],
    ['The status of 50 tasks', status(50)],
    [
      'A new task',
      (layout) => {
        const id = 'tsk_new';
        if (layout === 'today') {
          return [
            [
              `INSERT INTO tasks (id, title, updated_at, created_at) VALUES (?, 'New', ?, ?)`,
              id,
              now,
              now,
            ],
          ];
        }
        if (layout === 'full') {
          return [
            [
              `INSERT INTO items (id, type, title, updated_at, created_at) VALUES (?, 'task', 'New', ?, ?)`,
              id,
              now,
              now,
            ],
            [`INSERT INTO task_rows (id) VALUES (?)`, id],
          ];
        }
        return [
          [`INSERT INTO items (id, type) VALUES (?, 'task')`, id],
          [
            `INSERT INTO task_rows (id, title, updated_at, created_at) VALUES (?, 'New', ?, ?)`,
            id,
            now,
            now,
          ],
        ];
      },
    ],
    [
      '200 tasks to the trash',
      (layout) => {
        const own: [string, ...unknown[]] = [
          `UPDATE ${rowsOf(layout)} SET archived_at = ? WHERE ${picked}`,
          now,
          list(200),
        ];
        const item: [string, ...unknown[]] = [
          `UPDATE items SET archived_at = ? WHERE ${picked}`,
          now,
          list(200),
        ];
        if (layout === 'full') return [item];
        return layout === 'narrow' ? [own, item] : [own];
      },
    ],
    [
      `A note's ${targets.length} mentions, replaced`,
      (layout) =>
        layout === 'today'
          ? [
              [`DELETE FROM mentions WHERE mentioned_in_id = ?`, busiest.id],
              [
                `INSERT INTO mentions SELECT ?, value FROM json_each(?)`,
                busiest.id,
                JSON.stringify(targets),
              ],
            ]
          : [
              [`DELETE FROM links WHERE from_id = ? AND kind = 'mention'`, busiest.id],
              [
                `INSERT INTO links (from_id, to_id, kind) SELECT ?, value, 'mention' FROM json_each(?)`,
                busiest.id,
                JSON.stringify(targets),
              ],
            ],
    ],
  ];
  for (const layout of LAYOUTS) open[layout].pragma('foreign_keys = ON');
  for (const [name, write] of writes) {
    const times = Object.fromEntries(LAYOUTS.map((l) => [l, [] as number[]]));
    for (let i = 0; i < 200; i++) {
      for (const layout of LAYOUTS) {
        const sqlite = open[layout];
        sqlite.exec('BEGIN');
        const start = performance.now();
        for (const [sql, ...params] of write(layout)) sqlite.prepare(sql).run(...params);
        times[layout].push(performance.now() - start);
        sqlite.exec('ROLLBACK');
      }
    }
    rows[name] = Object.fromEntries(LAYOUTS.map((l) => [l, quantiles(times[l])]));
  }
  section('Writes, ms p50 / p95 over 200 runs (SQL alone, before the commit)', rows);
  for (const sqlite of Object.values(open)) sqlite.close();
}

/** the rows of each kind of event, and what `items` weighs with and without them */
function measureSizes(files: Record<Layout, string>) {
  const today = new Database(files.today, { readonly: true });
  const count = (sql: string) => (today.prepare(sql).get() as { n: number }).n;
  const events = (where: string) => count(`SELECT count(*) AS n FROM events WHERE ${where}`);
  // an event something points at, or the user stamped, by its own row or its series'
  const touched = `(favorited_at IS NOT NULL OR viewed_at IS NOT NULL
    OR id IN (SELECT target_id FROM mentions) OR id IN (SELECT mentioned_in_id FROM mentions)
    OR id IN (SELECT event_id FROM occurrence_mentions)
    OR id IN (SELECT linked_event_id FROM notes) OR id IN (SELECT linked_event_id FROM tasks))`;
  section('Rows', {
    items: {
      tasks: count('SELECT count(*) AS n FROM tasks'),
      projects: count('SELECT count(*) AS n FROM projects'),
      notes: count('SELECT count(*) AS n FROM notes'),
      events: count('SELECT count(*) AS n FROM events'),
    },
    events: {
      series: events('recurrence_rule IS NOT NULL'),
      'one-offs': events('recurrence_rule IS NULL AND series_id IS NULL'),
      'overrides (added)': events('series_id IS NOT NULL'),
      'cancelled (event_exceptions)': count('SELECT count(*) AS n FROM event_exceptions'),
      'series and one-offs in use': events(`series_id IS NULL AND ${touched}`),
    },
    links: {
      mentions: count('SELECT count(*) AS n FROM mentions'),
      occurrence_mentions: count('SELECT count(*) AS n FROM occurrence_mentions'),
      'notes of a task': count('SELECT count(*) AS n FROM notes WHERE linked_task_id IS NOT NULL'),
      'notes of an instance': count(
        'SELECT count(*) AS n FROM notes WHERE linked_event_id IS NOT NULL',
      ),
      'tasks from a note': count(
        'SELECT count(*) AS n FROM tasks WHERE linked_note_id IS NOT NULL',
      ),
      'tasks from an instance': count(
        'SELECT count(*) AS n FROM tasks WHERE linked_event_id IS NOT NULL',
      ),
    },
  });
  const mb: Record<string, Record<string, unknown>> = {
    'today: mentions': sizeOf(today, 'mentions'),
    'today: occurrence_mentions': sizeOf(today, 'occurrence_mentions'),
  };
  for (const table of ['tasks', 'projects', 'notes', 'events']) {
    mb[`today: ${table}`] = sizeOf(today, table);
  }
  today.close();
  for (const layout of LAYOUTS) {
    if (layout === 'today') continue;
    const file = `${files[layout]}.sizes`;
    for (const [choice, drop] of [
      ['every event', null],
      ['series and one-offs', `id IN (SELECT id FROM event_rows WHERE series_id IS NOT NULL)`],
      ['no events', `type = 'event'`],
    ] as const) {
      const source = new Database(files[layout], { readonly: true });
      source.exec(`VACUUM INTO '${file}'`);
      source.close();
      const copy = new Database(file);
      copy.pragma('foreign_keys = OFF');
      if (drop) copy.exec(`DELETE FROM items WHERE ${drop}`);
      copy.exec('VACUUM');
      const n = (copy.prepare('SELECT count(*) AS n FROM items').get() as { n: number }).n;
      mb[`${layout}: items, ${choice}`] = { rows: n, ...sizeOf(copy, 'items') };
      if (choice === 'every event') {
        mb[`${layout}: links`] = sizeOf(copy, 'links');
        mb[`${layout}: links_nullable`] = sizeOf(copy, 'links_nullable');
        for (const table of ['task_rows', 'project_rows', 'note_rows', 'event_rows']) {
          mb[`${layout}: ${table}`] = sizeOf(copy, table);
        }
      }
      copy.close();
      for (const suffix of ['', '-wal', '-shm']) {
        rmSync(`${file}${suffix}`, { force: true });
      }
    }
  }
  section('Sizes, MB', mb);
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-spine-'));
  try {
    const files = await makeLayouts(root);
    const version = new Database(':memory:').prepare('SELECT sqlite_version() AS v').get();
    console.log(`SQLite ${(version as { v: string }).v}, Node ${process.versions.node}`);
    measureSizes(files);
    await measureReads(root, files);
    measureLinks(files);
    measureWrites(files);
    if (JSON_OUT) await fs.writeFile(JSON_OUT, JSON.stringify(output, null, 1));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
