import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { EventId, WorkspaceId } from '@common/ids';
import { occurrenceToOpen } from '@common/occurrences';
import { formatOriginalStart } from '@common/original-starts';
import { defaultWorkspaceSettings, type WorkspaceInfo } from '@common/types';
import { mentions, occurrenceMentions } from '@main/db/schema/mentions';
import { archiveTask, emptyTrash } from '../../archive';
import { connectNewWorkspace } from '../../workspace/connection';
import type { OpenWorkspace } from '../../scope';
import { instanceOf } from '../../events/refs';
import { testAppScope, WORKSPACE_OPTIONS } from '../utils';
import { countMentions, listMentions } from '../../mentions';
import {
  createEvent,
  deleteEvent,
  deleteOccurrence,
  getEvent,
  updateEvent,
  updateOccurrence,
} from '../../events';
import { createTask, getTask } from '../../tasks';
import { createNote, readNoteContent, updateNoteContent } from '../../notes';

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
let workspace: OpenWorkspace;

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
  workspace = await connectNewWorkspace(testAppScope(), WORKSPACE_OPTIONS, info);
});

afterEach(async () => {
  await workspace.close();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// a daily series from START
function dailySeries(rule = 'RRULE:FREQ=DAILY') {
  return createEvent(workspace.scope, {
    title: 'Mitchell / Jesse 1:1',
    startAt: START,
    endAt: new Date(START.getTime() + HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: rule,
  });
}

// what a source mentions, as [target, start]: its `mentions` (no start) and its
// `occurrence_mentions`
function rowsOf(sourceId: string) {
  const db = workspace.scope.db;
  return [
    ...db
      .select()
      .from(mentions)
      .where(eq(mentions.mentionedInId, sourceId as never))
      .all()
      .map((row) => [row.targetId, null]),
    ...db
      .select()
      .from(occurrenceMentions)
      .where(eq(occurrenceMentions.mentionedInId, sourceId as never))
      .all()
      .map((row) => [row.eventId, formatOriginalStart(row.originalStart)]),
  ].sort();
}

const sourcesOf = (id: EventId, at?: Date) =>
  listMentions(workspace.scope, id, at).map((mention) => mention.source.id);

describe('mentions of an occurrence', () => {
  it('stores a series and one of its occurrences apart, and an override by its occurrence', async () => {
    const series = dailySeries();
    const row = updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: day(3) },
      'this',
      { title: 'Moved 1:1', startAt: day(3.1), endAt: day(3.2) },
    );
    const note = await createNote(workspace.scope, {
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
    const ofSeries = await createNote(workspace.scope, {
      title: 'Standing agenda',
      content: eventLink(series.id),
    });
    const ofDay1 = await createNote(workspace.scope, {
      title: 'Day 1',
      content: eventLink(series.id, day(1)),
    });
    const both = createTask(workspace.scope, {
      title: 'Both',
      description: `${eventLink(series.id)} ${eventLink(series.id, day(1))}`,
    });
    const ofDay2 = await createNote(workspace.scope, {
      title: 'Day 2',
      content: eventLink(series.id, day(2)),
    });

    expect(sourcesOf(series.id, day(1)).sort()).toEqual([ofSeries.id, ofDay1.id, both.id].sort());
    expect(sourcesOf(series.id, day(2)).sort()).toEqual([ofSeries.id, both.id, ofDay2.id].sort());
    // a series named without a start: what mentions it alone
    expect(sourcesOf(series.id).sort()).toEqual([ofSeries.id, both.id].sort());
    // an override, by its own id: its occurrence
    const row = updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: day(1) },
      'this',
      { title: 'Day 1, edited' },
    );
    expect(sourcesOf(row.id).sort()).toEqual([ofSeries.id, ofDay1.id, both.id].sort());
    expect(countMentions(workspace.scope, series.id, day(1))).toBe(3);
  });

  it('lists a one-off by its mentions, with or without its start', async () => {
    const oneOff = createEvent(workspace.scope, {
      title: 'Review',
      startAt: START,
      endAt: day(0.1),
    });
    const bare = await createNote(workspace.scope, { title: 'A', content: eventLink(oneOff.id) });
    const started = await createNote(workspace.scope, {
      title: 'B',
      content: eventLink(oneOff.id, START),
    });
    expect(rowsOf(started.id)).toEqual([[oneOff.id, null]]);
    expect(sourcesOf(oneOff.id).sort()).toEqual([bare.id, started.id].sort());
  });

  it("leaves out an event's mentions of its own occurrences", () => {
    const series = dailySeries();
    updateEvent(workspace.scope, series.id, {
      description: `Previous: ${eventLink(series.id, day(1))}`,
    });
    expect(rowsOf(series.id)).toEqual([]);
  });

  it('opens a series that mentions an item on the occurrence occurrenceToOpen picks', () => {
    const task = createTask(workspace.scope, { title: 'Prep' });
    const series = dailySeries();
    updateEvent(workspace.scope, series.id, {
      description: `[Prep](devbrain://task/${task.id})`,
    });
    const now = day(4.5);
    const [mention] = listMentions({ ...workspace.scope, now: () => now }, task.id);
    const occurrence = occurrenceToOpen(getEvent(workspace.scope.db, series.id), now);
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

// A mention is the user's text, read as written: an event write never moves it or rewrites it
// (docs/calendar/occurrence-links.md, "Mentions are static"). One that names an instance its event
// no longer has is shown cancelled.
describe('mentions stay as written when their occurrence changes', () => {
  const db = () => workspace.scope.db;
  const cancelled = (eventId: EventId, originalStart?: Date) =>
    instanceOf(db(), { eventId, originalStart }).cancelled;

  it('a split leaves them on the old series, the later ones shown cancelled, the text as it was', async () => {
    const series = dailySeries();
    const content = `${eventLink(series.id, day(1))} ${eventLink(series.id, day(3))}`;
    const note = await createNote(workspace.scope, { title: 'Agenda', content });
    const task = createTask(workspace.scope, { title: 'Prep', description: content });

    const next = updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
      {
        startAt: new Date(day(2).getTime() + HOUR),
        endAt: new Date(day(2).getTime() + 1.5 * HOUR),
      },
    );

    expect(await readNoteContent(workspace.scope, note.id)).toBe(content);
    expect(getTask(workspace.scope, task.id).description).toBe(content);
    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, day(1).toISOString()],
        [series.id, day(3).toISOString()],
      ].sort(),
    );
    // day 1 is still the old series'; day 3 moved to the new one, which it no longer names
    expect(cancelled(series.id, day(1))).toBe(false);
    expect(cancelled(series.id, day(3))).toBe(true);
    expect(sourcesOf(next.id, new Date(day(3).getTime() + HOUR))).toEqual([]);

    // a save reads the same text back
    await updateNoteContent(workspace.scope, note.id, `${content} more`);
    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, day(1).toISOString()],
        [series.id, day(3).toISOString()],
      ].sort(),
    );
  });

  it('a "This event" or "This and following" delete leaves them, shown cancelled', async () => {
    const series = dailySeries();
    const content = `${eventLink(series.id, day(1))} ${eventLink(series.id, day(3))}`;
    const note = await createNote(workspace.scope, { title: 'Agenda', content });

    deleteOccurrence(workspace.scope, { seriesId: series.id, originalStartAt: day(1) }, 'this');
    deleteOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
    );

    expect(await readNoteContent(workspace.scope, note.id)).toBe(content);
    expect(cancelled(series.id, day(1))).toBe(true);
    expect(cancelled(series.id, day(3))).toBe(true);
    // still listed on the meeting it names, which its sheet shows cancelled
    expect(sourcesOf(series.id, day(3))).toEqual([note.id]);
  });

  it('a split to a one-off: the later occurrences are cancelled, the one at the split is not the one-off', async () => {
    const series = dailySeries();
    const note = await createNote(workspace.scope, {
      title: 'Agenda',
      content: `${eventLink(series.id, day(2))} ${eventLink(series.id, day(4))}`,
    });
    updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: day(2) },
      'following',
      { recurrenceRule: null },
    );
    // the old series ends before day 2: both name occurrences it no longer has
    expect(cancelled(series.id, day(2))).toBe(true);
    expect(cancelled(series.id, day(4))).toBe(true);
    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, day(2).toISOString()],
        [series.id, day(4).toISOString()],
      ].sort(),
    );
  });

  it('a series losing its rule: a mention of its first occurrence names the one-off, the others cancelled', async () => {
    const series = dailySeries();
    const note = await createNote(workspace.scope, { title: 'Agenda', content: 'Draft' });

    updateEvent(workspace.scope, series.id, { recurrenceRule: null });
    // read after: the first occurrence is the one-off, named with its own start
    await updateNoteContent(
      workspace.scope,
      note.id,
      `${eventLink(series.id, START)} ${eventLink(series.id, day(2))}`,
    );

    expect(rowsOf(note.id)).toEqual(
      [
        [series.id, null],
        [series.id, day(2).toISOString()],
      ].sort(),
    );
    expect(cancelled(series.id, START)).toBe(false);
    expect(cancelled(series.id, day(2))).toBe(true);
    expect(sourcesOf(series.id)).toEqual([note.id]);
  });

  it('drops the occurrence mentions of a deleted series, and of a deleted source', async () => {
    const series = dailySeries();
    const note = await createNote(workspace.scope, {
      title: 'Agenda',
      content: eventLink(series.id, day(1)),
    });
    const other = dailySeries();
    const task = createTask(workspace.scope, {
      title: 'Prep',
      description: eventLink(other.id, day(1)),
    });

    deleteEvent(workspace.scope, series.id);
    expect(rowsOf(note.id)).toEqual([]);
    archiveTask(workspace.scope, task.id);
    await emptyTrash(workspace.scope);
    expect(sourcesOf(other.id, day(1))).toEqual([]);
    expect(
      db()
        .select()
        .from(occurrenceMentions)
        .where(eq(occurrenceMentions.mentionedInId, task.id))
        .all(),
    ).toEqual([]);
  });
});
