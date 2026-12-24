import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { runMigrations } from '@main/db/migrate';
import { WorkspaceMigrationError } from '@main/core/shared/errors';
import { migrationsWithExtra } from '../utils';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Migrates a database seeded at an older migration to the latest one through runMigrations, as
// Workspace.open does, and checks that table rebuilds keep every row, every relationship and every
// index and check constraint.

const MIGRATIONS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../db/migrations',
);

interface Journal {
  entries: { idx: number; tag: string }[];
}

let tmpDir: string;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devbrain-migrations-'));
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** a copy of the migrations folder that stops at (and includes) `lastIdx` */
function migrationsUpTo(lastIdx: number): string {
  const dir = path.join(tmpDir, `upto-${lastIdx}`);
  fs.cpSync(MIGRATIONS_PATH, dir, { recursive: true });
  const journalPath = path.join(dir, 'meta/_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as Journal;
  for (const entry of journal.entries.filter((e) => e.idx > lastIdx)) {
    fs.rmSync(path.join(dir, `${entry.tag}.sql`));
  }
  journal.entries = journal.entries.filter((e) => e.idx <= lastIdx);
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

function openDb() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  return { sqlite, db: drizzle({ client: sqlite, casing: 'snake_case' }) };
}

function seed(sqlite: Database.Database) {
  sqlite.exec(`
    INSERT INTO projects (id, title, due_date, status, completed_at) VALUES
      ('prj_a', 'Project A', 1000, 1, NULL),
      ('prj_b', 'Project B', 2000, 4, 3000);

    INSERT INTO events (id, title, start_at, end_at) VALUES ('evt_a', 'Event', 1000, 2000);

    INSERT INTO notes (id, title, file_path, project_id) VALUES
      ('nte_a', 'Project note', 'a.md', 'prj_a'),
      ('nte_b', 'Event note', 'b.md', NULL);
    UPDATE notes SET linked_event_id = 'evt_a' WHERE id = 'nte_b';

    INSERT INTO tasks (id, title, due_date, project_id, linked_note_id) VALUES
      ('tsk_a', 'Parent', 1000, 'prj_a', 'nte_a');
    INSERT INTO tasks (id, title, due_date, project_id, parent_task_id, linked_event_id) VALUES
      ('tsk_b', 'Child', 1000, 'prj_a', 'tsk_a', 'evt_a');
    INSERT INTO tasks (id, title, due_date, project_id, status, completed_at, archived_at) VALUES
      ('tsk_c', 'Done', 1000, 'prj_b', 3, 2000, 3000);

    INSERT INTO notes (id, title, file_path, linked_task_id) VALUES ('nte_c', 'Task note', 'c.md', 'tsk_a');
  `);
}

const TABLES = ['projects', 'tasks', 'notes', 'events'] as const;

function snapshot(sqlite: Database.Database) {
  return Object.fromEntries(
    TABLES.map((t) => [t, sqlite.prepare(`SELECT * FROM ${t} ORDER BY id`).all()]),
  );
}

function schemaObjects(sqlite: Database.Database, type: 'index' | 'trigger') {
  return (
    sqlite
      .prepare(
        `SELECT name, tbl_name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%'`,
      )
      .all(type) as { name: string; tbl_name: string }[]
  )
    .map((r) => `${r.tbl_name}.${r.name}`)
    .sort();
}

function checkConstraints(sqlite: Database.Database, table: string): string[] {
  const { sql } = sqlite
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table) as { sql: string };
  return [...sql.matchAll(/CONSTRAINT "(\w+)" CHECK/g)].map((m) => m[1]);
}

function columnNotNull(sqlite: Database.Database, table: string, column: string): boolean {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string;
    notnull: number;
  }[];
  return cols.find((c) => c.name === column)!.notnull === 1;
}

describe('migration 0016 — nullable due dates', () => {
  it('rebuilds tasks and projects without losing rows, links, indexes or checks', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(15) });
    seed(sqlite);

    const before = snapshot(sqlite);
    const indexesBefore = schemaObjects(sqlite, 'index');
    const triggersBefore = schemaObjects(sqlite, 'trigger');
    const checksBefore = {
      tasks: checkConstraints(sqlite, 'tasks'),
      projects: checkConstraints(sqlite, 'projects'),
    };
    expect(columnNotNull(sqlite, 'tasks', 'due_date')).toBe(true);
    expect(columnNotNull(sqlite, 'projects', 'due_date')).toBe(true);

    // stop at 0016 so the index comparison below covers this migration alone
    runMigrations(sqlite, db, migrationsUpTo(16));

    // every row, including every foreign key column, is unchanged
    expect(snapshot(sqlite)).toEqual(before);
    // the same indexes, plus the nulls-last due-date indexes this migration adds
    expect(schemaObjects(sqlite, 'index')).toEqual(
      [
        ...indexesBefore,
        'projects.idx_projects_due_date_nulls_last_id',
        'tasks.idx_tasks_due_date_nulls_last_id',
      ].sort(),
    );
    expect(schemaObjects(sqlite, 'trigger')).toEqual(triggersBefore);
    expect(checkConstraints(sqlite, 'tasks')).toEqual(checksBefore.tasks);
    expect(checkConstraints(sqlite, 'projects')).toEqual(checksBefore.projects);
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');

    expect(columnNotNull(sqlite, 'tasks', 'due_date')).toBe(false);
    expect(columnNotNull(sqlite, 'projects', 'due_date')).toBe(false);
    sqlite.close();
  });

  it('keeps foreign keys enforced and accepts null due dates afterwards', () => {
    const { sqlite, db } = openDb();
    runMigrations(sqlite, db, MIGRATIONS_PATH);
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);

    sqlite.exec(`INSERT INTO projects (id, title) VALUES ('prj_x', 'Undated')`);
    sqlite.exec(`INSERT INTO tasks (id, title, project_id) VALUES ('tsk_x', 'Undated', 'prj_x')`);
    expect(() =>
      sqlite.exec(`INSERT INTO tasks (id, title, project_id) VALUES ('tsk_y', 'Bad', 'prj_nope')`),
    ).toThrow(/FOREIGN KEY/);
    // the completed_at check survived the rebuild
    expect(() =>
      sqlite.exec(`INSERT INTO tasks (id, title, status) VALUES ('tsk_z', 'Bad', 3)`),
    ).toThrow(/CHECK/);
    sqlite.close();
  });
});

const INTEGRATION_TABLES = ['integrations', 'external_sources', 'external_links'] as const;

function tableNames(sqlite: Database.Database): string[] {
  return sqlite
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .pluck()
    .all() as string[];
}

describe('migration 0017 — integration tables', () => {
  it('applies to a fresh database', () => {
    const { sqlite, db } = openDb();
    runMigrations(sqlite, db, MIGRATIONS_PATH);

    expect(tableNames(sqlite)).toEqual(expect.arrayContaining([...INTEGRATION_TABLES]));
    expect(checkConstraints(sqlite, 'external_links')).toEqual(['one_entity']);
    expect(
      schemaObjects(sqlite, 'index').filter((i) => /^(integrations|external_)/.test(i)),
    ).toEqual([
      'external_links.external_links_eventId_unique',
      'external_links.external_links_projectId_unique',
      'external_links.external_links_taskId_unique',
      'external_links.idx_external_links_source_id_state',
      'external_links.uq_external_links_source_external_id',
      'external_sources.uq_external_sources_integration_type',
      'integrations.uq_integrations_provider_account',
    ]);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    sqlite.close();
  });

  it('applies to a database seeded at 0016 without touching existing rows', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(16) });
    seed(sqlite);
    // undated rows only exist from 0016 on
    sqlite.exec(`INSERT INTO tasks (id, title) VALUES ('tsk_undated', 'Undated')`);

    const before = snapshot(sqlite);
    const indexesBefore = schemaObjects(sqlite, 'index');
    for (const table of INTEGRATION_TABLES) expect(tableNames(sqlite)).not.toContain(table);

    // up to 0017 only: later migrations change existing rows on purpose (0019–0021 rebuild events)
    runMigrations(sqlite, db, migrationsUpTo(17));

    expect(snapshot(sqlite)).toEqual(before);
    // only the new tables' indexes were added
    const added = schemaObjects(sqlite, 'index').filter((i) => !indexesBefore.includes(i));
    expect(added.every((i) => /^(integrations|external_sources|external_links)\./.test(i))).toBe(
      true,
    );
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    // the new tables work against the seeded rows, foreign keys included
    sqlite.exec(`
      INSERT INTO integrations (id, provider, auth_type, account_id, account_label, credentials)
        VALUES ('int_a', 'linear', 'api_key', 'org:user', 'Ada', x'00');
      INSERT INTO external_sources (id, integration_id, source_type) VALUES ('src_a', 'int_a', 'tasks');
      INSERT INTO external_links
        (id, source_id, provider, task_id, external_id, external_url, external_updated_at, last_synced_at)
        VALUES ('xln_a', 'src_a', 'linear', 'tsk_a', 'issue-a', 'https://linear.app/a', 1000, 1000);
    `);
    sqlite.exec(`DELETE FROM integrations WHERE id = 'int_a'`);
    expect(sqlite.prepare(`SELECT source_id FROM external_links`).pluck().all()).toEqual([null]);
    sqlite.close();
  });
});

describe('migration 0018 — source retryAt', () => {
  it('adds a null retry_at to existing sources and keeps their sync state', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(17) });
    sqlite.exec(`
      INSERT INTO integrations (id, provider, auth_type, account_id, account_label, credentials)
        VALUES ('int_a', 'linear', 'api_key', 'org:user', 'Ada', x'00');
      INSERT INTO external_sources (id, integration_id, source_type, cursor, consecutive_failures)
        VALUES ('src_a', 'int_a', 'tasks', '{"mode":"incremental","updatedSince":"2026-10-01T00:00:00.000Z"}', 2);
    `);

    runMigrations(sqlite, db, MIGRATIONS_PATH);

    expect(
      sqlite
        .prepare(`SELECT id, cursor, consecutive_failures, retry_at FROM external_sources`)
        .all(),
    ).toEqual([
      {
        id: 'src_a',
        cursor: '{"mode":"incremental","updatedSince":"2026-10-01T00:00:00.000Z"}',
        consecutive_failures: 2,
        retry_at: null,
      },
    ]);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    sqlite.close();
  });
});

describe('migrations 0019–0021 — event exceptions', () => {
  it('adds the table, keyed by source, series and original start, going with its source', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(18) });
    sqlite.exec(`
      INSERT INTO integrations (id, provider, auth_type, account_id, account_label, credentials)
        VALUES ('int_a', 'google_calendar', 'oauth', 'ada@example.com', 'ada@example.com', x'00');
      INSERT INTO external_sources (id, integration_id, source_type) VALUES ('src_a', 'int_a', 'events');
    `);

    runMigrations(sqlite, db, MIGRATIONS_PATH);

    const insert = sqlite.prepare(
      `INSERT INTO external_event_exceptions (source_id, calendar_id, series_external_id, original_start_at)
        VALUES ('src_a', 'cal', 'cal:series', ?)`,
    );
    // an original start as the latest migration stores it (0044–0049)
    insert.run('1970-01-01T00:00:01.000Z');
    insert.run('1970-01-01T00:00:02.000Z');
    expect(() => insert.run('1970-01-01T00:00:01.000Z')).toThrow(/UNIQUE/);
    sqlite.exec(`DELETE FROM external_sources WHERE id = 'src_a'`);
    expect(sqlite.prepare(`SELECT count(*) FROM external_event_exceptions`).pluck().get()).toBe(0);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    sqlite.close();
  });
});

describe('migrations 0019–0021 — calendars and the event model', () => {
  function migrated(seedEvents: string) {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(18) });
    sqlite.exec(seedEvents);
    // stops before 0030–0032, whose checks rows from before them don't meet
    runMigrations(sqlite, db, migrationsUpTo(29));
    return sqlite;
  }

  it('seeds the default calendar and moves every event into it, keeping each row', () => {
    const sqlite = migrated(`
      INSERT INTO events (id, title, start_at, end_at, reccurrence_rule, color, created_at)
        VALUES ('evt_a', 'Standup', 1000, 2000, 'RRULE:FREQ=DAILY', '#fff', 5000);
    `);

    expect(
      sqlite.prepare(`SELECT id, name, source_id, selected, visible FROM calendars`).all(),
    ).toEqual([{ id: 'cal_default', name: 'DevBrain', source_id: null, selected: 1, visible: 1 }]);
    expect(
      sqlite
        .prepare(
          `SELECT id, calendar_id, title, start_at, end_at, all_day, start_date, end_date,
             recurrence_rule, status, kind, color, created_at FROM events`,
        )
        .all(),
    ).toEqual([
      {
        id: 'evt_a',
        calendar_id: 'cal_default',
        title: 'Standup',
        start_at: 1000,
        end_at: 2000,
        all_day: 0,
        start_date: null,
        end_date: null,
        recurrence_rule: 'RRULE:FREQ=DAILY',
        status: 'confirmed',
        kind: 'default',
        color: '#fff',
        created_at: 5000,
      },
    ]);
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    sqlite.close();
  });

  it('gives an all-day event its dates and moves its instants to their local midnights', () => {
    // as the seed script stores them: local midnight to 23:59 the same day, and a two-day event
    // ending exactly at midnight
    const day = new Date(2026, 9, 14).getTime();
    const sqlite = migrated(`
      INSERT INTO events (id, title, start_at, end_at, all_day) VALUES
        ('evt_one', 'Offsite', ${day}, ${day + 24 * 3600 * 1000 - 60 * 1000}, 1),
        ('evt_two', 'Conference', ${day}, ${new Date(2026, 9, 16).getTime()}, 1);
    `);

    expect(
      sqlite
        .prepare(`SELECT id, start_date, end_date, start_at, end_at FROM events ORDER BY id`)
        .all(),
    ).toEqual([
      {
        id: 'evt_one',
        start_date: '2026-10-14',
        end_date: '2026-10-15',
        start_at: day,
        end_at: new Date(2026, 9, 15).getTime(),
      },
      {
        id: 'evt_two',
        start_date: '2026-10-14',
        end_date: '2026-10-16',
        start_at: day,
        end_at: new Date(2026, 9, 16).getTime(),
      },
    ]);
    sqlite.close();
  });

  it("enforces the all-day dates and an occurrence's original start", () => {
    const sqlite = migrated('');
    expect(() =>
      sqlite.exec(
        `INSERT INTO events (id, title, start_at, end_at, all_day) VALUES ('evt_x', 'x', 0, 1, 1)`,
      ),
    ).toThrow(/all_day_dates/);
    expect(() =>
      sqlite.exec(
        `INSERT INTO events (id, title, start_at, end_at, start_date, end_date) VALUES ('evt_x', 'x', 0, 1, '2026-10-14', '2026-10-15')`,
      ),
    ).toThrow(/all_day_dates/);
    sqlite.exec(
      `INSERT INTO events (id, title, start_at, end_at) VALUES ('evt_series', 's', 0, 1)`,
    );
    expect(() =>
      sqlite.exec(
        `INSERT INTO events (id, title, start_at, end_at, series_id) VALUES ('evt_x', 'x', 0, 1, 'evt_series')`,
      ),
    ).toThrow(/series_original_start/);
    sqlite.close();
  });
});

// a migration that fails partway: the first statement succeeds, the second does not
const BROKEN_SQL = `CREATE TABLE rolled_back (id text);--> statement-breakpoint
INSERT INTO no_such_table VALUES (1);`;
// a migration that succeeds but leaves a task pointing at a project that does not exist, which only
// the foreign key check after the commit can catch (foreign keys are off while migrating)
const DANGLING_SQL = `INSERT INTO tasks (id, title, project_id) VALUES ('tsk_dangling', 'Dangling', 'prj_missing');`;

describe('migration 0022 — full parent_task_id index', () => {
  it('indexes parent_task_id over archived rows too, without touching existing rows', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(21) });
    seed(sqlite);
    const before = snapshot(sqlite);

    // stops at 0022, so a later migration's new columns aren't in the rows compared
    runMigrations(sqlite, db, migrationsUpTo(22));

    expect(snapshot(sqlite)).toEqual(before);
    const index = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`)
      .pluck()
      .get('idx_tasks_parent_task_id') as string;
    expect(index).toMatch(/\(`parent_task_id`\)$/);
    sqlite.close();
  });
});

describe('migration 0023 — full project and linked event indexes', () => {
  it('indexes the columns over archived rows too, without touching existing rows', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(22) });
    seed(sqlite);
    const before = snapshot(sqlite);

    // stops at 0023, so a later migration's new columns aren't in the rows compared
    runMigrations(sqlite, db, migrationsUpTo(23));

    expect(snapshot(sqlite)).toEqual(before);
    // a lookup with no archived filter, as a disconnect's and a foreign key's are, uses them
    const plan = (query: string) =>
      (sqlite.prepare(`EXPLAIN QUERY PLAN ${query}`).all('x') as { detail: string }[])
        .map((row) => row.detail)
        .join(' | ');
    expect(plan('SELECT id FROM tasks WHERE linked_event_id = ?')).toContain(
      'idx_tasks_linked_event_id_all',
    );
    expect(plan('SELECT id FROM tasks WHERE project_id = ?')).toContain('idx_tasks_project_id_all');
    expect(plan('SELECT id FROM notes WHERE project_id = ?')).toContain('idx_notes_project_id_all');
    sqlite.close();
  });
});

describe('migration 0025 — viewed_at', () => {
  it('adds a null viewed_at to every existing row, keeping the rest, and indexes it', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(24) });
    seed(sqlite);
    const before = snapshot(sqlite);

    runMigrations(sqlite, db, migrationsUpTo(25));

    const notViewed = (rows: unknown[]) =>
      rows.map((row) => ({ ...(row as object), viewed_at: null }));
    expect(snapshot(sqlite)).toEqual(
      Object.fromEntries(TABLES.map((t) => [t, notViewed(before[t])])),
    );
    for (const table of TABLES) {
      expect(schemaObjects(sqlite, 'index')).toContain(`${table}.idx_${table}_viewed_at_id`);
    }
    sqlite.close();
  });
});

describe("migration 0027 — Linear's no priority", () => {
  it('moves the synced Linear tasks with no priority from Low to none, leaving the rest', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(26) });
    sqlite.exec(`
      INSERT INTO tasks (id, title, priority) VALUES
        ('tsk_none', 'No priority in Linear', 1),
        ('tsk_low', 'Low in Linear', 1),
        ('tsk_detached', 'Detached, no priority in Linear', 1),
        ('tsk_local', 'Local', 1),
        ('tsk_high', 'Changed since, high', 3);
    `);
    const link = (task: string, state: string, priorityLabel: string) =>
      `INSERT INTO external_links (id, provider, task_id, external_id, external_url,
         external_updated_at, state, metadata, last_synced_at)
       VALUES ('lnk_${task}', 'linear', '${task}', '${task}', 'https://linear.app/${task}', 1000,
         '${state}', '${JSON.stringify({ priorityLabel })}', 1000);`;
    sqlite.exec(`
      ${link('tsk_none', 'synced', 'No priority')}
      ${link('tsk_low', 'synced', 'Low')}
      ${link('tsk_detached', 'detached', 'No priority')}
      ${link('tsk_high', 'synced', 'No priority')}
    `);

    runMigrations(sqlite, db, migrationsUpTo(27));

    expect(sqlite.prepare(`SELECT id, priority FROM tasks ORDER BY id`).all()).toEqual([
      { id: 'tsk_detached', priority: 1 },
      { id: 'tsk_high', priority: 3 },
      { id: 'tsk_local', priority: 1 },
      { id: 'tsk_low', priority: 1 },
      { id: 'tsk_none', priority: 0 },
    ]);
    sqlite.close();
  });
});

describe('migration 0028 — task keys in the search index', () => {
  it('keeps every entry, note bodies included, and gives each linked task its key', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(27) });
    sqlite.exec(`
      INSERT INTO tasks (id, title) VALUES
        ('tsk_synced', 'Synced'), ('tsk_detached', 'Detached'), ('tsk_local', 'Local');
      INSERT INTO external_links (id, provider, task_id, external_id, external_key, external_url,
          external_updated_at, state, last_synced_at) VALUES
        ('lnk_s', 'linear', 'tsk_synced', 'issue-s', 'ENG-123', 'https://linear.app/s', 1000,
          'synced', 1000),
        ('lnk_d', 'linear', 'tsk_detached', 'issue-d', 'OPS-7', 'https://linear.app/d', 1000,
          'detached', 1000);
      INSERT INTO search_index (title, body, entity_id, entity_type) VALUES
        ('Synced', 'Synced body', 'tsk_synced', 'task'),
        ('Detached', '', 'tsk_detached', 'task'),
        ('Local', 'Local body', 'tsk_local', 'task'),
        ('A note', 'Read from its file', 'nte_a', 'note');
    `);

    runMigrations(sqlite, db, migrationsUpTo(28));

    expect(
      sqlite
        .prepare(`SELECT entity_id, entity_type, title, body, key FROM search_index ORDER BY 1`)
        .all(),
    ).toEqual([
      {
        entity_id: 'nte_a',
        entity_type: 'note',
        title: 'A note',
        body: 'Read from its file',
        key: '',
      },
      { entity_id: 'tsk_detached', entity_type: 'task', title: 'Detached', body: '', key: 'OPS-7' },
      { entity_id: 'tsk_local', entity_type: 'task', title: 'Local', body: 'Local body', key: '' },
      {
        entity_id: 'tsk_synced',
        entity_type: 'task',
        title: 'Synced',
        body: 'Synced body',
        key: 'ENG-123',
      },
    ]);
    // the rebuilt table is searchable, by a key and by a prefix of one
    const match = (query: string) =>
      sqlite
        .prepare(`SELECT entity_id FROM search_index WHERE search_index MATCH ? ORDER BY 1`)
        .all(query);
    expect(match('"ENG-12"*')).toEqual([{ entity_id: 'tsk_synced' }]);
    expect(match('"file"*')).toEqual([{ entity_id: 'nte_a' }]);
    sqlite.close();
  });
});

// What the app writes since 0030–0032, on rows seeded before them: each one-off's original start,
// and each link's start. Nothing migrates older rows (DevBrain is unreleased: a development
// workspace is seeded again), so a test of a later migration that seeds earlier fills them in.
function giveStarts(sqlite: Database.Database) {
  sqlite.exec(`
    UPDATE events SET original_start_at = start_at WHERE recurrence_rule IS NULL AND original_start_at IS NULL;
    UPDATE notes SET linked_event_original_start = (SELECT original_start_at FROM events WHERE id = linked_event_id)
      WHERE linked_event_id IS NOT NULL;
    UPDATE tasks SET linked_event_original_start = (SELECT original_start_at FROM events WHERE id = linked_event_id)
      WHERE linked_event_id IS NOT NULL;
  `);
}

describe('migrations 0030–0032 — event instances and links', () => {
  it('keeps every row that has its starts, and adds the constraints and indexes', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(29) });
    seed(sqlite);
    runMigrations(sqlite, db, migrationsUpTo(30));
    giveStarts(sqlite);
    const before = snapshot(sqlite);

    runMigrations(sqlite, db, migrationsUpTo(32));

    expect(snapshot(sqlite)).toEqual(before);
    // the indexes and checks, the rebuilt tasks table's expression index among them
    const indexes = schemaObjects(sqlite, 'index');
    expect(indexes).toEqual(
      expect.arrayContaining([
        'notes.uq_notes_linked_event_ref',
        'notes.notes_linkedTaskId_unique',
        'tasks.idx_tasks_linked_event_ref',
        'tasks.idx_tasks_due_date_nulls_last_id',
      ]),
    );
    expect(indexes).not.toContain('notes.notes_linkedEventId_unique');
    const nullsLast = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE name = 'idx_tasks_due_date_nulls_last_id'`)
      .get() as { sql: string };
    expect(nullsLast.sql).toContain('("due_date" IS NULL)');
    expect(checkConstraints(sqlite, 'notes')).toEqual(['one_link', 'linked_event_original_start']);
    expect(checkConstraints(sqlite, 'tasks')).toEqual([
      'one_link',
      'linked_event_original_start',
      'completed_at_consistency',
    ]);
    expect(checkConstraints(sqlite, 'events')).toEqual([
      'all_day_dates',
      'series_original_start',
      'instance_start',
    ]);
    // a link without its start, and a one-off without its own, are refused
    expect(() =>
      sqlite.exec(`UPDATE tasks SET linked_event_original_start = NULL WHERE id = 'tsk_b'`),
    ).toThrow(/linked_event_original_start/);
    expect(() =>
      sqlite.exec(`UPDATE events SET original_start_at = NULL WHERE id = 'evt_a'`),
    ).toThrow(/instance_start/);
    sqlite.close();
  });

  it('refuses a database whose links have no start, leaving it as it was', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(29) });
    seed(sqlite);
    const before = snapshot(sqlite);

    expect(() => runMigrations(sqlite, db, MIGRATIONS_PATH)).toThrow(WorkspaceMigrationError);
    expect(snapshot(sqlite)).toEqual(before);
    sqlite.close();
  });
});

describe('migrations 0033–0035 — mentioned_in_id and mentions of an occurrence', () => {
  it('carries each source into mentioned_in_id, adds occurrence_mentions, and marks the index unbuilt', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(32) });
    sqlite.exec(`
      INSERT INTO mentions (source_id, target_id) VALUES
        ('nte_a', 'evt_series'), ('nte_a', 'tsk_a'), ('tsk_b', 'evt_row');
      INSERT INTO index_builds (name, built_at) VALUES ('mentions', 1000), ('search', 1000);
    `);

    runMigrations(sqlite, db, migrationsUpTo(35));

    expect(
      sqlite.prepare('SELECT * FROM mentions ORDER BY mentioned_in_id, target_id').all(),
    ).toEqual([
      { mentioned_in_id: 'nte_a', target_id: 'evt_series' },
      { mentioned_in_id: 'nte_a', target_id: 'tsk_a' },
      { mentioned_in_id: 'tsk_b', target_id: 'evt_row' },
    ]);
    // the key is on the new column, and nothing else is left of the old one
    expect(() =>
      sqlite.exec(`INSERT INTO mentions (mentioned_in_id, target_id) VALUES ('nte_a', 'tsk_a')`),
    ).toThrow(/UNIQUE/);
    expect(() => sqlite.exec(`INSERT INTO mentions (target_id) VALUES ('tsk_a')`)).toThrow(
      /NOT NULL/,
    );
    expect(sqlite.prepare(`SELECT name FROM pragma_table_info('mentions')`).pluck().all()).toEqual([
      'mentioned_in_id',
      'target_id',
    ]);
    expect(
      sqlite
        .prepare(`SELECT name FROM sqlite_master WHERE tbl_name = 'mentions' AND type = 'index'`)
        .pluck()
        .all(),
    ).toContain('idx_mentions_target_id');
    // rebuilt from the text when the workspace opens, so a link to an override's row is stored as
    // its occurrence; search's index is untouched
    expect(sqlite.prepare('SELECT name FROM index_builds').pluck().all()).toEqual(['search']);
    // a source may mention an occurrence once
    const insert = `INSERT INTO occurrence_mentions (mentioned_in_id, event_id, original_start) VALUES
      ('nte_a', 'evt_series', 1781620200000)`;
    sqlite.exec(insert);
    expect(() => sqlite.exec(insert)).toThrow(/UNIQUE/);
    expect(() =>
      sqlite.exec(
        `INSERT INTO occurrence_mentions (mentioned_in_id, event_id) VALUES ('nte_a', 'evt_x')`,
      ),
    ).toThrow(/NOT NULL/);
    sqlite.close();
  });
});

describe('migrations 0036–0038 — series_external_id', () => {
  it('carries each parked cancellation into series_external_id, keyed by it, without the old column', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(35) });
    sqlite.exec(`
      INSERT INTO integrations (id, provider, auth_type, account_id, account_label, credentials)
        VALUES ('int_a', 'google_calendar', 'oauth', 'ada@example.com', 'ada@example.com', x'00');
      INSERT INTO external_sources (id, integration_id, source_type) VALUES ('src_a', 'int_a', 'events');
      INSERT INTO external_event_exceptions (source_id, calendar_id, master_external_id, original_start_at)
        VALUES ('src_a', 'cal', 'cal:series', 1000), ('src_a', 'cal', 'cal:series', 2000),
          ('src_a', 'cal', 'cal:other', 1000);
    `);

    runMigrations(sqlite, db, migrationsUpTo(38));

    expect(
      sqlite
        .prepare(
          'SELECT * FROM external_event_exceptions ORDER BY series_external_id, original_start_at',
        )
        .all(),
    ).toEqual([
      {
        source_id: 'src_a',
        calendar_id: 'cal',
        series_external_id: 'cal:other',
        original_start_at: 1000,
      },
      {
        source_id: 'src_a',
        calendar_id: 'cal',
        series_external_id: 'cal:series',
        original_start_at: 1000,
      },
      {
        source_id: 'src_a',
        calendar_id: 'cal',
        series_external_id: 'cal:series',
        original_start_at: 2000,
      },
    ]);
    expect(() =>
      sqlite.exec(`INSERT INTO external_event_exceptions (source_id, calendar_id, series_external_id, original_start_at)
        VALUES ('src_a', 'cal', 'cal:series', 1000)`),
    ).toThrow(/UNIQUE/);
    expect(() =>
      sqlite.exec(`INSERT INTO external_event_exceptions (source_id, calendar_id, original_start_at)
        VALUES ('src_a', 'cal', 3000)`),
    ).toThrow(/NOT NULL/);
    sqlite.exec(`DELETE FROM external_sources WHERE id = 'src_a'`);
    expect(sqlite.prepare('SELECT count(*) FROM external_event_exceptions').pluck().get()).toBe(0);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    sqlite.close();
  });
});

describe('migration 0039 — time blocks', () => {
  it('adds the table to a database seeded at 0038, touching no existing row', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(29) });
    seed(sqlite);
    runMigrations(sqlite, db, migrationsUpTo(30));
    giveStarts(sqlite);
    runMigrations(sqlite, db, migrationsUpTo(38));
    const before = snapshot(sqlite);

    runMigrations(sqlite, db, migrationsUpTo(39));

    expect(snapshot(sqlite)).toEqual(before);
    expect(sqlite.prepare('SELECT * FROM time_blocks').all()).toEqual([]);
    expect(schemaObjects(sqlite, 'index')).toEqual(
      expect.arrayContaining([
        'time_blocks.idx_time_blocks_start_at_id',
        'time_blocks.idx_time_blocks_task_id_start_at',
      ]),
    );
    expect(checkConstraints(sqlite, 'time_blocks')).toEqual(['time_block_end_after_start']);
    sqlite.close();
  });

  it('ties a block to its task: an end after its start, and gone when the task is deleted', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(29) });
    seed(sqlite);
    runMigrations(sqlite, db, migrationsUpTo(30));
    giveStarts(sqlite);
    runMigrations(sqlite, db, MIGRATIONS_PATH);
    const insert = sqlite.prepare(
      'INSERT INTO time_blocks (id, task_id, start_at, end_at) VALUES (?, ?, ?, ?)',
    );

    insert.run('tbk_parent', 'tsk_a', 1000, 2000);
    insert.run('tbk_child', 'tsk_b', 1000, 2000);
    insert.run('tbk_other', 'tsk_c', 1000, 2000);
    expect(() => insert.run('tbk_backwards', 'tsk_a', 2000, 1000)).toThrow(/CHECK/);
    expect(() => insert.run('tbk_empty', 'tsk_a', 1000, 1000)).toThrow(/CHECK/);
    expect(() => insert.run('tbk_orphan', 'tsk_missing', 1000, 2000)).toThrow(/FOREIGN KEY/);

    // the parent takes its subtask along, and both take their blocks
    sqlite.prepare(`DELETE FROM tasks WHERE id = 'tsk_a'`).run();

    expect(sqlite.prepare('SELECT id FROM time_blocks').all()).toEqual([{ id: 'tbk_other' }]);
    sqlite.close();
  });
});

describe('migrations 0040–0043 — start and due dates as days', () => {
  // The integer dates were the local midnights of the chosen days, written in the zone the app ran
  // in; 0041 reads each in the zone it runs in. Tokyo is ahead of UTC, so a day read in UTC instead
  // would be the one before.
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'Asia/Tokyo';
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  const midnight = (year: number, month: number, day: number) =>
    new Date(year, month - 1, day).getTime();

  function seededAt39() {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(29) });
    seed(sqlite);
    runMigrations(sqlite, db, migrationsUpTo(30));
    giveStarts(sqlite);
    runMigrations(sqlite, db, migrationsUpTo(39));
    const set = sqlite.prepare(`UPDATE tasks SET start_date = ?, due_date = ? WHERE id = ?`);
    set.run(midnight(2026, 11, 2), midnight(2026, 11, 20), 'tsk_a');
    // a synced task's start was the instant its issue was started, not a midnight
    set.run(new Date(2026, 10, 3, 23, 30).getTime(), null, 'tsk_b');
    set.run(null, midnight(2027, 1, 1), 'tsk_c');
    sqlite
      .prepare(`UPDATE projects SET start_date = ?, due_date = ? WHERE id = ?`)
      .run(midnight(2026, 10, 1), midnight(2026, 12, 31), 'prj_a');
    sqlite.prepare(`UPDATE projects SET due_date = NULL WHERE id = 'prj_b'`).run();
    return { sqlite, db };
  }

  it('turns each date into the day it was set to, keeping every other column', () => {
    const { sqlite, db } = seededAt39();
    const withoutDates = (rows: Record<string, unknown>[]) =>
      rows.map((row) => {
        const rest = { ...row };
        delete rest.start_date;
        delete rest.due_date;
        return rest;
      });
    const before = snapshot(sqlite);

    runMigrations(sqlite, db, migrationsUpTo(43));

    const after = snapshot(sqlite);
    for (const table of TABLES) {
      expect(withoutDates(after[table] as Record<string, unknown>[])).toEqual(
        withoutDates(before[table] as Record<string, unknown>[]),
      );
    }
    const dates = (table: 'tasks' | 'projects') =>
      sqlite.prepare(`SELECT id, start_date, due_date FROM ${table} ORDER BY id`).all();
    expect(dates('tasks')).toEqual([
      { id: 'tsk_a', start_date: '2026-11-02', due_date: '2026-11-20' },
      { id: 'tsk_b', start_date: '2026-11-03', due_date: null },
      { id: 'tsk_c', start_date: null, due_date: '2027-01-01' },
    ]);
    expect(dates('projects')).toEqual([
      { id: 'prj_a', start_date: '2026-10-01', due_date: '2026-12-31' },
      { id: 'prj_b', start_date: null, due_date: null },
    ]);
    sqlite.close();
  });

  it('leaves text columns under the old names, indexed as before, and no temporary ones', () => {
    const { sqlite, db } = seededAt39();
    runMigrations(sqlite, db, migrationsUpTo(43));

    for (const table of ['tasks', 'projects']) {
      const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
        name: string;
        type: string;
      }[];
      const typeOf = (name: string) => columns.find((c) => c.name === name)?.type;
      expect(typeOf('start_date')).toBe('TEXT');
      expect(typeOf('due_date')).toBe('TEXT');
      expect(columns.map((c) => c.name)).not.toContain('start_day');
      expect(columns.map((c) => c.name)).not.toContain('due_day');
    }
    expect(schemaObjects(sqlite, 'index')).toEqual(
      expect.arrayContaining([
        'tasks.idx_tasks_status_due_date',
        'tasks.idx_tasks_due_date_id',
        'tasks.idx_tasks_due_date_nulls_last_id',
        'projects.idx_projects_status_due_date',
        'projects.idx_projects_due_date_id',
        'projects.idx_projects_due_date_nulls_last_id',
      ]),
    );
    const nullsLast = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE name = 'idx_tasks_due_date_nulls_last_id'`)
      .pluck()
      .get() as string;
    expect(nullsLast).toContain('("due_date" IS NULL)');
    // the keyset sort's index serves the ascending due-date order, undated rows last
    const plan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN SELECT id FROM tasks WHERE archived_at IS NULL
          ORDER BY (due_date IS NULL), due_date, id`,
      )
      .all() as { detail: string }[];
    expect(plan.map((row) => row.detail).join('\n')).toContain('idx_tasks_due_date_nulls_last_id');
    expect(checkConstraints(sqlite, 'tasks')).toEqual([
      'one_link',
      'linked_event_original_start',
      'completed_at_consistency',
    ]);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    sqlite.close();
  });
});

describe('migrations 0044–0049 — original starts as text, all-day ones as days', () => {
  // An all-day event's original start was its day's local midnight, written in the zone the app
  // ran in; 0045 reads each in the zone it runs in. Tokyo is ahead of UTC, so a day read in UTC
  // instead would be the one before.
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'Asia/Tokyo';
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  const midnight = (month: number, day: number) => new Date(2026, month - 1, day).getTime();
  const nine = (month: number, day: number) => new Date(2026, month - 1, day, 9).getTime();
  // a timed start as 0045 writes it: what toISOString writes for the same ms
  const iso = (ms: number) => new Date(ms).toISOString();

  // at 0043: an all-day series with an override, a cancellation, links and mentions; an all-day
  // one-off; a timed series with the same; parked cancellations of a mirrored all-day series and of
  // series not mirrored yet; and copies of one day written an hour apart (in two zones)
  function seededAt43() {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(43) });
    const event = sqlite.prepare(
      `INSERT INTO events (id, title, start_at, end_at, all_day, start_date, end_date, recurrence_rule, series_id, original_start_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const day = (month: number, d: number) =>
      `2026-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    event.run(
      'evt_allday',
      'Offsite days',
      midnight(6, 1),
      midnight(6, 2),
      1,
      day(6, 1),
      day(6, 2),
      'RRULE:FREQ=DAILY',
      null,
      null,
    );
    event.run(
      'evt_allday_o',
      'Renamed',
      midnight(6, 5),
      midnight(6, 6),
      1,
      day(6, 5),
      day(6, 6),
      null,
      'evt_allday',
      midnight(6, 5),
    );
    event.run(
      'evt_oneoff',
      'Holiday',
      midnight(6, 10),
      midnight(6, 11),
      1,
      day(6, 10),
      day(6, 11),
      null,
      null,
      midnight(6, 10),
    );
    event.run(
      'evt_timed',
      'Standup',
      nine(6, 1),
      nine(6, 1) + 900_000,
      0,
      null,
      null,
      'RRULE:FREQ=DAILY',
      null,
      null,
    );
    event.run(
      'evt_timed_o',
      'Standup, moved',
      nine(6, 4) + 3_600_000,
      nine(6, 4) + 4_500_000,
      0,
      null,
      null,
      null,
      'evt_timed',
      nine(6, 4) + 123,
    );
    // a timed one-off at a local midnight: still an instant
    event.run(
      'evt_midnight',
      'Launch',
      midnight(6, 12),
      midnight(6, 12) + 3_600_000,
      0,
      null,
      null,
      null,
      null,
      midnight(6, 12),
    );
    sqlite.exec(`
      INSERT INTO event_exceptions (series_id, original_start_at) VALUES
        ('evt_allday', ${midnight(6, 3)}), ('evt_allday', ${midnight(6, 3) + 3_600_000}),
        ('evt_timed', ${nine(6, 2)});
      INSERT INTO notes (id, title, file_path, linked_event_id, linked_event_original_start) VALUES
        ('nte_allday', 'June 2', 'a.md', 'evt_allday', ${midnight(6, 2)}),
        ('nte_allday2', 'June 2 again', 'a2.md', 'evt_allday', ${midnight(6, 2) + 3_600_000}),
        ('nte_oneoff', 'Holiday', 'b.md', 'evt_oneoff', ${midnight(6, 10)}),
        ('nte_timed', 'Standup', 'c.md', 'evt_timed', ${nine(6, 3)}),
        ('nte_midnight', 'Launch', 'd.md', 'evt_midnight', ${midnight(6, 12)});
      INSERT INTO tasks (id, title, linked_event_id, linked_event_original_start) VALUES
        ('tsk_allday', 'Book a room', 'evt_allday', ${midnight(6, 5)}),
        ('tsk_override', 'On the row', 'evt_allday_o', ${midnight(6, 5)}),
        ('tsk_timed', 'Agenda', 'evt_timed', ${nine(6, 4) + 123});
      INSERT INTO occurrence_mentions (mentioned_in_id, event_id, original_start) VALUES
        ('nte_timed', 'evt_allday', ${midnight(6, 4)}),
        ('nte_timed', 'evt_allday', ${midnight(6, 4) + 3_600_000}),
        ('nte_allday', 'evt_timed', ${nine(6, 3)}),
        ('nte_allday', 'evt_gone', ${midnight(6, 4)});
      INSERT INTO integrations (id, provider, auth_type, account_id, account_label, credentials)
        VALUES ('int_a', 'google_calendar', 'oauth', 'ada@example.com', 'ada@example.com', x'00');
      INSERT INTO external_sources (id, integration_id, source_type) VALUES ('src_a', 'int_a', 'events');
      INSERT INTO external_links (id, source_id, provider, event_id, external_id, external_url, external_updated_at, last_synced_at)
        VALUES ('lnk_a', 'src_a', 'google_calendar', 'evt_allday', 'cal:allday', '', 0, 0);
      INSERT INTO external_event_exceptions (source_id, calendar_id, series_external_id, original_start_at) VALUES
        ('src_a', 'cal', 'cal:allday', ${midnight(6, 6)}),
        ('src_a', 'cal', 'cal:unknown', ${midnight(6, 7)}),
        ('src_a', 'cal', 'cal:unknown', ${nine(6, 7)});
    `);
    return { sqlite, db };
  }

  const rows = (sqlite: Database.Database, query: string) => sqlite.prepare(query).all();
  const columnType = (sqlite: Database.Database, table: string, column: string) =>
    (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string }[]).find(
      (c) => c.name === column,
    )?.type;

  it('stores each all-day original start as its day, and each timed one as its instant in ISO form', () => {
    const { sqlite, db } = seededAt43();
    const before = snapshot(sqlite);
    const withoutStarts = (list: Record<string, unknown>[]) =>
      list.map((row) => {
        const rest = { ...row };
        delete rest.original_start_at;
        delete rest.linked_event_original_start;
        return rest;
      });

    // to 0049: 0052 clears an all-day event's instants
    runMigrations(sqlite, db, migrationsUpTo(49));

    // every row kept, and every other column as it was
    const after = snapshot(sqlite);
    for (const table of TABLES) {
      expect(withoutStarts(after[table] as Record<string, unknown>[])).toEqual(
        withoutStarts(before[table] as Record<string, unknown>[]),
      );
    }
    for (const [table, column] of [
      ['events', 'original_start_at'],
      ['event_exceptions', 'original_start_at'],
      ['external_event_exceptions', 'original_start_at'],
      ['occurrence_mentions', 'original_start'],
      ['notes', 'linked_event_original_start'],
      ['tasks', 'linked_event_original_start'],
    ]) {
      expect(columnType(sqlite, table, column)).toBe('TEXT');
    }
    expect(rows(sqlite, 'SELECT id, original_start_at FROM events ORDER BY id')).toEqual([
      { id: 'evt_allday', original_start_at: null },
      { id: 'evt_allday_o', original_start_at: '2026-06-05' },
      { id: 'evt_midnight', original_start_at: iso(midnight(6, 12)) },
      { id: 'evt_oneoff', original_start_at: '2026-06-10' },
      { id: 'evt_timed', original_start_at: null },
      { id: 'evt_timed_o', original_start_at: iso(nine(6, 4) + 123) },
    ]);
    // the copy of June 3 is gone: it identified the same cancelled occurrence
    expect(rows(sqlite, 'SELECT * FROM event_exceptions ORDER BY series_id')).toEqual([
      { series_id: 'evt_allday', original_start_at: '2026-06-03' },
      { series_id: 'evt_timed', original_start_at: iso(nine(6, 2)) },
    ]);
    const links = (table: string) =>
      rows(
        sqlite,
        `SELECT id, linked_event_original_start AS at FROM ${table}
          WHERE linked_event_id IS NOT NULL ORDER BY id`,
      );
    expect(links('notes')).toEqual([
      { id: 'nte_allday', at: '2026-06-02' },
      // a second note can't link June 2 too (one note per occurrence): it keeps its instant, linking
      // no occurrence
      { id: 'nte_allday2', at: iso(midnight(6, 2) + 3_600_000) },
      { id: 'nte_midnight', at: iso(midnight(6, 12)) },
      { id: 'nte_oneoff', at: '2026-06-10' },
      { id: 'nte_timed', at: iso(nine(6, 3)) },
    ]);
    expect(links('tasks')).toEqual([
      { id: 'tsk_allday', at: '2026-06-05' },
      // a link left on an override's row identifies it by the row's own start, a day now
      { id: 'tsk_override', at: '2026-06-05' },
      { id: 'tsk_timed', at: iso(nine(6, 4) + 123) },
    ]);
    expect(
      rows(sqlite, 'SELECT * FROM occurrence_mentions ORDER BY mentioned_in_id, event_id'),
    ).toEqual([
      // a mention of an event that is gone can't say what it identified, and keeps its instant
      { mentioned_in_id: 'nte_allday', event_id: 'evt_gone', original_start: iso(midnight(6, 4)) },
      { mentioned_in_id: 'nte_allday', event_id: 'evt_timed', original_start: iso(nine(6, 3)) },
      // the copy an hour off was the same day, and is gone
      { mentioned_in_id: 'nte_timed', event_id: 'evt_allday', original_start: '2026-06-04' },
    ]);
    expect(
      rows(
        sqlite,
        `SELECT series_external_id AS series, original_start_at AS at
          FROM external_event_exceptions ORDER BY series, at`,
      ),
    ).toEqual([
      { series: 'cal:allday', at: '2026-06-06' },
      // not mirrored yet: a local midnight, as an all-day one always is, is taken for a day
      { series: 'cal:unknown', at: '2026-06-07' },
      { series: 'cal:unknown', at: iso(nine(6, 7)) },
    ]);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    sqlite.close();
  });

  it("keys each start as before, refuses a malformed one, and rebuilds the tasks' indexes", () => {
    const { sqlite, db } = seededAt43();
    runMigrations(sqlite, db, MIGRATIONS_PATH);

    for (const table of ['event_exceptions', 'external_event_exceptions', 'occurrence_mentions']) {
      expect(checkConstraints(sqlite, table)).toEqual(['original_start_shape']);
    }
    expect(checkConstraints(sqlite, 'events')).toEqual(
      expect.arrayContaining(['series_original_start', 'instance_start', 'original_start_shape']),
    );
    for (const table of ['notes', 'tasks']) {
      expect(checkConstraints(sqlite, table)).toEqual(
        expect.arrayContaining([
          'linked_event_original_start',
          'linked_event_original_start_shape',
        ]),
      );
    }
    const primaryKey = (table: string) =>
      (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string; pk: number }[])
        .filter((c) => c.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((c) => c.name);
    expect(primaryKey('event_exceptions')).toEqual(['series_id', 'original_start_at']);
    expect(primaryKey('external_event_exceptions')).toEqual([
      'source_id',
      'series_external_id',
      'original_start_at',
    ]);
    expect(primaryKey('occurrence_mentions')).toEqual([
      'mentioned_in_id',
      'event_id',
      'original_start',
    ]);
    expect(schemaObjects(sqlite, 'index')).toEqual(
      expect.arrayContaining([
        'occurrence_mentions.idx_occurrence_mentions_event',
        'notes.uq_notes_linked_event_ref',
        'tasks.idx_tasks_linked_event_ref',
        'tasks.idx_tasks_due_date_nulls_last_id',
      ]),
    );
    const nullsLast = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE name = 'idx_tasks_due_date_nulls_last_id'`)
      .pluck()
      .get() as string;
    expect(nullsLast).toContain('("due_date" IS NULL)');

    const refused = (statement: string, error: RegExp) =>
      expect(() => sqlite.exec(statement)).toThrow(error);
    // a start twice is refused
    refused(
      `INSERT INTO event_exceptions (series_id, original_start_at) VALUES ('evt_allday', '2026-06-03')`,
      /UNIQUE/,
    );
    refused(
      `INSERT INTO event_exceptions (series_id, original_start_at)
        VALUES ('evt_timed', '${iso(nine(6, 2))}')`,
      /UNIQUE/,
    );
    refused(
      `INSERT INTO occurrence_mentions (mentioned_in_id, event_id, original_start)
        VALUES ('nte_timed', 'evt_allday', '2026-06-04')`,
      /UNIQUE/,
    );
    refused(
      `INSERT INTO external_event_exceptions (source_id, calendar_id, series_external_id, original_start_at)
        VALUES ('src_a', 'cal', 'cal:allday', '2026-06-06')`,
      /UNIQUE/,
    );
    refused(
      `INSERT INTO notes (id, title, file_path, linked_event_id, linked_event_original_start)
        VALUES ('nte_again', 'Again', 'e.md', 'evt_allday', '2026-06-02')`,
      /UNIQUE/,
    );
    // so is a start in any other form: ms, a local time, no milliseconds, a space for the T, a
    // day without its zeros, an impossible day or time, other text
    for (const malformed of [
      String(midnight(6, 9)),
      '2026-06-09T09:00:00.000',
      '2026-06-09T00:00:00Z',
      '2026-06-09 00:00:00.000Z',
      '2026-6-9',
      '2026-02-30',
      '2026-13-01',
      '2026-02-30T09:00:00.000Z',
      '2026-06-09T25:00:00.000Z',
      '2026-06-09T09:60:00.000Z',
      'tomorrow',
    ]) {
      refused(
        `INSERT INTO event_exceptions (series_id, original_start_at)
          VALUES ('evt_allday', '${malformed}')`,
        /CHECK/,
      );
      refused(
        `INSERT INTO tasks (id, title, linked_event_id, linked_event_original_start)
          VALUES ('tsk_bad', 'Bad', 'evt_allday', '${malformed}')`,
        /CHECK/,
      );
    }
    refused(
      `INSERT INTO event_exceptions (series_id, original_start_at) VALUES ('evt_allday', ${midnight(6, 9)})`,
      /CHECK/,
    );
    // the CHECK refers to the table it is on, not the one 0048 built it in
    const checkSql = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE name = 'event_exceptions'`)
      .pluck()
      .get() as string;
    expect(checkSql).toContain(`"event_exceptions"."original_start_at" IS date(`);
    expect(checkSql).not.toContain('__new_');
    // another day, an instant, and a task with no link are fine
    sqlite.exec(`
      INSERT INTO event_exceptions (series_id, original_start_at) VALUES ('evt_allday', '2026-06-09');
      INSERT INTO event_exceptions (series_id, original_start_at) VALUES ('evt_timed', '${iso(nine(6, 9))}');
      INSERT INTO tasks (id, title) VALUES ('tsk_none', 'None');
    `);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    sqlite.close();
  });
});

describe('migration 0050 — the default calendar’s colour', () => {
  const colors = (sqlite: Database.Database) =>
    sqlite.prepare('SELECT id, color FROM calendars ORDER BY id').all();

  it('gives the default calendar green, leaving every other calendar as it was', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(49) });
    sqlite
      .prepare("INSERT INTO calendars (id, name, color) VALUES ('cal_a', 'Work', '#6366f1')")
      .run();
    sqlite.prepare("INSERT INTO calendars (id, name) VALUES ('cal_b', 'Other')").run();
    expect(colors(sqlite)).toContainEqual({ id: 'cal_default', color: null });

    runMigrations(sqlite, db, migrationsUpTo(50));

    expect(colors(sqlite)).toEqual([
      { id: 'cal_a', color: '#6366f1' },
      { id: 'cal_b', color: null },
      { id: 'cal_default', color: '#10b981' },
    ]);
    sqlite.close();
  });

  it('keeps a colour the default calendar already has', () => {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(49) });
    sqlite.prepare("UPDATE calendars SET color = '#ec4899' WHERE id = 'cal_default'").run();

    runMigrations(sqlite, db, migrationsUpTo(50));

    expect(colors(sqlite)).toEqual([{ id: 'cal_default', color: '#ec4899' }]);
    sqlite.close();
  });
});

describe('migrations 0051–0053 — an all-day event is its dates alone', () => {
  // seeded at 0050, the migration before: every row with its instants, an all-day one's the local
  // midnights of its days, as the app wrote them
  function seededAt50() {
    const { sqlite, db } = openDb();
    migrate(db, { migrationsFolder: migrationsUpTo(50) });
    const event = sqlite.prepare(
      `INSERT INTO events (id, title, start_at, end_at, all_day, start_date, end_date, recurrence_rule, series_id, original_start_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const at = (day: number, hour = 0) => new Date(2026, 5, day, hour).getTime();
    event.run(
      'evt_allday',
      'Offsite',
      at(1),
      at(3),
      1,
      '2026-06-01',
      '2026-06-03',
      null,
      null,
      '2026-06-01',
    );
    event.run(
      'evt_series',
      'Rota',
      at(1),
      at(2),
      1,
      '2026-06-01',
      '2026-06-02',
      'RRULE:FREQ=WEEKLY',
      null,
      null,
    );
    event.run(
      'evt_series_o',
      'Rota, moved',
      at(9),
      at(10),
      1,
      '2026-06-09',
      '2026-06-10',
      null,
      'evt_series',
      '2026-06-08',
    );
    event.run(
      'evt_timed',
      'Standup',
      at(2, 9),
      at(2, 10),
      0,
      null,
      null,
      null,
      null,
      new Date(at(2, 9)).toISOString(),
    );
    sqlite.exec(`
      INSERT INTO event_exceptions (series_id, original_start_at) VALUES ('evt_series', '2026-06-15');
      INSERT INTO notes (id, title, file_path, linked_event_id, linked_event_original_start)
        VALUES ('nte_a', 'Offsite plan', 'a.md', 'evt_series', '2026-06-08');
      INSERT INTO tasks (id, title, linked_event_id, linked_event_original_start)
        VALUES ('tsk_a', 'Book the room', 'evt_allday', '2026-06-01');
    `);
    return { sqlite, db };
  }

  const timing = (sqlite: Database.Database) =>
    sqlite
      .prepare('SELECT id, start_at, end_at, all_day, start_date, end_date FROM events ORDER BY id')
      .all();

  it('clears an all-day row’s instants and keeps its dates, and leaves a timed row as it was', () => {
    const { sqlite, db } = seededAt50();
    const before = snapshot(sqlite);

    runMigrations(sqlite, db, migrationsUpTo(53));

    expect(timing(sqlite)).toEqual([
      {
        id: 'evt_allday',
        start_at: null,
        end_at: null,
        all_day: 1,
        start_date: '2026-06-01',
        end_date: '2026-06-03',
      },
      {
        id: 'evt_series',
        start_at: null,
        end_at: null,
        all_day: 1,
        start_date: '2026-06-01',
        end_date: '2026-06-02',
      },
      {
        id: 'evt_series_o',
        start_at: null,
        end_at: null,
        all_day: 1,
        start_date: '2026-06-09',
        end_date: '2026-06-10',
      },
      {
        id: 'evt_timed',
        start_at: new Date(2026, 5, 2, 9).getTime(),
        end_at: new Date(2026, 5, 2, 10).getTime(),
        all_day: 0,
        start_date: null,
        end_date: null,
      },
    ]);
    // every row kept, and every other column as it was; the series' cancellation and the links
    // to its occurrences too, which the rebuilds' DROP TABLE would cascade or clear with foreign
    // keys on
    const after = snapshot(sqlite);
    const withoutAllDayTimes = (rows: Record<string, unknown>[]) =>
      rows.map(({ start_at, end_at, ...row }) =>
        row.all_day === 1 ? row : { ...row, start_at, end_at },
      );
    for (const table of TABLES) {
      const rows = (t: Record<string, unknown[]>) => t[table] as Record<string, unknown>[];
      expect(withoutAllDayTimes(rows(after))).toEqual(withoutAllDayTimes(rows(before)));
    }
    expect(sqlite.prepare('SELECT * FROM event_exceptions').all()).toEqual([
      { series_id: 'evt_series', original_start_at: '2026-06-15' },
    ]);
    expect(sqlite.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    sqlite.close();
  });

  it('makes the instants nullable and keeps them null exactly on all-day rows', () => {
    const { sqlite, db } = seededAt50();
    runMigrations(sqlite, db, migrationsUpTo(53));

    expect(columnNotNull(sqlite, 'events', 'start_at')).toBe(false);
    expect(columnNotNull(sqlite, 'events', 'end_at')).toBe(false);
    expect(checkConstraints(sqlite, 'events')).toEqual([
      'all_day_dates',
      'all_day_times',
      'series_original_start',
      'instance_start',
      'original_start_shape',
    ]);
    const insert = (
      startAt: number | null,
      endAt: number | null,
      allDay: number,
      date: string | null,
    ) =>
      sqlite
        .prepare(
          `INSERT INTO events (id, title, start_at, end_at, all_day, start_date, end_date, original_start_at)
            VALUES (?, 'New', ?, ?, ?, ?, ?, '2026-06-20')`,
        )
        .run(`evt_${Math.random()}`, startAt, endAt, allDay, date, date && '2026-06-21');
    // an all-day row with instants, or a timed one without
    expect(() => insert(1000, 2000, 1, '2026-06-20')).toThrow(
      /CHECK constraint failed: all_day_times/,
    );
    expect(() => insert(null, 2000, 1, '2026-06-20')).toThrow(/all_day_times/);
    expect(() => insert(null, null, 0, null)).toThrow(/all_day_times/);
    expect(() => insert(1000, null, 0, null)).toThrow(/all_day_times/);
    expect(() => insert(null, null, 1, '2026-06-20')).not.toThrow();
    expect(() => insert(1000, 2000, 0, null)).not.toThrow();
    sqlite.close();
  });

  it('keeps the indexes and reads each kind of event in a range from its own one', () => {
    const { sqlite, db } = seededAt50();
    runMigrations(sqlite, db, migrationsUpTo(53));

    expect(schemaObjects(sqlite, 'index').filter((name) => name.startsWith('events.'))).toEqual([
      'events.idx_events_calendar_id',
      'events.idx_events_favorited_at_id',
      'events.idx_events_series_id',
      'events.idx_events_start_at_id',
      'events.idx_events_start_date_id',
      'events.idx_events_viewed_at_id',
    ]);
    // the tasks index a rebuild of tasks writes wrongly is untouched: only events is rebuilt
    expect(schemaObjects(sqlite, 'index')).toContain('tasks.idx_tasks_due_date_nulls_last_id');
    // the calendar's range read (EventService's inRange): a timed event by its start, an all-day
    // one by its first day, each side of the OR a range scan of its own index
    const plan = (
      sqlite
        .prepare(
          `EXPLAIN QUERY PLAN SELECT id FROM events
            WHERE (all_day = 0 AND start_at <= ? AND (recurrence_rule IS NOT NULL OR end_at >= ?))
               OR (all_day = 1 AND start_date <= ? AND (recurrence_rule IS NOT NULL OR end_date > ?))`,
        )
        .all(2000, 1000, '2026-06-30', '2026-06-01') as { detail: string }[]
    ).map((row) => row.detail);
    expect(plan).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/MULTI-INDEX OR/),
        expect.stringMatching(/USING INDEX idx_events_start_at_id \(start_at<\?\)/),
        expect.stringMatching(/USING INDEX idx_events_start_date_id \(start_date<\?\)/),
      ]),
    );
    sqlite.close();
  });
});

describe('migrations 0054–0055 — the search index map', () => {
  it("records every search entry's rowid, keeping an entity's newest entry when it has several", () => {
    const { sqlite, db } = openDb();
    // seeded at 0053, the migration before: entries as the app wrote them, one entity twice
    migrate(db, { migrationsFolder: migrationsUpTo(53) });
    sqlite.exec(`
      INSERT INTO search_index (rowid, title, body, key, entity_id, entity_type) VALUES
        (3, 'Task', '', '', 'tsk_a', 'task'),
        (7, 'Note', 'body', '', 'nte_a', 'note'),
        (8, 'Task, again', '', 'ENG-1', 'tsk_a', 'task'),
        (9, 'Project', '', '', 'prj_a', 'project');
    `);

    runMigrations(sqlite, db, migrationsUpTo(55));

    expect(
      sqlite.prepare(`SELECT row_id, entity_id FROM search_index_entries ORDER BY row_id`).all(),
    ).toEqual([
      { row_id: 7, entity_id: 'nte_a' },
      { row_id: 8, entity_id: 'tsk_a' },
      { row_id: 9, entity_id: 'prj_a' },
    ]);
    expect(
      sqlite.prepare(`SELECT rowid, title, key FROM search_index ORDER BY rowid`).all(),
    ).toEqual([
      { rowid: 7, title: 'Note', key: '' },
      { rowid: 8, title: 'Task, again', key: 'ENG-1' },
      { rowid: 9, title: 'Project', key: '' },
    ]);
    // the entries are still found by what they say
    expect(
      sqlite
        .prepare(`SELECT entity_id FROM search_index WHERE search_index MATCH 'task'`)
        .pluck()
        .all(),
    ).toEqual(['tsk_a']);
    sqlite.close();
  });
});

describe('runMigrations — failures', () => {
  function caught(fn: () => void): WorkspaceMigrationError {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(WorkspaceMigrationError);
      return error as WorkspaceMigrationError;
    }
    throw new Error('expected runMigrations to throw');
  }

  it('reports a failed statement as rolled back and leaves the database unchanged', () => {
    const { sqlite, db } = openDb();
    // seeded where seed's rows fit the schema, given what 0030–0032 require, then migrated
    migrate(db, { migrationsFolder: migrationsUpTo(29) });
    seed(sqlite);
    runMigrations(sqlite, db, migrationsUpTo(30));
    giveStarts(sqlite);
    runMigrations(sqlite, db, MIGRATIONS_PATH);
    const before = snapshot(sqlite);
    const applied = sqlite.prepare('SELECT count(*) FROM __drizzle_migrations').pluck().get();

    const folder = migrationsWithExtra(path.join(tmpDir, 'broken'), '0099_broken', BROKEN_SQL);
    const error = caught(() => runMigrations(sqlite, db, folder));

    expect(error.code).toBe('workspace_migration');
    expect(error.committed).toBe(false);
    expect(error.restoredFromBackup).toBe(false);
    // drizzle's error names the statement that failed
    expect(String(error.cause)).toMatch(/INSERT INTO no_such_table/);

    // the whole transaction, including the statement that succeeded, was rolled back
    expect(snapshot(sqlite)).toEqual(before);
    expect(sqlite.prepare('SELECT count(*) FROM __drizzle_migrations').pluck().get()).toBe(applied);
    expect(
      sqlite.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'rolled_back'`).get(),
    ).toBeUndefined();
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    sqlite.close();
  });

  it('reports broken references found after the commit as committed', () => {
    const { sqlite, db } = openDb();
    runMigrations(sqlite, db, MIGRATIONS_PATH);

    const folder = migrationsWithExtra(
      path.join(tmpDir, 'dangling'),
      '0099_dangling',
      DANGLING_SQL,
    );
    const error = caught(() => runMigrations(sqlite, db, folder));

    expect(error.committed).toBe(true);
    expect(error.cause).toEqual([expect.objectContaining({ table: 'tasks', parent: 'projects' })]);
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    sqlite.close();
  });
});
