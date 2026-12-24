import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId } from '@common/ids';
import { NoteService } from '../../notes/service';
import { ArchiveService } from '../../archive/service';
import { TaskService } from '../../tasks/service';
import { EventService } from '../../events/service';
import { AlreadyHasNoteError, InvalidInputError, NotFoundError } from '../../shared/errors';
import { createDb } from '../utils';

// A note linked to one instance of an event (an EventRef: the event and the instance's original
// start), stored in normal form; see docs/calendar/occurrence-links.md.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const START = new Date('2026-06-02T14:00:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * 7 * DAY);

let db: BetterSQLite3Database;
let workspacePath: string;
let notes: NoteService;
let events: EventService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-meeting-notes-'));
  notes = new NoteService(db, workspacePath);
  events = new EventService(db);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

function weekly() {
  return events.createEvent({
    title: '1:1',
    startAt: START,
    endAt: new Date(START.getTime() + HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
  });
}

describe('NoteService — meeting links', () => {
  it('links a note to one occurrence of a series', async () => {
    const series = weekly();
    const note = await notes.createNote({
      title: 'Jun 16',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    expect(note).toMatchObject({ linkedEventId: series.id, linkedEventOriginalStart: week(2) });
    expect(notes.getById(note.id)).toMatchObject({ linkedEventOriginalStart: week(2) });
  });

  it('stores an override by its series and original start', async () => {
    const series = weekly();
    const row = events.updateOccurrence({ seriesId: series.id, originalStartAt: week(1) }, 'this', {
      title: 'Moved',
    });
    // linked from the row, as the sheet of an override does
    const note = await notes.createNote({ linkedEventId: row.id });
    expect(note).toMatchObject({ linkedEventId: series.id, linkedEventOriginalStart: week(1) });
  });

  it('stores a one-off with its start', async () => {
    const event = events.createEvent({ title: 'Demo', startAt: START, endAt: START });
    expect(await notes.createNote({ linkedEventId: event.id })).toMatchObject({
      linkedEventId: event.id,
      linkedEventOriginalStart: START,
    });
  });

  it('lists the instances that have a note, leaving out one in the trash', async () => {
    const series = weekly();
    const task = new TaskService(db).createTask({ title: 'Task' });
    await notes.createNote({ title: 'Plain' });
    await notes.createNote({ linkedTaskId: task.id });
    await notes.createNote({ linkedEventId: series.id, linkedEventOriginalStart: week(1) });
    const trashed = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    new ArchiveService(db).archiveNote(trashed.id);
    expect(notes.listLinkedMeetings()).toEqual([{ eventId: series.id, originalStart: week(1) }]);
  });

  it('takes the place of the instance’s note in the trash, created or linked', async () => {
    const series = weekly();
    const link = { linkedEventId: series.id, linkedEventOriginalStart: week(1) };
    const archive = new ArchiveService(db);
    const first = await notes.createNote(link);
    archive.archiveNote(first.id);

    const second = await notes.createNote(link);
    expect(second).toMatchObject(link);
    archive.archiveNote(second.id);

    const third = await notes.createNote({ title: 'Linked later' });
    const changed: string[] = [];
    notes.onChange((change) => changed.push('note' in change ? change.note.id : ''));
    expect(notes.updateNote(third.id, link)).toMatchObject(link);
    expect(changed).toEqual([second.id, third.id]);

    // back from the trash, it is a plain note
    expect(archive.restoreNote(first.id)).toMatchObject({
      linkedEventId: null,
      linkedEventOriginalStart: null,
    });
  });

  it('refuses a series without a start, a start that is no occurrence, and a cancelled one', async () => {
    const series = weekly();
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
    const refused = [
      { linkedEventId: series.id },
      { linkedEventId: series.id, linkedEventOriginalStart: new Date(week(1).getTime() + HOUR) },
      { linkedEventId: series.id, linkedEventOriginalStart: week(3) },
      { linkedEventOriginalStart: week(1) },
    ];
    for (const options of refused) {
      await expect(notes.createNote(options)).rejects.toThrow(InvalidInputError);
    }
    await expect(notes.createNote({ linkedEventId: generateId('event') })).rejects.toThrow(
      NotFoundError,
    );
    // no file is left behind for a refused note
    expect(await fs.readdir(path.join(workspacePath, 'notes'))).toEqual([]);
  });

  it('has one note per occurrence, and a note for each of two occurrences', async () => {
    const series = weekly();
    await notes.createNote({ linkedEventId: series.id, linkedEventOriginalStart: week(1) });
    await notes.createNote({ linkedEventId: series.id, linkedEventOriginalStart: week(2) });
    await expect(
      notes.createNote({ linkedEventId: series.id, linkedEventOriginalStart: week(1) }),
    ).rejects.toThrow(AlreadyHasNoteError);
  });

  it('still has one note per one-off event', async () => {
    const event = events.createEvent({ title: 'Demo', startAt: START, endAt: START });
    await notes.createNote({ linkedEventId: event.id });
    await expect(notes.createNote({ linkedEventId: event.id })).rejects.toThrow(
      AlreadyHasNoteError,
    );
  });

  it('refuses to link a note to an event or a task that has another, but not its own again', async () => {
    const event = events.createEvent({ title: 'Demo', startAt: START, endAt: START });
    const task = new TaskService(db).createTask({ title: 'Task' });
    const eventNote = await notes.createNote({ linkedEventId: event.id });
    await notes.createNote({ linkedTaskId: task.id });
    const other = await notes.createNote({ title: 'Other' });
    expect(() => notes.updateNote(other.id, { linkedEventId: event.id })).toThrow(
      new AlreadyHasNoteError('event'),
    );
    expect(() => notes.updateNote(other.id, { linkedTaskId: task.id })).toThrow(
      new AlreadyHasNoteError('task'),
    );
    expect(notes.getById(other.id)).toMatchObject({ linkedEventId: null, linkedTaskId: null });
    expect(notes.updateNote(eventNote.id, { linkedEventId: event.id })).toMatchObject({
      linkedEventId: event.id,
    });
  });

  it('updates the link as a whole: a new ref, normalized, or cleared', async () => {
    const series = weekly();
    const note = await notes.createNote({ title: 'Agenda' });

    expect(
      notes.updateNote(note.id, { linkedEventId: series.id, linkedEventOriginalStart: week(1) }),
    ).toMatchObject({ linkedEventId: series.id, linkedEventOriginalStart: week(1) });
    // a title alone leaves the link
    expect(notes.updateNote(note.id, { title: 'Renamed' })).toMatchObject({
      linkedEventOriginalStart: week(1),
    });
    expect(() => notes.updateNote(note.id, { linkedEventId: series.id })).toThrow(
      InvalidInputError,
    );
    expect(notes.updateNote(note.id, { linkedEventId: null })).toMatchObject({
      linkedEventId: null,
      linkedEventOriginalStart: null,
    });
  });

  it('lists the notes of an occurrence, or of every occurrence of a series', async () => {
    const series = weekly();
    const row = events.updateOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this', {
      title: 'Moved',
    });
    const jun9 = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    const jun16 = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    const moved = await notes.createNote({ linkedEventId: row.id });
    await notes.createNote({ title: 'Unlinked' });

    const ids = (filter: Parameters<NoteService['listNotes']>[0]) =>
      notes
        .listNotes(filter)
        .items.map((note) => note.id)
        .sort();

    expect(ids({ linkedEventId: series.id, linkedEventOriginalStart: week(2) })).toEqual([
      jun16.id,
    ]);
    // an override is found by its series and start, or by the row
    expect(ids({ linkedEventId: series.id, linkedEventOriginalStart: week(3) })).toEqual([
      moved.id,
    ]);
    expect(ids({ linkedEventId: row.id })).toEqual([moved.id]);
    expect(ids({ linkedEventId: series.id })).toEqual([jun9.id, jun16.id, moved.id].sort());
    expect(() => notes.listNotes({ linkedEventOriginalStart: week(1) })).toThrow(InvalidInputError);
  });
});
