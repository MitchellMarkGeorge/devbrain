import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import type { EventId, ExternalSourceId, CalendarId, WorkspaceId } from '@common/ids';
import { occurrencesBetween } from '@common/recurrence';
import { formatLinkStart } from '@common/entity-links';
import {
  AuthType,
  type DateString,
  defaultWorkspaceSettings,
  type Event,
  type OriginalStart,
  Provider,
  SourceType,
  type WorkspaceInfo,
} from '@common/types';
import { eventExceptions, events as eventsTable } from '@main/db/schema/events';
import { calendars } from '@main/db/schema/calendars';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { Workspace } from '../../workspace/workspace';
import {
  createEvent,
  deleteOccurrence,
  getEvent,
  getEventInstance,
  listEventsForCalendar,
  updateOccurrence,
} from '../../events';
import { instanceOf } from '../../events/refs';
import { SyncWriter } from '../../sync/writer';
import {
  toCancelledInstance,
  toExternalEvent,
} from '../../integrations/providers/google-calendar/mapper';
import { InvalidInputError } from '../../shared/errors';
import { fromDateString, toDateString } from '../../shared/dates';
import { WORKSPACE_OPTIONS, createDb, testScope, noHistory } from '../utils';
import { parseDateString } from '@common/dates';
import { listMentions } from '../../mentions';
import { createTask, getTask, listTasks } from '../../tasks';
import { createNote, getNote, listNotes } from '../../notes';

// An all-day occurrence is identified by its day, a DateString (OriginalStart,
// docs/calendar/occurrence-links.md, "All-day occurrences"), so what identifies a series'
// occurrences, and so what is cancelled, edited or linked, stays on its day when the system zone changes:
// travel, or a workspace opened on a computer in another zone. Each case is written in one zone and
// read in another, west and east, and across the widest gap there is (UTC+14 and UTC-11, a day
// and a day's worth of hours apart).

const ZONES: [string, string][] = [
  ['Asia/Tokyo', 'America/Los_Angeles'],
  ['America/Los_Angeles', 'Asia/Tokyo'],
  ['Pacific/Kiritimati', 'Pacific/Pago_Pago'],
  ['Pacific/Pago_Pago', 'Pacific/Kiritimati'],
];

const originalTz = process.env.TZ;
afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const inZone = (zone: string) => {
  process.env.TZ = zone;
};

// the days and titles the calendar shows from these events in June 1–8, as the system zone reads them
function shown(events: Event[]): string[] {
  const from = fromDateString(parseDateString('2026-06-01'));
  const to = fromDateString(parseDateString('2026-06-09'));
  return events
    .flatMap((event) => occurrencesBetween(event, from, to))
    .map((occurrence) => `${toDateString(occurrence.start)} ${occurrence.event.title}`)
    .sort();
}

describe.each(ZONES)('an all-day series written in %s, read in %s', (written, read) => {
  let tmpDir: string;
  let workspace: Workspace;

  beforeEach(async () => {
    inZone(written);
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-all-day-zones-'));
    const info: WorkspaceInfo = {
      id: 'wsp_all_day' as WorkspaceId,
      name: 'All day',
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

  // a daily all-day series from June 1, its June 3 cancelled and its June 5 renamed, written in
  // the first zone, each occurrence identified by its day
  function standupDays() {
    const series = createEvent(workspace.scope, {
      title: 'Standup day',
      startAt: fromDateString(parseDateString('2026-06-01')),
      endAt: fromDateString(parseDateString('2026-06-02')),
      allDay: true,
      startDate: parseDateString('2026-06-01'),
      endDate: parseDateString('2026-06-02'),
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });
    deleteOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: parseDateString('2026-06-03') },
      'this',
    );
    const renamed = updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: parseDateString('2026-06-05') },
      'this',
      { title: 'Renamed' },
    );
    return { series, renamed };
  }

  async function calendar(): Promise<Event[]> {
    return listEventsForCalendar(
      workspace.scope,
      workspace.fetchHistory,
      fromDateString(parseDateString('2026-06-01')),
      fromDateString(parseDateString('2026-06-09')),
    );
  }

  it('stores what was cancelled and edited by their days', () => {
    const { series, renamed } = standupDays();
    expect(renamed.originalStartAt).toBe('2026-06-05');
    expect(getEvent(workspace.scope.db, series.id)).toMatchObject({
      exdates: [parseDateString('2026-06-03'), parseDateString('2026-06-05')],
      overrideStarts: [parseDateString('2026-06-05')],
    });
  });

  it('shows the cancelled and the edited occurrence on their days in the new zone', async () => {
    standupDays();
    inZone(read);
    expect(shown(await calendar())).toEqual([
      '2026-06-01 Standup day',
      '2026-06-02 Standup day',
      '2026-06-04 Standup day',
      '2026-06-05 Renamed',
      '2026-06-06 Standup day',
      '2026-06-07 Standup day',
      '2026-06-08 Standup day',
    ]);
  });

  it('edits an edited occurrence again through its own row', () => {
    const { series, renamed } = standupDays();
    inZone(read);
    const again = updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: parseDateString('2026-06-05') },
      'this',
      { title: 'Renamed again' },
    );
    expect(again.id).toBe(renamed.id);
    const overrides = workspace['db']
      .select({ id: eventsTable.id })
      .from(eventsTable)
      .where(eq(eventsTable.seriesId, series.id))
      .all();
    expect(overrides).toEqual([{ id: renamed.id }]);
  });

  it('refuses an instant for an all-day occurrence, its midnight here included', () => {
    const { series } = standupDays();
    inZone(read);
    expect(() =>
      updateOccurrence(
        workspace.scope,
        { seriesId: series.id, originalStartAt: fromDateString(parseDateString('2026-06-05')) },
        'this',
        { title: 'X' },
      ),
    ).toThrow(InvalidInputError);
    expect(() =>
      createTask(workspace.scope, {
        title: 'X',
        linkedEventId: series.id,
        linkedEventOriginalStart: fromDateString(parseDateString('2026-06-04')),
      }),
    ).toThrow(InvalidInputError);
  });

  it('deletes an occurrence in the new zone on its own day, once', async () => {
    const { series } = standupDays();
    inZone(read);
    deleteOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: parseDateString('2026-06-07') },
      'this',
    );
    // again: the key holds one cancellation of a day
    deleteOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: parseDateString('2026-06-07') },
      'this',
    );
    expect(getEvent(workspace.scope.db, series.id).exdates).toEqual([
      '2026-06-03',
      '2026-06-05',
      '2026-06-07',
    ]);
    expect(shown(await calendar())).not.toContain('2026-06-07 Standup day');
    expect(shown(await calendar())).toContain('2026-06-06 Standup day');
    expect(
      getEventInstance(workspace.scope.db, {
        eventId: series.id,
        originalStart: parseDateString('2026-06-03'),
      }),
    ).toMatchObject({ cancelled: true });
    // the key refuses a second cancellation of the day
    expect(() =>
      workspace['db']
        .insert(eventExceptions)
        .values({ seriesId: series.id, originalStartAt: parseDateString('2026-06-07') })
        .run(),
    ).toThrow(/UNIQUE/);
  });

  it('keeps note and task links on their occurrences, and their rows hold the days', async () => {
    const { series, renamed } = standupDays();
    const note = await createNote(workspace.scope, {
      title: 'June 2',
      linkedEventId: series.id,
      linkedEventOriginalStart: parseDateString('2026-06-02'),
    });
    // linked from the override's sheet, by the row
    const task = createTask(workspace.scope, { title: 'Follow up', linkedEventId: renamed.id });
    expect(task.linkedEventOriginalStart).toBe('2026-06-05');

    inZone(read);
    const noteLink = getNote(workspace.scope.db, note.id).link;
    expect(noteLink).toMatchObject({ id: series.id, originalStart: parseDateString('2026-06-02') });
    expect(noteLink?.type === 'event' && toDateString(noteLink.startAt)).toBe('2026-06-02');
    const taskLink = getTask(workspace.scope.db, task.id).link;
    expect(taskLink).toMatchObject({ id: renamed.id, title: 'Renamed' });
    expect(taskLink?.type === 'event' && toDateString(taskLink.startAt)).toBe('2026-06-05');

    const instance = getEventInstance(workspace.scope.db, {
      eventId: series.id,
      originalStart: parseDateString('2026-06-02'),
    });
    expect(instance).toMatchObject({
      cancelled: false,
      originalStart: parseDateString('2026-06-02'),
    });
    expect(instance.start).toEqual(fromDateString(parseDateString('2026-06-02')));

    // a note's and a task's list by the ref finds them
    expect(
      listNotes(workspace.scope.db, {
        linkedEventId: series.id,
        linkedEventOriginalStart: parseDateString('2026-06-02'),
      }).items.map((item) => item.id),
    ).toEqual([note.id]);
    expect(
      listTasks(workspace.scope.db, {
        eventId: series.id,
        eventOriginalStart: parseDateString('2026-06-05'),
      }).items.map((item) => item.id),
    ).toEqual([task.id]);
    // an instant identifies none of them
    expect(
      listTasks(workspace.scope.db, {
        eventId: series.id,
        eventOriginalStart: fromDateString(parseDateString('2026-06-05')),
      }).items,
    ).toEqual([]);
  });

  it('moves the links with a "This and following" edit made in the new zone', async () => {
    const { series, renamed } = standupDays();
    const note = await createNote(workspace.scope, {
      linkedEventId: series.id,
      linkedEventOriginalStart: parseDateString('2026-06-02'),
    });
    const task = createTask(workspace.scope, {
      title: 'On the 6th',
      linkedEventId: series.id,
      linkedEventOriginalStart: parseDateString('2026-06-06'),
    });

    inZone(read);
    const later = updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: parseDateString('2026-06-04') },
      'following',
      { title: 'Later' },
    );
    expect(later.startDate).toBe('2026-06-04');
    expect(getEvent(workspace.scope.db, series.id).recurrenceRule).toBe(
      'RRULE:FREQ=DAILY;UNTIL=20260603',
    );
    expect(getNote(workspace.scope.db, note.id)).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: parseDateString('2026-06-02'),
    });
    expect(getTask(workspace.scope.db, task.id)).toMatchObject({
      linkedEventId: later.id,
      linkedEventOriginalStart: parseDateString('2026-06-06'),
    });
    // the renamed occurrence went with it, and is still its occurrence of June 5
    expect(
      getEventInstance(workspace.scope.db, {
        eventId: later.id,
        originalStart: parseDateString('2026-06-05'),
      }).event.id,
    ).toBe(renamed.id);
    expect(shown(await calendar())).toEqual([
      '2026-06-01 Standup day',
      '2026-06-02 Standup day',
      '2026-06-04 Later',
      '2026-06-05 Later',
      '2026-06-06 Later',
      '2026-06-07 Later',
      '2026-06-08 Later',
    ]);
  });

  it('moves an occurrence a day with "This and following", its later days with it', async () => {
    const { series } = standupDays();
    const task = createTask(workspace.scope, {
      title: 'On the 7th',
      linkedEventId: series.id,
      linkedEventOriginalStart: parseDateString('2026-06-07'),
    });
    inZone(read);
    const later = updateOccurrence(
      workspace.scope,
      { seriesId: series.id, originalStartAt: parseDateString('2026-06-06') },
      'following',
      {
        allDay: true,
        startDate: parseDateString('2026-06-07'),
        endDate: parseDateString('2026-06-08'),
      },
    );
    expect(getTask(workspace.scope.db, task.id)).toMatchObject({
      linkedEventId: later.id,
      linkedEventOriginalStart: parseDateString('2026-06-08'),
    });
  });

  it('finds a mention of an occurrence by its day, and a link written before as an instant', async () => {
    const { series } = standupDays();
    const link = (at: OriginalStart) =>
      `[Standup](devbrain://event/${series.id}/${formatLinkStart(at)})`;
    expect(link(parseDateString('2026-06-02'))).toContain('/20260602)');
    const linking = await createNote(workspace.scope, {
      content: link(parseDateString('2026-06-02')),
    });
    // written as the local midnight of June 4 in this zone, as links were before
    const before = await createNote(workspace.scope, {
      content: link(fromDateString(parseDateString('2026-06-04'))),
    });
    const sources = (date: DateString) =>
      listMentions(workspace.scope.db, series.id, date).map((mention) => mention.source.id);
    expect(sources(parseDateString('2026-06-04'))).toEqual([before.id]);
    // its pill reads the instance by the link's start: as the day it falls on here
    expect(
      instanceOf(workspace['db'], {
        eventId: series.id,
        originalStart: fromDateString(parseDateString('2026-06-04')),
      }),
    ).toMatchObject({
      cancelled: false,
      originalStart: parseDateString('2026-06-04'),
      start: fromDateString(parseDateString('2026-06-04')),
    });

    inZone(read);
    expect(sources(parseDateString('2026-06-02'))).toEqual([linking.id]);
    const instance = getEventInstance(workspace.scope.db, {
      eventId: series.id,
      originalStart: parseDateString('2026-06-02'),
    });
    expect(instance.cancelled).toBe(false);
    expect(toDateString(instance.start)).toBe('2026-06-02');
  });

  it("reads an all-day one-off by its dates, on the range's first and last day", async () => {
    const event = createEvent(workspace.scope, {
      title: 'Offsite',
      startAt: fromDateString(parseDateString('2026-06-10')),
      endAt: fromDateString(parseDateString('2026-06-11')),
      allDay: true,
      startDate: parseDateString('2026-06-10'),
      endDate: parseDateString('2026-06-11'),
    });
    expect(event.originalStartAt).toBe('2026-06-10');
    inZone(read);
    const day = async (date: DateString, days = 1) => {
      const from = fromDateString(date);
      const to = new Date(from);
      to.setDate(to.getDate() + days);
      // the range reaches the instant before the next day
      to.setTime(to.getTime() - 1);
      return (await listEventsForCalendar(workspace.scope, workspace.fetchHistory, from, to)).map(
        (found) => found.title,
      );
    };
    expect(await day(parseDateString('2026-06-10'))).toEqual(['Offsite']);
    expect(await day(parseDateString('2026-06-09'))).toEqual([]);
    expect(await day(parseDateString('2026-06-11'))).toEqual([]);
    expect(await day(parseDateString('2026-06-08'), 2)).toEqual([]);
    expect(await day(parseDateString('2026-06-09'), 2)).toEqual(['Offsite']);
    // its link is by its day too
    const note = await createNote(workspace.scope, { linkedEventId: event.id });
    expect(note.linkedEventOriginalStart).toBe('2026-06-10');
  });

  it("reads an all-day event's start and end as the starts of its days where it is read", async () => {
    const oneOff = createEvent(workspace.scope, {
      title: 'Offsite',
      startAt: fromDateString(parseDateString('2026-06-10')),
      endAt: fromDateString(parseDateString('2026-06-12')),
      allDay: true,
      startDate: parseDateString('2026-06-10'),
      endDate: parseDateString('2026-06-12'),
    });
    const { series, renamed: override } = standupDays();
    const timed = createEvent(workspace.scope, {
      title: 'Call',
      startAt: new Date('2026-06-10T14:30:00.000Z'),
      endAt: new Date('2026-06-10T15:00:00.000Z'),
    });

    inZone(read);
    // not the midnights of the zone they were written in, which the rows don't hold
    expect(getEvent(workspace.scope.db, oneOff.id)).toMatchObject({
      startAt: fromDateString(parseDateString('2026-06-10')),
      endAt: fromDateString(parseDateString('2026-06-12')),
    });
    expect(getEvent(workspace.scope.db, series.id)).toMatchObject({
      startAt: fromDateString(parseDateString('2026-06-01')),
      endAt: fromDateString(parseDateString('2026-06-02')),
    });
    expect(getEvent(workspace.scope.db, override.id)).toMatchObject({
      startAt: fromDateString(parseDateString('2026-06-05')),
      endAt: fromDateString(parseDateString('2026-06-06')),
    });
    const listed = (
      await listEventsForCalendar(
        workspace.scope,
        workspace.fetchHistory,
        fromDateString(parseDateString('2026-06-10')),
        new Date(fromDateString(parseDateString('2026-06-11')).getTime() - 1),
      )
    ).find((event) => event.id === oneOff.id);
    expect(listed).toMatchObject({ startAt: fromDateString(parseDateString('2026-06-10')) });
    // a timed event is the instants it was given
    expect(getEvent(workspace.scope.db, timed.id)).toMatchObject({
      startAt: new Date('2026-06-10T14:30:00.000Z'),
      endAt: new Date('2026-06-10T15:00:00.000Z'),
    });
  });

  it("stores an all-day event as its dates alone, and lists it by them at the range's edges", async () => {
    // June 10 and 11, a weekly series from June 12, and a call on June 12 at 09:00 where it is read
    const offsite = createEvent(workspace.scope, {
      title: 'Offsite',
      startAt: fromDateString(parseDateString('2026-06-10')),
      endAt: fromDateString(parseDateString('2026-06-12')),
      allDay: true,
      startDate: parseDateString('2026-06-10'),
      endDate: parseDateString('2026-06-12'),
    });
    const rota = createEvent(workspace.scope, {
      title: 'Rota',
      startAt: fromDateString(parseDateString('2026-06-12')),
      endAt: fromDateString(parseDateString('2026-06-13')),
      allDay: true,
      startDate: parseDateString('2026-06-12'),
      endDate: parseDateString('2026-06-13'),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const row = (id: EventId) =>
      workspace['db']
        .select({ startAt: eventsTable.startAt, endAt: eventsTable.endAt })
        .from(eventsTable)
        .where(eq(eventsTable.id, id))
        .get();
    expect(row(offsite.id)).toEqual({ startAt: null, endAt: null });
    expect(row(rota.id)).toEqual({ startAt: null, endAt: null });

    inZone(read);
    const call = new Date(2026, 5, 12, 9);
    createEvent(workspace.scope, {
      title: 'Call',
      startAt: call,
      endAt: new Date(call.getTime() + 30 * 60_000),
    });
    // the days from `first` to `last`, to the instant before the day after it
    const listed = async (first: string, last: string) => {
      const to = fromDateString(parseDateString(last));
      to.setDate(to.getDate() + 1);
      return (
        await listEventsForCalendar(
          workspace.scope,
          workspace.fetchHistory,
          fromDateString(parseDateString(first)),
          new Date(to.getTime() - 1),
        )
      ).map((event) => event.title);
    };
    // the range's first day is the offsite's last; its last day is the rota's first, and the
    // call's day, the call after the all-day events that start on it
    expect(await listed('2026-06-11', '2026-06-12')).toEqual(['Offsite', 'Rota', 'Call']);
    // the range's last day is the offsite's first
    expect(await listed('2026-06-08', '2026-06-10')).toEqual(['Offsite']);
    // the day after the offsite (its end date, exclusive), and the day before the rota
    expect(await listed('2026-06-12', '2026-06-12')).toEqual(['Rota', 'Call']);
    expect(await listed('2026-06-09', '2026-06-09')).toEqual([]);
    expect(await listed('2026-06-11', '2026-06-11')).toEqual(['Offsite']);
  });
});

// A synced (Google Calendar) all-day series: its cancelled and edited occurrences are identified by
// their days as Google identifies them (originalStartTime.date), through the mapper.
describe.each(ZONES)('a synced all-day series written in %s, read in %s', (written, read) => {
  let db: BetterSQLite3Database;
  let tmpDir: string;
  let writer: SyncWriter;
  let scope: ReturnType<typeof testScope>;
  let sourceId: ExternalSourceId;
  let calendarId: CalendarId;
  const CALENDAR = { calendarId: 'ada@example.com', timeZone: 'Europe/London' };
  const UPDATED = '2026-05-20T12:00:00.000Z';

  beforeEach(async () => {
    inZone(written);
    db = createDb();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-all-day-sync-'));
    writer = new SyncWriter(db);
    scope = testScope(db);
    const integrationId = db
      .insert(integrations)
      .values({
        provider: Provider.GOOGLE_CALENDAR,
        authType: AuthType.OAUTH,
        accountId: 'subject-1',
        accountLabel: CALENDAR.calendarId,
        credentials: Buffer.from('ciphertext'),
      })
      .returning()
      .get().id;
    sourceId = db
      .insert(externalSources)
      .values({ integrationId, sourceType: SourceType.EVENTS })
      .returning()
      .get().id;
    calendarId = db
      .insert(calendars)
      .values({ sourceId, externalId: CALENDAR.calendarId, name: 'Ada', isPrimary: true })
      .returning()
      .get().id;
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const series = () =>
    toExternalEvent(
      {
        id: 'standup',
        htmlLink: 'https://www.google.com/calendar/event?eid=standup',
        summary: 'Standup day',
        start: { date: parseDateString('2026-06-01') },
        end: { date: parseDateString('2026-06-02') },
        recurrence: ['RRULE:FREQ=DAILY'],
        updated: UPDATED,
      },
      CALENDAR,
    );
  const cancelled = () =>
    toCancelledInstance(
      {
        id: 'standup_20260603',
        status: 'cancelled',
        recurringEventId: 'standup',
        originalStartTime: { date: parseDateString('2026-06-03') },
      },
      CALENDAR,
    );
  const renamed = (title: string, updated = UPDATED) =>
    toExternalEvent(
      {
        id: 'standup_20260605',
        htmlLink: 'https://www.google.com/calendar/event?eid=standup_20260605',
        summary: title,
        start: { date: parseDateString('2026-06-05') },
        end: { date: parseDateString('2026-06-06') },
        recurringEventId: 'standup',
        originalStartTime: { date: parseDateString('2026-06-05') },
        updated,
      },
      CALENDAR,
    );
  const page = (items: ReturnType<typeof series>[]) =>
    writer.applyEventPage(sourceId, calendarId, {
      events: items,
      cancelledIds: [],
      skippedIds: [],
      fullPass: null,
    });
  const seriesId = () =>
    db
      .select({ eventId: externalLinks.eventId })
      .from(externalLinks)
      .where(eq(externalLinks.externalId, `${CALENDAR.calendarId}:standup`))
      .get()!.eventId! as EventId;

  it('identifies a cancelled and an edited occurrence by their days, and keeps them there', async () => {
    expect(cancelled().originalStartAt).toBe('2026-06-03');
    expect(renamed('Renamed').originalStartAt).toBe('2026-06-05');
    page([series(), cancelled(), renamed('Renamed')]);
    expect(getEvent(db, seriesId()).exdates).toEqual(['2026-06-03', '2026-06-05']);

    inZone(read);
    const listed = await listEventsForCalendar(
      scope,
      noHistory,
      fromDateString(parseDateString('2026-06-01')),
      fromDateString(parseDateString('2026-06-09')),
    );
    expect(shown(listed)).toEqual([
      '2026-06-01 Standup day',
      '2026-06-02 Standup day',
      '2026-06-04 Standup day',
      '2026-06-05 Renamed',
      '2026-06-06 Standup day',
      '2026-06-07 Standup day',
      '2026-06-08 Standup day',
    ]);
    // the override sent again updates its row, and the cancellation sent again records nothing
    page([renamed('Renamed again', '2026-05-21T12:00:00.000Z'), cancelled()]);
    const overrides = db
      .select({ title: eventsTable.title })
      .from(eventsTable)
      .where(eq(eventsTable.seriesId, seriesId()))
      .all();
    expect(overrides).toEqual([{ title: 'Renamed again' }]);
    expect(getEvent(db, seriesId()).exdates).toEqual(['2026-06-03', '2026-06-05']);
    expect(
      getEventInstance(db, { eventId: seriesId(), originalStart: parseDateString('2026-06-03') })
        .cancelled,
    ).toBe(true);
  });

  it('parks a cancellation that comes before its series by its day', () => {
    page([cancelled()]);
    page([series()]);
    expect(getEvent(db, seriesId()).exdates).toEqual(['2026-06-03']);
    inZone(read);
    expect(
      getEventInstance(db, { eventId: seriesId(), originalStart: parseDateString('2026-06-03') })
        .cancelled,
    ).toBe(true);
  });
});
