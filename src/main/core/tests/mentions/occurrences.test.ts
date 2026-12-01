import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { EventId, WorkspaceId } from '@common/ids';
import { occurrenceToOpen } from '@common/occurrences';
import { defaultWorkspaceSettings, type WorkspaceInfo } from '@common/types';
import { events as eventsTable } from '@main/db/schema/events';
import { mentions } from '@main/db/schema/mentions';
import { Workspace } from '../../workspace/workspace';
import { instanceOf } from '../../events/refs';
import { WORKSPACE_OPTIONS } from '../utils';

// Mentions of one occurrence of a series (docs/calendar/occurrence-links.md, "Mentions" and
// "Keeping mentions on their occurrence"), through the workspace, as the app saves and moves them.

const START = new Date('2026-06-02T14:30:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const day = (n: number) => new Date(START.getTime() + n * DAY);
const basic = (at: Date) =>
  at
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
const eventLink = (id: string, at?: Date, label = '1:1') =>
  `[${label}](devbrain://event/${id}${at ? `/${basic(at)}` : ''})`;

let tmpDir: string;
let workspace: Workspace;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-mention-occurrences-'));
  const info: WorkspaceInfo = {
    id: 'wsp_occurrences' as WorkspaceId,
    name: 'Occurrences',
    color: '#000000',
    path: tmpDir,
    createdAt: Date.now(),
    lastOpenedAt: null,
    lastPage: null,
    settings: defaultWorkspaceSettings(),
  };
  workspace = await Workspace.create(info, WORKSPACE_OPTIONS);
});

afterEach(async () => {
  await workspace.close();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// a daily series from START
function dailySeries(rule = 'RRULE:FREQ=DAILY') {
  return workspace.events.createEvent({
    title: 'Mitchell / Jesse 1:1',
    startAt: START,
    endAt: new Date(START.getTime() + HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: rule,
  });
}

// the mentions rows a source has, as [target, start]
function rowsOf(sourceId: string) {
  return workspace['db']
    .select()
    .from(mentions)
    .where(eq(mentions.sourceId, sourceId as never))
    .all()
    .map((row) => [row.targetId, row.targetOriginalStart?.toISOString() ?? null])
    .sort();
}

const sourcesOf = (id: EventId, at?: Date) =>
  workspace.mentions.list(id, at).map((mention) => mention.source.id);

describe('mentions of an occurrence', () => {
  it('stores a series and one of its occurrences apart, and an override by its occurrence', async () => {
    const series = dailySeries();
    const row = workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(3) },
      'this',
      { title: 'Moved 1:1', startAt: day(3.1), endAt: day(3.2) },
    );
    const note = await workspace.notes.createNote({
      title: 'Agenda',
      content: [
        eventLink(series.id),
        eventLink(series.id, day(1)),
        eventLink(series.id, day(1), 'again'),
        eventLink(row.id),
      ].join(' '),
    });

    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, null],
        [series.id, day(1).toISOString()],
        [series.id, day(3).toISOString()],
      ].sort(),
    );
  });

  it('lists on an occurrence what mentions it and what mentions its series, each once', async () => {
    const series = dailySeries();
    const ofSeries = await workspace.notes.createNote({
      title: 'Standing agenda',
      content: eventLink(series.id),
    });
    const ofDay1 = await workspace.notes.createNote({
      title: 'Day 1',
      content: eventLink(series.id, day(1)),
    });
    const both = workspace.tasks.createTask({
      title: 'Both',
      description: `${eventLink(series.id)} ${eventLink(series.id, day(1))}`,
    });
    const ofDay2 = await workspace.notes.createNote({
      title: 'Day 2',
      content: eventLink(series.id, day(2)),
    });

    expect(sourcesOf(series.id, day(1)).sort()).toEqual([ofSeries.id, ofDay1.id, both.id].sort());
    expect(sourcesOf(series.id, day(2)).sort()).toEqual([ofSeries.id, both.id, ofDay2.id].sort());
    // a series named without a start: what mentions it alone
    expect(sourcesOf(series.id).sort()).toEqual([ofSeries.id, both.id].sort());
    // an override, by its own id: its occurrence
    const row = workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(1) },
      'this',
      { title: 'Day 1, edited' },
    );
    expect(sourcesOf(row.id).sort()).toEqual([ofSeries.id, ofDay1.id, both.id].sort());
    expect(workspace.mentions.count(series.id, day(1))).toBe(3);
  });

  it('lists a one-off by its mentions, with or without its start', async () => {
    const oneOff = workspace.events.createEvent({
      title: 'Review',
      startAt: START,
      endAt: day(0.1),
    });
    const bare = await workspace.notes.createNote({ title: 'A', content: eventLink(oneOff.id) });
    const started = await workspace.notes.createNote({
      title: 'B',
      content: eventLink(oneOff.id, START),
    });
    expect(rowsOf(started.id)).toEqual([[oneOff.id, null]]);
    expect(sourcesOf(oneOff.id).sort()).toEqual([bare.id, started.id].sort());
  });

  it("leaves out an event's mentions of its own occurrences", () => {
    const series = dailySeries();
    workspace.events.updateEvent(series.id, {
      description: `Previous: ${eventLink(series.id, day(1))}`,
    });
    expect(rowsOf(series.id)).toEqual([]);
  });

  it('opens a series that mentions an item on the occurrence occurrenceToOpen picks', () => {
    const task = workspace.tasks.createTask({ title: 'Prep' });
    const series = dailySeries();
    workspace.events.updateEvent(series.id, {
      description: `[Prep](devbrain://task/${task.id})`,
    });
    const now = day(4.5);
    const [mention] = workspace.mentions.list(task.id, undefined, now);
    const occurrence = occurrenceToOpen(workspace.events.getById(series.id), now);
    expect(occurrence).toEqual(day(5));
    expect(mention.source).toMatchObject({
      type: 'event',
      id: series.id,
      startAt: day(5),
      originalStart: day(5),
      cancelled: false,
    });
  });
});

describe('keeping mentions on their occurrence', () => {
  it('a split moves them to the new series, shifted, and rewrites the links in the text', async () => {
    const series = dailySeries();
    const description = `Before ${eventLink(series.id, day(3))} and ${eventLink(series.id, day(1))}`;
    const task = workspace.tasks.createTask({ title: 'Prep', description });
    const note = await workspace.notes.createNote({
      title: 'Agenda',
      content: `# Agenda\n\n- ${eventLink(series.id, day(3))}\n- ${eventLink(series.id)}\n`,
    });

    // the 1:1 moves an hour later from day 2 on
    const next = workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
      {
        startAt: new Date(day(2).getTime() + HOUR),
        endAt: new Date(day(2).getTime() + 1.5 * HOUR),
      },
    );
    const shifted = new Date(day(3).getTime() + HOUR);

    // the rows, in the event write's transaction
    expect(rowsOf(task.id)).toEqual(
      [
        [series.id, day(1).toISOString()],
        [next.id, shifted.toISOString()],
      ].sort(),
    );
    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, null],
        [next.id, shifted.toISOString()],
      ].sort(),
    );
    // a description in the same transaction
    expect(workspace.tasks.getById(task.id).description).toBe(
      `Before ${eventLink(next.id, shifted)} and ${eventLink(series.id, day(1))}`,
    );
    // a note's file once the write commits
    await workspace.mentions.whenIdle();
    expect(await workspace.notes.readContent(note.id)).toBe(
      `# Agenda\n\n- ${eventLink(next.id, shifted)}\n- ${eventLink(series.id)}\n`,
    );
    expect(sourcesOf(next.id, shifted).sort()).toEqual([task.id, note.id].sort());

    // the next save keeps them where they went
    await workspace.notes.updateNoteContent(
      note.id,
      `${await workspace.notes.readContent(note.id)}More\n`,
    );
    workspace.tasks.updateTask(task.id, {
      description: `${workspace.tasks.getById(task.id).description} more`,
    });
    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, null],
        [next.id, shifted.toISOString()],
      ].sort(),
    );
    expect(sourcesOf(next.id, shifted).sort()).toEqual([task.id, note.id].sort());
  });

  it('a split at the first occurrence shifts them in place, each once', async () => {
    const series = dailySeries();
    const note = await workspace.notes.createNote({
      title: 'Agenda',
      content: `${eventLink(series.id, day(0))} ${eventLink(series.id, day(1))}`,
    });
    // a day later from the first occurrence on: day 0 lands on day 1, which moves to day 2
    workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: START },
      'following',
      { startAt: day(1), endAt: new Date(day(1).getTime() + HOUR / 2) },
    );
    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, day(1).toISOString()],
        [series.id, day(2).toISOString()],
      ].sort(),
    );
    await workspace.mentions.whenIdle();
    expect(await workspace.notes.readContent(note.id)).toBe(
      `${eventLink(series.id, day(1))} ${eventLink(series.id, day(2))}`,
    );
  });

  it('a split to a one-off moves them to it, without a start, and its override by id too', async () => {
    const series = dailySeries();
    const row = workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(2) },
      'this',
      { title: 'Edited' },
    );
    const note = await workspace.notes.createNote({
      title: 'Agenda',
      content: `${eventLink(series.id, day(2))} ${eventLink(row.id, undefined, 'row')} ${eventLink(series.id, day(4), 'later')}`,
    });

    const oneOff = workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
      { recurrenceRule: null },
    );
    // the override went: the one-off is that occurrence now
    expect(workspace['db'].select().from(eventsTable).where(eq(eventsTable.id, row.id)).get()).toBe(
      undefined,
    );
    expect(rowsOf(note.id)).toEqual(
      [
        [oneOff.id, null],
        [series.id, day(4).toISOString()],
      ].sort(),
    );
    await workspace.mentions.whenIdle();
    expect(await workspace.notes.readContent(note.id)).toBe(
      `${eventLink(oneOff.id)} [row](devbrain://event/${oneOff.id}) ${eventLink(series.id, day(4), 'later')}`,
    );
    // a later occurrence the split removed is named still, and shown cancelled
    expect(
      instanceOf(workspace['db'], { eventId: series.id, originalStart: day(4) }).cancelled,
    ).toBe(true);
    expect(
      instanceOf(workspace['db'], { eventId: series.id, originalStart: day(1) }).cancelled,
    ).toBe(false);
    expect(sourcesOf(oneOff.id)).toEqual([note.id]);
  });

  it('a "This and following" delete keeps the mentions, of an occurrence shown cancelled', async () => {
    const series = dailySeries();
    const note = await workspace.notes.createNote({
      title: 'Agenda',
      content: `${eventLink(series.id, day(1))} ${eventLink(series.id, day(3))}`,
    });
    workspace.events.deleteOccurrence(
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
    );

    // the user's text is theirs: nothing is rewritten or dropped
    await workspace.mentions.whenIdle();
    expect(await workspace.notes.readContent(note.id)).toBe(
      `${eventLink(series.id, day(1))} ${eventLink(series.id, day(3))}`,
    );
    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, day(1).toISOString()],
        [series.id, day(3).toISOString()],
      ].sort(),
    );
    const db = workspace['db'];
    expect(instanceOf(db, { eventId: series.id, originalStart: day(3) }).cancelled).toBe(true);
    expect(instanceOf(db, { eventId: series.id, originalStart: day(1) }).cancelled).toBe(false);
    // "This event" delete: cancelled as before
    workspace.events.deleteOccurrence({ seriesId: series.id, originalStartAt: day(1) }, 'this');
    expect(instanceOf(db, { eventId: series.id, originalStart: day(1) }).cancelled).toBe(true);
  });

  it('a series losing its rule is its first occurrence: mentions of that one name the one-off', async () => {
    const series = dailySeries();
    const first = workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: START },
      'this',
      { title: 'First, edited' },
    );
    const note = await workspace.notes.createNote({
      title: 'Agenda',
      content: `${eventLink(series.id, START)} ${eventLink(first.id, undefined, 'row')} ${eventLink(series.id, day(2), 'later')} ${eventLink(series.id, undefined, 'all')}`,
    });

    workspace.events.updateEvent(series.id, { recurrenceRule: null });

    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, null],
        [series.id, day(2).toISOString()],
      ].sort(),
    );
    await workspace.mentions.whenIdle();
    expect(await workspace.notes.readContent(note.id)).toBe(
      `${eventLink(series.id)} [row](devbrain://event/${series.id}) ${eventLink(series.id, day(2), 'later')} ${eventLink(series.id, undefined, 'all')}`,
    );
    const db = workspace['db'];
    // the one-off is the first occurrence; the others are gone
    expect(instanceOf(db, { eventId: series.id, originalStart: day(2) }).cancelled).toBe(true);
    expect(instanceOf(db, { eventId: series.id }).cancelled).toBe(false);
  });

  it('rewrites a note in the trash too, so it is right when restored', async () => {
    const series = dailySeries();
    const note = await workspace.notes.createNote({
      title: 'Old agenda',
      content: eventLink(series.id, day(3)),
    });
    workspace.archive.archiveNote(note.id);
    const next = workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
      { title: 'Renamed 1:1' },
    );
    await workspace.mentions.whenIdle();
    expect(await workspace.notes.readContent(note.id, { includeArchived: true })).toBe(
      eventLink(next.id, day(3)),
    );
  });

  it('never rewrites a link in code, and a note that names nothing moved is left alone', async () => {
    const series = dailySeries();
    const code = '`' + eventLink(series.id, day(3)) + '`';
    const note = await workspace.notes.createNote({ title: 'Code', content: code });
    const other = await workspace.notes.createNote({ title: 'Other', content: 'Nothing here' });
    const changes: unknown[] = [];
    workspace.notes.onChange((change) => changes.push(change));
    workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
      { title: 'Renamed 1:1' },
    );
    await workspace.mentions.whenIdle();
    expect(await workspace.notes.readContent(note.id)).toBe(code);
    expect(await workspace.notes.readContent(other.id)).toBe('Nothing here');
    expect(changes).toEqual([]);
  });

  it('announces a rewritten note as rewritten, for its editor to read again', async () => {
    const series = dailySeries();
    const note = await workspace.notes.createNote({
      title: 'Agenda',
      content: eventLink(series.id, day(3)),
    });
    const changes: { type: string; rewritten?: boolean }[] = [];
    workspace.notes.onChange((change) => changes.push(change as never));
    workspace.events.updateOccurrence(
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
      { title: 'Renamed 1:1' },
    );
    await workspace.mentions.whenIdle();
    expect(changes).toEqual([expect.objectContaining({ type: 'updated', rewritten: true })]);
    // its row's mention was moved already: indexing the rewritten text changes nothing
    expect(
      workspace['db']
        .select()
        .from(mentions)
        .where(and(eq(mentions.sourceId, note.id), eq(mentions.targetId, series.id)))
        .all(),
    ).toEqual([]);
  });
});
