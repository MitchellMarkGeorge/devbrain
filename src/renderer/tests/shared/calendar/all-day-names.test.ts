import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import type { EventInstance } from '@common/types';
import { occurrenceBefore, occurrenceToLink, occurrenceToOpen } from '@common/occurrences';
import {
  eventRefOf,
  planDelete,
  planEdit,
  seriesOccurrenceOf,
} from '@renderer/features/calendar/lib/occurrence';
import { entityLink, eventEntityRef, instanceSummary } from '@renderer/shared/lib/entities';
import {
  eventLinkOf,
  instanceLink,
  linkRange,
  occurrencesToPick,
} from '@renderer/shared/lib/calendar/link-occurrences';
import { meetingsOf } from '@renderer/shared/hooks/use-workspace-editor-host';
import { asksInstance, occurrenceStartOf } from '@renderer/sheets/event-target';
import { carriedFrom } from '@renderer/sheets/EventCarriedTasks';
import { allDaySeries, event, id, localMidnight } from '../../fixtures/calendar';

// An all-day occurrence is named by UTC midnight of its day (@common/all-day) and drawn at its
// local midnight. Each place the renderer turns one into the other, run west of UTC, where the name
// read as an instant is the evening of the day before (and so drawn, formatted or compared as one,
// a day early).

const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const name = (date: string) => new Date(`${date}T00:00:00.000Z`);
const day = (at: Date | null | undefined) =>
  at ? `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()} ${at.getHours()}:00` : at;

// a daily all-day series from Monday 22 June 2026; its Tuesday cancelled, its Wednesday edited
const series = () =>
  allDaySeries('evt_focus', '2026-06-22', '2026-06-23', 'RRULE:FREQ=DAILY', [
    name('2026-06-23'),
    name('2026-06-24'),
  ]);
const withOverride = () => ({ ...series(), overrideStarts: [name('2026-06-24')] });
const override = () =>
  event({
    id: id('evt_focus_wed'),
    title: 'Offsite',
    allDay: true,
    startDate: '2026-06-24',
    endDate: '2026-06-25',
    startAt: localMidnight('2026-06-24'),
    endAt: localMidnight('2026-06-25'),
    seriesId: id('evt_focus'),
    originalStartAt: name('2026-06-24'),
  });

describe('the occurrences rules, all-day', () => {
  it('pick an occurrence by its name, comparing where it is drawn with now', () => {
    // Thursday noon: Thursday's is in progress
    const now = new Date(2026, 5, 25, 12);
    expect(occurrenceToOpen(withOverride(), now)).toEqual(name('2026-06-25'));
    expect(occurrenceToLink(withOverride(), now)).toEqual(name('2026-06-25'));
    // Thursday's before is Wednesday's override; Tuesday's was cancelled
    expect(occurrenceBefore(withOverride(), name('2026-06-25'))).toEqual(name('2026-06-24'));
    expect(occurrenceBefore(withOverride(), name('2026-06-24'))).toEqual(name('2026-06-22'));
    expect(occurrenceBefore(withOverride(), name('2026-06-22'))).toBeUndefined();
  });
});

describe('the sheet, all-day', () => {
  it('names the occurrence by its day and draws it on that day', () => {
    const target = { event: series(), occurrenceStart: name('2026-06-26') };
    expect(seriesOccurrenceOf(target)).toEqual({
      seriesId: 'evt_focus',
      originalStartAt: name('2026-06-26'),
      start: localMidnight('2026-06-26'),
      end: localMidnight('2026-06-27'),
    });
    expect(eventRefOf(target)).toEqual({ eventId: 'evt_focus', originalStart: name('2026-06-26') });
    // a series named without a start: its first day's name
    expect(eventRefOf({ event: series() })).toEqual({
      eventId: 'evt_focus',
      originalStart: name('2026-06-22'),
    });
    // an override names its occurrence, and is drawn on its own day
    expect(seriesOccurrenceOf({ event: override() })).toMatchObject({
      originalStartAt: name('2026-06-24'),
      start: localMidnight('2026-06-24'),
    });
  });

  it('edits and deletes by the name, and moves "All events" by the days shown', () => {
    const target = { event: series(), occurrenceStart: name('2026-06-26') };
    expect(planEdit(target, 'this', { title: 'Deep work' })).toEqual({
      route: 'updateOccurrence',
      input: {
        seriesId: 'evt_focus',
        originalStartAt: name('2026-06-26'),
        scope: 'this',
        title: 'Deep work',
      },
    });
    expect(planDelete(target, 'following')).toEqual({
      route: 'deleteOccurrence',
      input: { seriesId: 'evt_focus', originalStartAt: name('2026-06-26'), scope: 'following' },
    });
    // Friday moved to Saturday: the series moves a day too
    expect(
      planEdit(target, 'all', { startDate: '2026-06-27', endDate: '2026-06-28' }, series()),
    ).toMatchObject({ input: { startDate: '2026-06-23', endDate: '2026-06-24' } });
  });

  it("reads the URL's start as the day's name, a link written as its local midnight too", () => {
    const now = new Date(2026, 5, 25, 12);
    expect(occurrenceStartOf(series(), name('2026-06-26').toISOString(), now)).toEqual(
      name('2026-06-26'),
    );
    expect(occurrenceStartOf(series(), localMidnight('2026-06-26').toISOString(), now)).toEqual(
      name('2026-06-26'),
    );
    expect(occurrenceStartOf(series(), undefined, now)).toEqual(name('2026-06-25'));
    // made by the rule: drawn from it; passed over: read as its link would be
    expect(asksInstance(series(), name('2026-06-26'))).toBe(false);
    expect(asksInstance(series(), name('2026-06-24'))).toBe(true);
  });

  it('offers a day still to come the tasks of the day before, by its name', () => {
    const occurrence = seriesOccurrenceOf({
      event: withOverride(),
      occurrenceStart: name('2026-06-26'),
    })!;
    // Thursday noon
    expect(carriedFrom(withOverride(), occurrence, new Date(2026, 5, 25, 12))).toEqual(
      name('2026-06-25'),
    );
    // Friday has started
    expect(carriedFrom(withOverride(), occurrence, new Date(2026, 5, 26, 1))).toBeUndefined();
  });
});

describe('opening and summarising an all-day occurrence', () => {
  it('opens a series on its day: the name in originalStart, the date param its day', () => {
    const ref = eventEntityRef(series(), new Date(2026, 5, 25, 12));
    expect(ref).toEqual({
      id: 'evt_focus',
      startAt: localMidnight('2026-06-25'),
      originalStart: name('2026-06-25'),
    });
    expect(entityLink('wsp_work' as WorkspaceId, ref)).toMatchObject({
      search: {
        date: '2026-06-25',
        sheet: 'evt_focus',
        originalStart: '2026-06-25T00:00:00.000Z',
      },
    });
  });

  it("summarises a link's instance by where core draws it, keeping the link's name", () => {
    const instance: EventInstance = {
      event: series(),
      start: localMidnight('2026-06-26'),
      end: localMidnight('2026-06-27'),
      cancelled: false,
    };
    expect(instanceSummary(instance, name('2026-06-26'))).toMatchObject({
      startAt: localMidnight('2026-06-26'),
      originalStart: name('2026-06-26'),
    });
  });
});

describe('link pickers and the "@" menu, all-day', () => {
  it('list each day where it is drawn, linking it by its name', () => {
    const now = new Date(2026, 5, 25, 12);
    const picked = occurrencesToPick([withOverride(), override()], linkRange(now)).filter(
      (instance) => instance.start < localMidnight('2026-06-27'),
    );
    expect(picked.map((instance) => [day(instance.start), instance.link])).toEqual([
      [
        '2026-6-22 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: name('2026-06-22') },
      ],
      // the override, on its own day, by its series and name
      [
        '2026-6-24 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: name('2026-06-24') },
      ],
      [
        '2026-6-25 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: name('2026-06-25') },
      ],
      [
        '2026-6-26 0:00',
        { linkedEventId: 'evt_focus', linkedEventOriginalStart: name('2026-06-26') },
      ],
    ]);
    expect(instanceLink(series(), name('2026-06-26'))).toEqual({
      linkedEventId: 'evt_focus',
      linkedEventOriginalStart: name('2026-06-26'),
    });
    expect(eventLinkOf(series(), now)).toEqual({
      linkedEventId: 'evt_focus',
      linkedEventOriginalStart: name('2026-06-25'),
    });
  });

  it('offers the "@" menu each day by its name, drawn on its day', () => {
    // Thursday noon: Thursday's, then Wednesday's override
    const now = new Date(2026, 5, 25, 12);
    expect(meetingsOf([withOverride(), override()], withOverride(), now)).toEqual([
      { originalStart: name('2026-06-25'), startAt: localMidnight('2026-06-25') },
      { originalStart: name('2026-06-24'), startAt: localMidnight('2026-06-24') },
    ]);
    // nothing listed around now: the one a picker links
    const ended = allDaySeries('evt_old', '2026-01-05', '2026-01-06', 'RRULE:FREQ=DAILY;COUNT=2');
    expect(meetingsOf([], ended, now)).toEqual([
      { originalStart: name('2026-01-06'), startAt: localMidnight('2026-01-06') },
    ]);
  });
});
