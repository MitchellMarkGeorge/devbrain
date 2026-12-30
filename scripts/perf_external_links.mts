/**
 * Measures one `item_id` on `external_links` in place of `task_id`, `project_id` and `event_id`,
 * for docs/core/spine-measurement.md ("One id on external_links"). An experiment.
 *
 *   npm run seed:dev -- --size=heavy --path=.perf-heavy --reset
 *   tsx scripts/run-with-vite.mts scripts/perf_external_links.mts --path=.perf-heavy
 *     [--rounds=6] [--runs=10] [--json=out.json]
 *
 * No seed has synced data, so most tasks, projects and events of a copy are linked first. Core's
 * reads and its SyncWriter then run over three copies, their statements rewritten for the layout:
 *
 * - `today`: as it is.
 * - `items`: an `items` table of every id, kept by triggers; `external_links` as it is.
 * - `item_id`: the same `items`, and `external_links` with one `item_id`, a foreign key to it.
 *
 * Every read must return the same bytes, and every sync the same summary and the same mirror, under
 * all three, or the script fails.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { openDevBrain } from '@main/core';
import { listFavorites } from '@main/core/favorites';
import type { ExternalEvent, ExternalProject, ExternalTask } from '@main/core/integrations/types';
import { SearchService } from '@main/core/search/service';
import { EVENTS_PAGE_SIZE, PAGE_SIZE } from '@main/core/sync/constants';
import { TaskReconciler } from '@main/core/sync/task-reconciler';
import { SyncWriter } from '@main/core/sync/writer';
import type { Workspace } from '@main/core/workspace/workspace';
import { devCipher } from '@main/runtime/dev-cipher';
import { openElectronSettingsStore } from '@main/runtime/settings-store';
import { toDateString } from '@common/dates';
import type { CalendarId, ExternalSourceId } from '@common/ids';
import { EventKind, EventStatus, ProjectStatus, TaskPriority, TaskStatus } from '@common/types';

type Sqlite = Database.Database;

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name: string, fallback: string) =>
  argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const SOURCE = path.resolve(REPO_ROOT, opt('path', '.perf-heavy'));
const ROUNDS = Number(opt('rounds', '6'));
const RUNS = Number(opt('runs', '10'));
const JSON_OUT = opt('json', '');

const LAYOUTS = ['today', 'items', 'item_id'] as const;
type Layout = (typeof LAYOUTS)[number];
const TASKS = 'src_tasks' as ExternalSourceId;
const EVENTS = 'src_events' as ExternalSourceId;
const CALENDAR = 'cal_synced' as CalendarId;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const output: Record<string, unknown> = {};

type Times = Record<Layout, number[]>;
const emptyTimes = (): Times => ({ today: [], items: [], item_id: [] });
function quantiles(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  return { p50: at(0.5), p95: at(0.95) };
}
function section(name: string, rows: Map<string, Times>) {
  console.log(`\n## ${name}`);
  const table: Record<string, unknown> = {};
  for (const [row, times] of rows) {
    const cells = Object.fromEntries(LAYOUTS.map((l) => [l, quantiles(times[l])]));
    // each call against today's call beside it, so a slow spell of the machine falls on both
    const change = (l: Layout) =>
      (quantiles(times[l].map((ms, i) => ms / times.today[i])).p50 - 1) * 100;
    table[row] = {
      ...cells,
      runs: times.today.length,
      itemsPercent: change('items'),
      itemIdPercent: change('item_id'),
    };
    const text = LAYOUTS.map((l) => `${l} ${cells[l].p50.toFixed(3)} / ${cells[l].p95.toFixed(3)}`);
    const paired = `items ${change('items').toFixed(1)}%, item_id ${change('item_id').toFixed(1)}%`;
    console.log(`${row}: ${text.join(' | ')} || ${paired} (${times.today.length})`);
  }
  output[name] = table;
}

/** links about 70% of the tasks (whole trees) and events and 60% of the projects to two sources */
function addSyncedData(sqlite: Sqlite) {
  sqlite.transaction(() => {
    sqlite.exec(`
      INSERT INTO integrations (id, provider, auth_type, account_id, account_label, credentials) VALUES
        ('int_a', 'linear', 'api_key', 'a', 'ada@example.com', x'00'),
        ('int_b', 'google_calendar', 'oauth', 'b', 'ada@example.com', x'00');
      -- not enabled, so opening the workspace starts no sync
      INSERT INTO external_sources (id, integration_id, source_type, enabled) VALUES
        ('${TASKS}', 'int_a', 'tasks', 0), ('${EVENTS}', 'int_b', 'events', 0);
      INSERT INTO calendars (id, source_id, external_id, name, is_primary)
        VALUES ('${CALENDAR}', '${EVENTS}', 'ada@example.com', 'Ada', 1);

      WITH RECURSIVE tree(id) AS (
        SELECT id FROM tasks WHERE parent_task_id IS NULL AND rowid % 10 < 7
        UNION SELECT t.id FROM tasks t JOIN tree ON t.parent_task_id = tree.id)
      INSERT INTO external_links (id, source_id, provider, task_id, external_id, external_key,
        external_url, external_updated_at, state, metadata, last_synced_at)
      SELECT 'xln_' || t.id, '${TASKS}', 'linear', t.id, 'seed-' || t.id, 'ENG-' || t.rowid,
        'https://linear.app/acme/issue/ENG-' || t.rowid, t.updated_at,
        CASE WHEN t.rowid % 20 = 0 THEN 'detached' ELSE 'synced' END,
        json_object('statusLabel', 'Todo', 'priorityLabel', 'Medium',
          'parentExternalId', 'seed-' || t.parent_task_id, 'parentKey', NULL, 'parentTitle', NULL),
        ${NOW - DAY}
      FROM tasks t WHERE t.id IN (SELECT id FROM tree);

      INSERT INTO external_links (id, source_id, provider, project_id, external_id, external_url,
        external_updated_at, metadata, last_synced_at)
      SELECT 'xln_' || id, '${TASKS}', 'linear', id, 'seed-' || id, 'https://linear.app/acme/project/' || id,
        updated_at, json_object('statusLabel', 'Started'), ${NOW - DAY}
      FROM projects WHERE rowid % 10 < 6;

      INSERT INTO external_links (id, source_id, provider, event_id, external_id, external_url,
        external_updated_at, state, metadata, last_synced_at)
      SELECT 'xln_' || id, '${EVENTS}', 'google_calendar', id, 'seed-' || id,
        'https://www.google.com/calendar/event?eid=' || id, updated_at,
        CASE WHEN rowid % 33 = 0 THEN 'removed' ELSE 'synced' END,
        json_object('calendarId', 'ada@example.com', 'recurringEventExternalId', NULL), ${NOW - DAY}
      FROM events WHERE rowid % 10 < 7;
      UPDATE events SET calendar_id = '${CALENDAR}'
        WHERE id IN (SELECT event_id FROM external_links WHERE event_id IS NOT NULL);
      UPDATE tasks SET favorited_at = ${NOW} - rowid WHERE rowid % 100 = 0;
      UPDATE events SET favorited_at = ${NOW} - rowid WHERE rowid % 200 = 0;`);
  })();
}

const COLUMNS = `id, source_id, provider, item_id, external_id, external_key, external_url,
  external_updated_at, state, metadata, last_synced_at, removed_at, settled_at`;

function applyLayout(sqlite: Sqlite, layout: Layout) {
  if (layout === 'today') return;
  sqlite.pragma('foreign_keys = OFF');
  sqlite.exec('CREATE TABLE items (id text PRIMARY KEY NOT NULL, type text NOT NULL)');
  for (const [table, type] of [
    ['tasks', 'task'],
    ['projects', 'project'],
    ['notes', 'note'],
    ['events', 'event'],
  ]) {
    // the second insert core would make, and what a deleted row leaves behind
    sqlite.exec(`INSERT INTO items SELECT id, '${type}' FROM ${table};
      CREATE TRIGGER ${table}_item AFTER INSERT ON ${table}
        BEGIN INSERT INTO items VALUES (new.id, '${type}'); END;
      CREATE TRIGGER ${table}_item_gone AFTER DELETE ON ${table}
        BEGIN DELETE FROM items WHERE id = old.id; END;`);
  }
  if (layout === 'item_id') {
    const start = performance.now();
    sqlite.exec(`BEGIN;
      CREATE TABLE new_links (
        id text PRIMARY KEY NOT NULL,
        source_id text REFERENCES external_sources(id) ON DELETE set null,
        provider text NOT NULL,
        item_id text NOT NULL REFERENCES items(id) ON DELETE cascade,
        external_id text NOT NULL, external_key text, external_url text NOT NULL,
        external_updated_at integer NOT NULL, state text DEFAULT 'synced' NOT NULL,
        metadata text DEFAULT '{}' NOT NULL, last_synced_at integer NOT NULL,
        removed_at integer, settled_at integer);
      INSERT INTO new_links (${COLUMNS})
        SELECT ${COLUMNS.replace('item_id', 'coalesce(task_id, project_id, event_id)')} FROM external_links;
      DROP TABLE external_links;
      ALTER TABLE new_links RENAME TO external_links;
      CREATE UNIQUE INDEX external_links_item_id_unique ON external_links (item_id);
      CREATE INDEX idx_external_links_source_id_state ON external_links (source_id, state);
      CREATE UNIQUE INDEX uq_external_links_source_external_id ON external_links (source_id, external_id);
      COMMIT;`);
    output.rebuildMs ??= performance.now() - start;
  }
  if ((sqlite.pragma('foreign_key_check') as unknown[]).length > 0) throw new Error('broken links');
}

const PREFIX: Record<string, string> = { task_id: 'tsk_', project_id: 'prj_', event_id: 'evt_' };

/**
 * A statement over `external_links` as it would read with one `item_id`. "Has a task" becomes a test
 * of the id's prefix, which says an id's type everywhere else in core too.
 */
function withItemId(source: string): string {
  if (!source.includes('"external_links"')) return source;
  if (source.startsWith('insert into "external_links"')) {
    const [, head, rest] = /^insert into "external_links" \((.*?)\) values (.*)$/s.exec(source)!;
    const columns = head.split(', ');
    const at = columns.indexOf('"task_id"');
    if (columns[at + 1] !== '"project_id"' || columns[at + 2] !== '"event_id"') {
      throw new Error(`Unexpected columns: ${head}`);
    }
    const tuples = rest
      .slice(1, -1)
      .split('), (')
      .map((tuple) => {
        const values = tuple.split(', ');
        if (values.length !== columns.length) throw new Error(`Unexpected values: ${tuple}`);
        values.splice(at, 3, `coalesce(${values.slice(at, at + 3).join(', ')})`);
        return `(${values.join(', ')})`;
      });
    columns.splice(at, 3, '"item_id"');
    return `insert into "external_links" (${columns.join(', ')}) values ${tuples.join(', ')}`;
  }
  // a select or returning of this table alone names its columns bare; another table's stay
  const bare = (part: string) =>
    part.replace(/(?<!\.)"(?:task_id|project_id|event_id)"/g, '"item_id"');
  const sql = source
    .replace(
      /("(?:external_links|child|parent)"\.)"(task_id|project_id|event_id)" is not null/g,
      (_, table: string, column: string) => `substr(${table}"item_id", 1, 4) = '${PREFIX[column]}'`,
    )
    .replace(
      /("(?:external_links|child|parent)"\.)"(?:task_id|project_id|event_id)"/g,
      '$1"item_id"',
    )
    .replace(/select (?:(?! from ).)*? from "external_links"/gs, bare);
  return sql.startsWith('update "external_links"') ? sql.replace(/ returning .*$/s, bare) : sql;
}

interface Probe {
  /** the time spent in statements over `external_links`, since it was last set to 0 */
  linkMs: number;
  seen: Map<string, unknown[]> | null;
}

function intercept(sqlite: Sqlite, layout: Layout): Probe {
  const probe: Probe = { linkMs: 0, seen: null };
  const prepare = sqlite.prepare.bind(sqlite);
  sqlite.prepare = ((source: string) => {
    const sql = layout === 'item_id' ? withItemId(source) : source;
    const statement = prepare(sql) as unknown as Record<string, unknown>;
    if (!sql.includes('"external_links"') || sql.startsWith('EXPLAIN')) return statement;
    for (const method of ['all', 'get', 'run']) {
      const original = statement[method] as (...args: unknown[]) => unknown;
      statement[method] = function (this: unknown, ...params: unknown[]) {
        const start = performance.now();
        const result = original.apply(this, params);
        probe.linkMs += performance.now() - start;
        probe.seen?.set(sql, params);
        return result;
      };
    }
    return statement;
  }) as unknown as typeof sqlite.prepare;
  return probe;
}

const plans: Record<string, Partial<Record<Layout, string[]>>> = {};
/** the plan of each statement a step ran over `external_links`, in order, by layout */
function keepPlans(sqlite: Sqlite, step: string, layout: Layout, probe: Probe) {
  let i = 0;
  for (const [sql, params] of probe.seen ?? []) {
    const rows = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[];
    const short = sql
      .replace(/\s+/g, ' ')
      .replace(/\?(, \?){4,}/g, '?…')
      .slice(0, 400);
    (plans[`${step} #${i++}`] ??= {})[layout] = [short, ...rows.map(({ detail }) => detail)];
  }
  probe.seen = null;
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

function readsOf(w: Workspace, sqlite: Sqlite): [string, () => unknown][] {
  const day = (offset: number) => {
    const date = new Date(NOW);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + offset);
    return date;
  };
  const task = (
    sqlite
      .prepare(
        `SELECT id FROM tasks WHERE id IN (SELECT substr(external_id, 6) FROM external_links)
      AND archived_at IS NULL ORDER BY id LIMIT 1`,
      )
      .get() as { id: string }
  ).id;
  const byPriority = { sortBy: 'priority', direction: 'desc' } as const;
  const page = { limit: 100 };
  return [
    ['tasks.list: by priority, 100', () => w.tasks.listTasks({}, byPriority, page)],
    ['tasks.tree: by priority, 100 roots', () => w.tasks.listTaskTree({}, byPriority, page)],
    [
      'tasks.list: open local roots, last changed (a picker)',
      () =>
        w.tasks.listTasks(
          { excludeSubtasks: true, excludeClosed: true, origin: 'local' },
          { sortBy: 'updatedAt', direction: 'desc' },
          page,
        ),
    ],
    [
      'tasks.listDueBetween: a month grid',
      () => w.tasks.listDueBetween(toDateString(day(-21)), toDateString(day(21))),
    ],
    ['tasks.get: a synced task', () => w.tasks.getById(task as never, { includeArchived: true })],
    [
      'projects.list: 200, open',
      () => w.projects.listProjects({ excludeCompleted: true }, undefined, { limit: 200 }),
    ],
    ['events.listForCalendar: a week', () => w.events.listForCalendar(day(-7), day(0))],
    ['events.listForCalendar: a month grid', () => w.events.listForCalendar(day(-21), day(21))],
    ['search.search: "d"', () => w.search.search({ query: 'd', entityType: [], limit: 50 })],
    ['favorites.list, 50', () => listFavorites(w.scope.db, {}, { limit: 50 })],
  ];
}

async function measureReads(root: string, files: Record<Layout, string>) {
  const whole = new Map<string, Times>();
  const links = new Map<string, Times>();
  const hashes = new Map<string, string>();
  // all three open at once, taking turns call by call
  const open = await Promise.all(
    LAYOUTS.map(async (layout) => {
      const devBrain = await openDevBrain({
        settingsStore: openElectronSettingsStore,
        path: path.join(root, layout),
        createIfMissing: false,
        workspace: {
          migrationsPath: path.join(REPO_ROOT, 'src/main/db/migrations'),
          cipher: devCipher,
          fetch: () => Promise.reject(new Error('No network in this script')),
        },
      });
      const info = devBrain.workspaces
        .listAll({ limit: 100 })
        .items.find((item) => path.join(item.path, 'db.sqlite') === files[layout]);
      if (!info) throw new Error(`${layout}: the copy's workspace isn't the one that would open`);
      const workspace = await devBrain.workspaces.open(info.id);
      const sqlite = (workspace as unknown as { sqliteClient: Sqlite }).sqliteClient;
      const reads = readsOf(workspace, sqlite);
      return { layout, devBrain, sqlite, reads, probe: intercept(sqlite, layout) };
    }),
  );
  for (const [at, [name]] of open[0].reads.entries()) {
    whole.set(name, emptyTimes());
    links.set(name, emptyTimes());
    for (const { layout, sqlite, reads, probe } of open) {
      probe.seen = new Map();
      const hash = createHash('sha1')
        .update(JSON.stringify(await reads[at][1]()))
        .digest('hex');
      keepPlans(sqlite, name, layout, probe);
      if ((hashes.get(name) ?? hash) !== hash) throw new Error(`${layout}: ${name} differs`);
      hashes.set(name, hash);
    }
  }
  for (let run = 0; run < ROUNDS * RUNS; run++) {
    for (const [at, [name]] of open[0].reads.entries()) {
      for (const turn of LAYOUTS.keys()) {
        const { layout, reads, probe } = open[(run + turn) % open.length];
        probe.linkMs = 0;
        const start = performance.now();
        await reads[at][1]();
        whole.get(name)![layout].push(performance.now() - start);
        links.get(name)![layout].push(probe.linkMs);
      }
    }
  }
  for (const { devBrain } of open) await devBrain.close();
  section('Reads, ms p50 / p95, the whole call', whole);
  section('Reads, ms p50 / p95, in statements over external_links', links);
}

const at = (minutes: number) => new Date(NOW - 10 * DAY + minutes * 60_000);

/** issues as a provider sends them, about a third of them sub-issues, some before their parent */
function issues(count: number): { projects: ExternalProject[]; tasks: ExternalTask[] } {
  const projects = Array.from(
    { length: 5 },
    (_, i): ExternalProject => ({
      externalId: `project-${i}`,
      url: `https://linear.app/acme/project/project-${i}`,
      title: `Project ${i}`,
      description: 'A project from the tracker.',
      status: ProjectStatus.ACTIVE,
      statusLabel: 'Started',
      startDate: null,
      dueDate: null,
      color: '#5e6ad2',
      completedAt: null,
      createdAt: at(0),
      updatedAt: at(0),
    }),
  );
  const tasks = Array.from({ length: count }, (_, i): ExternalTask => {
    // a parent up to 60 issues later, so in this page or the next
    const parent = i % 3 === 0 && i + 60 < count ? `issue-${i + 1 + ((i * 7) % 59)}` : null;
    return {
      externalId: `issue-${i}`,
      key: `NEW-${i}`,
      url: `https://linear.app/acme/issue/NEW-${i}`,
      title: `Issue ${i}: fix the thing in the module that does the work`,
      description: 'Open the app, click the button, and see the error.',
      status: TaskStatus.NOT_STARTED,
      priority: TaskPriority.MEDIUM,
      statusLabel: 'Todo',
      priorityLabel: 'Medium',
      startDate: null,
      dueDate: null,
      completedAt: null,
      createdAt: at(0),
      updatedAt: at(1),
      // one level: a parent is never itself a multiple of three
      parentExternalId: parent && Number(parent.slice(6)) % 3 !== 0 ? parent : null,
      parentKey: null,
      parentTitle: null,
      projectExternalId: `project-${i % 5}`,
      assignedToViewer: true,
      hidden: false,
    };
  });
  return { projects, tasks };
}

function meetings(count: number): ExternalEvent[] {
  return Array.from({ length: count }, (_, i): ExternalEvent => {
    const start = new Date(NOW + i * 3_600_000);
    return {
      externalId: `ada@example.com:event-${i}`,
      calendarId: 'ada@example.com',
      url: `https://www.google.com/calendar/event?eid=${i}`,
      title: `Event ${i}: planning with the team`,
      description: 'Agenda: status, blockers, next steps.',
      startAt: start,
      endAt: new Date(start.getTime() + 1_800_000),
      allDay: false,
      startDate: null,
      endDate: null,
      timeZone: 'UTC',
      location: null,
      recurrenceRule: null,
      recurringEventExternalId: null,
      originalStartAt: null,
      meetingUrl: null,
      color: null,
      status: EventStatus.CONFIRMED,
      response: null,
      kind: EventKind.DEFAULT,
      cancelled: false,
      createdAt: at(0),
      updatedAt: at(1),
    };
  });
}

const pagesOf = <T,>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

interface Copy {
  layout: Layout;
  sqlite: Sqlite;
  probe: Probe;
  writer: SyncWriter;
  reconciler: { planReconcile(source: ExternalSourceId, assigned: string[]): unknown };
}

async function measureSync(root: string, files: Record<Layout, string>) {
  const whole = new Map<string, Times>();
  const links = new Map<string, Times>();
  const outcomes = new Map<string, string>();
  const { projects, tasks } = issues(1_000);
  const newEvents = meetings(1_000);

  for (let round = 0; round <= ROUNDS; round++) {
    const open: Copy[] = [];
    for (const layout of LAYOUTS) {
      const file = path.join(root, `sync-${layout}.sqlite`);
      for (const suffix of ['', '-wal', '-shm']) await fs.rm(file + suffix, { force: true });
      await fs.copyFile(files[layout], file);
      const sqlite = new Database(file);
      sqlite.pragma('journal_mode = WAL');
      sqlite.pragma('foreign_keys = ON');
      const probe = intercept(sqlite, layout);
      const db = drizzle({ client: sqlite, casing: 'snake_case' });
      let clock = NOW;
      const writer = new SyncWriter(db, new SearchService(db, root), () => new Date(clock++));
      const reconciler = new TaskReconciler({
        db,
        writer,
      } as never) as unknown as Copy['reconciler'];
      open.push({ layout, sqlite, probe, writer, reconciler });
    }
    let turn = round;
    /** the same work on each copy, one after the other, a different one first each time */
    const step = (name: string, i: number, run: (copy: Copy) => unknown) => {
      turn++;
      for (const offset of LAYOUTS.keys()) {
        const copy = open[(turn + offset) % open.length];
        const { layout, sqlite, probe } = copy;
        if (round === 0) probe.seen = new Map();
        // each kind of work starts on an empty write-ahead log, as reading through one costs more
        if (i === 0) sqlite.pragma('wal_checkpoint(TRUNCATE)');
        probe.linkMs = 0;
        const start = performance.now();
        const result = run(copy);
        const ms = performance.now() - start;
        const { linkMs } = probe;
        const outcome = createHash('sha1').update(JSON.stringify(result)).digest('hex');
        const key = `${name} ${i}`;
        if ((outcomes.get(key) ?? outcome) !== outcome) {
          throw new Error(`${layout}: ${key} differs`);
        }
        outcomes.set(key, outcome);
        if (round === 0) {
          if (i === 1 || name.startsWith('A ')) keepPlans(sqlite, name, layout, probe);
          continue;
        }
        if (!whole.has(name)) {
          whole.set(name, emptyTimes());
          links.set(name, emptyTimes());
        }
        whole.get(name)![layout].push(ms);
        links.get(name)![layout].push(linkMs);
      }
    };

    const taskPages = pagesOf(tasks, PAGE_SIZE);
    const edited = (page: ExternalTask[]) =>
      page.map((task) => ({ ...task, title: `${task.title} (edited)`, updatedAt: at(2) }));
    taskPages.forEach((page, i) =>
      step('50 new tasks', i, ({ writer }) =>
        writer.applyTaskPage(TASKS, { tasks: page, projects, removedIds: [] }),
      ),
    );
    taskPages
      .slice(0, 10)
      .forEach((page, i) =>
        step('50 changed tasks', i, ({ writer }) =>
          writer.applyTaskPage(TASKS, { tasks: edited(page), projects: [], removedIds: [] }),
        ),
      );
    taskPages
      .slice(0, 10)
      .forEach((page, i) =>
        step('50 unchanged tasks', i, ({ writer }) =>
          writer.applyTaskPage(TASKS, { tasks: edited(page), projects: [], removedIds: [] }),
        ),
      );
    // the provider's open tasks: every one it has a link for
    const assignedOf = new Map(
      open.map(({ sqlite }) => [
        sqlite,
        sqlite
          .prepare(
            `SELECT external_id FROM external_links WHERE source_id = ? AND external_key IS NOT NULL`,
          )
          .pluck()
          .all(TASKS) as string[],
      ]),
    );
    step('A quiet reconcile: what to look up', 0, ({ reconciler, sqlite }) => {
      const plan = reconciler.planReconcile(TASKS, assignedOf.get(sqlite)!) as {
        projectIds: string[];
      };
      return { ...plan, projectIds: plan.projectIds.sort() };
    });
    step('A quiet reconcile: what it writes', 0, ({ writer }) =>
      writer.applyReconcile(
        TASKS,
        { tasks: [], projects: [], gone: [], goneProjects: [] },
        { settleBefore: new Date(NOW - 30 * DAY) },
      ),
    );
    taskPages.slice(10, 14).forEach((page, i) =>
      step('50 removed tasks', i, ({ writer }) =>
        writer.applyTaskPage(TASKS, {
          tasks: [],
          projects: [],
          removedIds: page.map((task) => task.externalId),
        }),
      ),
    );
    const eventPages = pagesOf(newEvents, EVENTS_PAGE_SIZE);
    const eventPage = (events: ExternalEvent[]) => ({
      calendarExternalId: 'ada@example.com',
      events,
      cancelledIds: [],
      skippedIds: [],
      fullPass: null,
    });
    eventPages.forEach((page, i) =>
      step('250 new events', i, ({ writer }) =>
        writer.applyEventPage(EVENTS, CALENDAR, eventPage(page)),
      ),
    );
    eventPages.forEach((page, i) =>
      step('250 changed events', i, ({ writer }) =>
        writer.applyEventPage(
          EVENTS,
          CALENDAR,
          eventPage(page.map((event) => ({ ...event, location: 'Room 1', updatedAt: at(2) }))),
        ),
      ),
    );
    // the seed's upcoming events are in no page of it, so they go
    step('A full pass that removes the events it did not list', 0, ({ writer }) =>
      writer.applyEventPage(EVENTS, CALENDAR, {
        ...eventPage([]),
        fullPass: { startedAt: new Date(NOW), from: new Date(NOW - 30 * DAY), last: true },
      }),
    );

    for (const { layout, sqlite } of open) {
      const mirror = sqlite
        .prepare(
          `SELECT l.external_id, l.state, t.title, t.parent_task_id IS NULL, t.archived_at IS NULL, e.title
           FROM external_links l
           LEFT JOIN tasks t ON t.id = ${layout === 'item_id' ? 'l.item_id' : 'l.task_id'}
           LEFT JOIN events e ON e.id = ${layout === 'item_id' ? 'l.item_id' : 'l.event_id'}
           ORDER BY l.external_id`,
        )
        .raw()
        .all();
      const hash = createHash('sha1').update(JSON.stringify(mirror)).digest('hex');
      if ((outcomes.get('mirror') ?? hash) !== hash)
        throw new Error(`${layout}: the mirror differs`);
      outcomes.set('mirror', hash);
      if (layout !== 'today') {
        const counts = sqlite
          .prepare(
            `SELECT (SELECT count(*) FROM items) - (SELECT count(*) FROM tasks) - (SELECT count(*) FROM projects)
              - (SELECT count(*) FROM notes) - (SELECT count(*) FROM events)`,
          )
          .pluck()
          .get();
        if (counts !== 0) throw new Error(`${layout}: ${String(counts)} items without a row`);
      }
      sqlite.close();
    }
  }
  section('Sync, ms p50 / p95, the whole page', whole);
  section('Sync, ms p50 / p95, in statements over external_links', links);
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-links-'));
  try {
    const base = path.join(root, 'today');
    await fs.cp(SOURCE, base, { recursive: true });
    const baseDb = await databaseIn(base);
    const seeded = new Database(baseDb);
    addSyncedData(seeded);
    const counts = seeded
      .prepare(
        `SELECT count(task_id) AS tasks, count(project_id) AS projects, count(event_id) AS events FROM external_links`,
      )
      .get();
    seeded.pragma('wal_checkpoint(TRUNCATE)');
    seeded.exec('VACUUM');
    seeded.pragma('wal_checkpoint(TRUNCATE)');
    seeded.close();
    output.links = counts;
    console.log('Links', counts);

    const files = { today: baseDb } as Record<Layout, string>;
    const sizes: Record<string, unknown> = {};
    for (const layout of LAYOUTS) {
      if (layout !== 'today') {
        await fs.cp(base, path.join(root, layout), { recursive: true });
        files[layout] = path.join(root, layout, path.relative(base, baseDb));
      }
      const sqlite = new Database(files[layout]);
      applyLayout(sqlite, layout);
      sqlite.pragma('wal_checkpoint(TRUNCATE)');
      sqlite.exec('VACUUM');
      sqlite.pragma('wal_checkpoint(TRUNCATE)');
      sizes[layout] = sqlite
        .prepare(
          `SELECT m.type, round(sum(s.pgsize) / 1e6, 3) AS mb FROM dbstat s
           JOIN sqlite_master m ON m.name = s.name WHERE m.tbl_name = 'external_links' GROUP BY m.type`,
        )
        .all();
      sqlite.close();
    }
    output.sizes = sizes;
    console.log('Rebuild ms', output.rebuildMs, 'sizes', JSON.stringify(sizes));
    await measureReads(root, files);
    await measureSync(root, files);
    output.plans = plans;
    if (JSON_OUT) await fs.writeFile(JSON_OUT, JSON.stringify(output, null, 1));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
