import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import { LINKS_SQL, NULLABLE_LINKS_SQL } from '../lib/spine.mts';

// The question docs/core/redesign.md leaves open for `links` (docs/core/spine-measurement.md,
// "The unique index"): SQLite treats NULLs as distinct, so how does an index refuse a second note?
// Both answers, against the experiment's own tables.

const TUESDAY = '2026-06-16T14:30:00.000Z';
const WEDNESDAY = '2026-06-17T14:30:00.000Z';

describe.each([
  { form: "'' for no occurrence", table: 'links', none: '' },
  { form: 'NULL and partial indexes', table: 'links_nullable', none: null },
])('links with $form', ({ table, none }) => {
  let sqlite: Database.Database;
  const link = (from: string, kind: string, to: string, start: string | null = none) =>
    sqlite
      .prepare(`INSERT INTO ${table} (from_id, kind, to_id, original_start) VALUES (?, ?, ?, ?)`)
      .run(from, kind, to, start);

  beforeEach(() => {
    sqlite = new Database(':memory:');
    sqlite.pragma('foreign_keys = ON');
    sqlite.exec(`CREATE TABLE items (id text PRIMARY KEY NOT NULL); ${LINKS_SQL} ${NULLABLE_LINKS_SQL}
      INSERT INTO items VALUES ('nte_a'), ('nte_b'), ('nte_c'), ('tsk_a'), ('tsk_b'), ('evt_series');`);
  });

  it('refuses a second note for a task', () => {
    link('nte_a', 'note_of', 'tsk_a');
    expect(() => link('nte_b', 'note_of', 'tsk_a')).toThrow(/UNIQUE constraint failed/);
    link('nte_b', 'note_of', 'tsk_b');
  });

  it('refuses a second note for an occurrence, and takes one for another', () => {
    link('nte_a', 'note_of', 'evt_series', TUESDAY);
    expect(() => link('nte_b', 'note_of', 'evt_series', TUESDAY)).toThrow(
      /UNIQUE constraint failed/,
    );
    link('nte_b', 'note_of', 'evt_series', WEDNESDAY);
  });

  it('refuses the same mention twice, of an item and of an occurrence', () => {
    link('nte_a', 'mention', 'evt_series');
    link('nte_a', 'mention', 'evt_series', TUESDAY);
    expect(() => link('nte_a', 'mention', 'evt_series')).toThrow(/UNIQUE constraint failed/);
    expect(() => link('nte_a', 'mention', 'evt_series', TUESDAY)).toThrow(
      /UNIQUE constraint failed/,
    );
  });

  it('takes many mentions of one item, and many tasks from one note', () => {
    link('nte_b', 'mention', 'nte_a');
    link('nte_c', 'mention', 'nte_a');
    link('tsk_a', 'task_from', 'nte_a');
    link('tsk_b', 'task_from', 'nte_a');
  });

  it('refuses a start that is neither a day nor an instant', () => {
    expect(() => link('nte_a', 'note_of', 'evt_series', '2026-02-30')).toThrow(
      /original_start_shape/,
    );
  });

  it('refuses a link to an item that does not exist, and drops one with its item', () => {
    expect(() => link('nte_a', 'mention', 'tsk_gone')).toThrow(/FOREIGN KEY/);
    link('nte_a', 'mention', 'tsk_a');
    sqlite.exec(`DELETE FROM items WHERE id = 'tsk_a'`);
    expect(sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  });
});

describe("links with '' for no occurrence", () => {
  let sqlite: Database.Database;
  beforeEach(() => {
    sqlite = new Database(':memory:');
    sqlite.exec(`CREATE TABLE items (id text PRIMARY KEY NOT NULL); ${LINKS_SQL}
      INSERT INTO items VALUES ('nte_a'), ('tsk_a'), ('tsk_b'), ('evt_a');`);
  });

  it('takes one note_of or task_from for each item', () => {
    sqlite.exec(`INSERT INTO links (from_id, kind, to_id) VALUES ('nte_a', 'note_of', 'tsk_a')`);
    expect(() =>
      sqlite.exec(`INSERT INTO links (from_id, kind, to_id) VALUES ('nte_a', 'note_of', 'tsk_b')`),
    ).toThrow(/UNIQUE constraint failed: links.from_id/);
  });

  it('refuses a note of an event that names no occurrence', () => {
    expect(() =>
      sqlite.exec(`INSERT INTO links (from_id, kind, to_id) VALUES ('nte_a', 'note_of', 'evt_a')`),
    ).toThrow(/instance_named/);
  });
});

describe('one plain unique index over a nullable start', () => {
  it('takes a second note for a task, which is why it is not enough', () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(`CREATE TABLE l (from_id text, to_id text, original_start text);
      CREATE UNIQUE INDEX uq ON l (to_id, original_start);
      INSERT INTO l VALUES ('nte_a', 'tsk_a', NULL), ('nte_b', 'tsk_a', NULL);`);
    expect(sqlite.prepare('SELECT count(*) AS n FROM l').get()).toEqual({ n: 2 });
  });
});
