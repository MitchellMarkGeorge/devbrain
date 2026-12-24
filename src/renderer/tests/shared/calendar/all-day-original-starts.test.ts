import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import type { Event, EventInstance, EventMeetings } from '@common/types';
import {
  meetingRange,
  occurrenceBefore,
  occurrenceToLink,
  occurrenceToOpen,
} from '@common/occurrences';
import { originalStartFromDate } from '@common/original-starts';
import {
  eventRefOf,
  planDelete,
  planEdit,
  seriesOccurrenceOf,
} from '@renderer/features/calendar/lib/occurrence';
import { openEventSearch } from '@renderer/features/calendar/api/search';
import { entityLink, eventEntityRef, instanceSummary } from '@renderer/shared/lib/entities';
import {
  eventLinkOf,
  instanceLink,
  meetingsToMention,
  occurrencesToPick,
} from '@renderer/shared/lib/calendar/link-occurrences';
import { occurrencesBetween } from '@common/recurrence';
import { asksInstance, occurrenceStartOf } from '@renderer/sheets/event-target';
import { carriedFrom } from '@renderer/sheets/EventCarriedTasks';
import { allDaySeries, event, id, localMidnight } from '../../fixtures/calendar';
import { parseDateString } from '@common/dates';

// An all-day occurrence is identified by its day (OriginalStart's DateString) and shown from its local
// midnight. Each place the renderer gives one or shows one, run west of UTC, where a day's local
// midnight is the morning of that day in UTC and an instant would be read a day off east of it.

const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const day = (at: Date | null | undefined) =>
  at ? `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()} ${at.getHours()}:00` : at;

// a daily all-day series from Monday 22 June 2026; its Tuesday cancelled, its Wednesday edited
const series = () =>
  allDaySeries('evt_focus', '2026-06-22', '2026-06-23', 'RRULE:FREQ=DAILY', [
    '2026-06-23',
    '2026-06-24',
  ]);
const withOverride = () => ({ ...series(), overrideStarts: [parseDateString('2026-06-24')] });
const override = () =>
  event({
    id: id('evt_focus_wed'),
    title: 'Offsite',
    allDay: true,
    startDate: parseDateString('2026-06-24'),
    endDate: parseDateString('2026-06-25'),
    startAt: localMidnight('2026-06-24'),
    endAt: localMidnight('2026-06-25'),
    seriesId: id('evt_focus'),
    originalStartAt: parseDateString('2026-06-24'),
  });

describe('the occurrences rules, all-day', () => {
  it('pick an occurrence by its day, comparing the time it is shown at with now', () => {
    // Thursday noon: Thursday's is in progress
    const now = new Date(2026, 5, 25, 12);
    expect(occurrenceToOpen(withOverride(), now)).toBe(parseDateString('2026-06-25'));
    expect(occurrenceToLink(withOverride(), now)).toBe(parseDateString('2026-06-25'));
    // Thursday's before is Wednesday's override; Tuesday's was cancelled
    expect(occurrenceBefore(withOverride(), parseDateString('2026-06-25'))).toBe(
      parseDateString('2026-06-24'),
    );
    expect(occurrenceBefore(withOverride(), parseDateString('2026-06-24'))).toBe(
      parseDateString('2026-06-22'),
    );
    expect(occurrenceBefore(withOverride(), parseDateString('2026-06-22'))).toBeUndefined();
  });
});

describe('the calendar grid, all-day', () => {
  it('gives an occurrence FullCalendar shows the day it shows it on as its original start', () => {
    expect(originalStartFromDate(true, localMidnight('2026-06-26'))).toBe(
      parseDateString('2026-06-26'),
    );
    const at = new Date('2026-06-26T16:00:00Z');
    expect(originalStartFromDate(false, at)).toBe(at);
    // and opens it with the day in the URL
    expect(openEventSearch(id('evt_focus'), parseDateString('2026-06-26'))).toEqual({
      sheet: 'evt_focus',
      originalStart: parseDateString('2026-06-26'),
    });
    expect(openEventSearch(id('evt_standup'), at)).toEqual({
      sheet: 'evt_standup',
      originalStart: '2026-06-26T16:00:00.000Z',
    });
  });
});

describe('the sheet, all-day', () => {
  it('identifies the occurrence by its day and shows it on that day', () => {
    const target = { event: series(), occurrenceStart: parseDateString('2026-06-26') };
    expect(seriesOccurrenceOf(target)).toEqual({
      seriesId: 'evt_focus',
      originalStartAt: parseDateString('2026-06-26'),
      start: localMidnight('2026-06-26'),
      end: localMidnight('2026-06-27'),
    });
    expect(eventRefOf(target)).toEqual({
      eventId: 'evt_focus',
      originalStart: parseDateString('2026-06-26'),
    });
    // a series given without a start: its first day
    expect(eventRefOf({ event: series() })).toEqual({
      eventId: 'evt_focus',
      originalStart: parseDateString('2026-06-22'),
    });
    // an override identifies its occurrence, and is shown on its own day
    expect(seriesOccurrenceOf({ event: override() })).toMatchObject({
      originalStartAt: parseDateString('2026-06-24'),
      start: localMidnight('2026-06-24'),
      end: localMidnight('2026-06-25'),
    });
  });

  it('edits and deletes by the day, and moves "All events" by the days shown', () => {
    const target = { event: series(), occurrenceStart: parseDateString('2026-06-26') };
    expect(planEdit(target, 'this', { title: 'Deep work' })).toEqual({
      route: 'updateOccurrence',
      input: {
        seriesId: 'evt_focus',
        originalStartAt: parseDateString('2026-06-26'),
        scope: 'this',
        title: 'Deep work',
      },
    });
    expect(planDelete(target, 'following')).toEqual({
      route: 'deleteOccurrence',
      input: {
        seriesId: 'evt_focus',
        originalStartAt: parseDateString('2026-06-26'),
        scope: 'following',
      },
    });
    // Friday moved to Saturday: the series moves a day too
    expect(
      planEdit(
        target,
        'all',
        { startDate: parseDateString('2026-06-27'), endDate: parseDateString('2026-06-28') },
        series(),
      ),
    ).toMatchObject({
      input: { startDate: parseDateString('2026-06-23'), endDate: parseDateString('2026-06-24') },
    });
  });

  it("reads the URL's day as the occurrence's, and an instant as an instant", () => {
    const now = new Date(2026, 5, 25, 12);
    expect(occurrenceStartOf(series(), '2026-06-26', now)).toBe('2026-06-26');
    expect(occurrenceStartOf(series(), undefined, now)).toBe('2026-06-25');
    // an instant (an old URL) identifies no occurrence of an all-day series by its rule: the sheet
    // asks core, which reads it as its day as it reads an old link
    const instant = localMidnight('2026-06-26').toISOString();
    expect(occurrenceStartOf(series(), instant, now)).toEqual(localMidnight('2026-06-26'));
    expect(asksInstance(series(), localMidnight('2026-06-26'))).toBe(true);
    // made by the rule: shown from it; passed over: read as its link would be
    expect(asksInstance(series(), parseDateString('2026-06-26'))).toBe(false);
    expect(asksInstance(series(), parseDateString('2026-06-24'))).toBe(true);
  });

  it('offers a day still to come the tasks of the day before, by its day', () => {
    const occurrence = seriesOccurrenceOf({
      event: withOverride(),
      occurrenceStart: parseDateString('2026-06-26'),
    })!;
    // Thursday noon
    expect(carriedFrom(withOverride(), occurrence, new Date(2026, 5, 25, 12))).toBe(
      parseDateString('2026-06-25'),
    );
    // Friday has started
    expect(carriedFrom(withOverride(), occurrence, new Date(2026, 5, 26, 1))).toBeUndefined();
  });
});

describe('opening and summarising an all-day occurrence', () => {
  it('opens a series on its day: the day in originalStart and in the date param', () => {
    const ref = eventEntityRef(series(), new Date(2026, 5, 25, 12));
    expect(ref).toEqual({
      id: 'evt_focus',
      startAt: localMidnight('2026-06-25'),
      originalStart: parseDateString('2026-06-25'),
    });
    expect(entityLink('wsp_work' as WorkspaceId, ref)).toMatchObject({
      search: {
        date: '2026-06-25',
        sheet: 'evt_focus',
        originalStart: parseDateString('2026-06-25'),
      },
    });
  });

  it("summarises a link's instance where core shows it, by the day core read the link as", () => {
    const instance: EventInstance = {
      event: series(),
      start: localMidnight('2026-06-26'),
      end: localMidnight('2026-06-27'),
      originalStart: parseDateString('2026-06-26'),
      cancelled: false,
    };
    expect(instanceSummary(instance, parseDateString('2026-06-26'))).toMatchObject({
      startAt: localMidnight('2026-06-26'),
      originalStart: parseDateString('2026-06-26'),
    });
    // a link written as an instant: the day core read it as
    expect(instanceSummary(instance, localMidnight('2026-06-26'))).toMatchObject({
      originalStart: parseDateString('2026-06-26'),
    });
  });
});

describe('link pickers and the "@" menu, all-day', () => {
  // an event with its meetings in the pickers' range, as core lists them
  const listed = (event: Event, now: Date): EventMeetings => {
    const { start, end } = meetingRange(now);
    return {
      event,
      meetings: occurrencesBetween(event, start, end).map((occurrence) => ({
        originalStart: occurrence.originalStart,
        startAt: occurrence.start,
      })),
    };
  };

  it('list each day at the time it is shown at, linking it by its day', () => {
    const now = new Date(2026, 5, 25, 12);
    const picked = occurrencesToPick([listed(withOverride(), now), listed(override(), now)]).filter(
      (instance) => instance.start < localMidnight('2026-06-27'),
    );
    expect(picked.map((instance) => [day(instance.start), instance.link])).toEqual([
      [
        '2026-6-22 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: parseDateString('2026-06-22') },
      ],
      // the override, on its own day, by its series and day
      [
        '2026-6-24 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: parseDateString('2026-06-24') },
      ],
      [
        '2026-6-25 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: parseDateString('2026-06-25') },
      ],
      [
        '2026-6-26 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: parseDateString('2026-06-26') },
      ],
    ]);
    expect(instanceLink(series(), parseDateString('2026-06-26'))).toEqual({
      linkedEventId: 'evt_focus',
      linkedEventOriginalStart: parseDateString('2026-06-26'),
    });
    expect(eventLinkOf(series(), now)).toEqual({
      linkedEventId: 'evt_focus',
      linkedEventOriginalStart: parseDateString('2026-06-25'),
    });
  });

  it('offers the "@" menu each day by its day, shown on its day', () => {
    // Thursday noon: Thursday's, then Wednesday's override
    const now = new Date(2026, 5, 25, 12);
    const around = occurrencesToPick([listed(withOverride(), now), listed(override(), now)]).map(
      ({ start, link }) => ({ originalStart: link.linkedEventOriginalStart, startAt: start }),
    );
    expect(meetingsToMention(withOverride(), around, now)).toEqual([
      {
        originalStart: parseDateString('2026-06-25'),
        startAt: localMidnight('2026-06-25'),
      },
      {
        originalStart: parseDateString('2026-06-24'),
        startAt: localMidnight('2026-06-24'),
      },
    ]);
    // nothing listed around now: the one a picker links
    const ended = allDaySeries(
      'evt_old',
      parseDateString('2026-01-05'),
      parseDateString('2026-01-06'),
      'RRULE:FREQ=DAILY;COUNT=2',
    );
    expect(meetingsToMention(ended, [], now)).toEqual([
      {
        originalStart: parseDateString('2026-01-06'),
        startAt: localMidnight('2026-01-06'),
      },
    ]);
  });
});
