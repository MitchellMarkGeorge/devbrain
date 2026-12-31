import { afterEach, describe, expect, it } from 'vitest';
import type { EventInput } from '@fullcalendar/react';
import { EventKind, EventResponse, EventStatus } from '@common/types';
import { toEventInputs } from '@renderer/shared/lib/calendar';
import { spanDays } from '@renderer/shared/lib/calendar/event-input';
import { WORK, allDaySeries, event, id, timedSeries } from '../../fixtures/calendar';
import { parseDateString } from '@common/dates';

// toEventInputs against docs/calendar/fullcalendar-adapter.md: one input per event, and per
// occurrence of a series in the days shown. How a rule is read (a provider's UTC values, DST) is
// occurrencesBetween's, tested in recurrence.test.ts.

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

/** Mon 5 Oct to Mon 12 Oct 2026, in UTC: the week of the spec's standup, wherever the system is */
const WEEK = { start: new Date('2026-10-05T00:00:00Z'), end: new Date('2026-10-12T12:00:00Z') };

// no key FullCalendar would refine into "undefined"
function expectNoUndefined(input: object) {
  for (const [key, value] of Object.entries(input)) {
    expect(value, key).not.toBeUndefined();
  }
}

const one = (inputs: EventInput[]) => {
  expect(inputs).toHaveLength(1);
  return inputs[0];
};

describe('toEventInputs', () => {
  it("maps the spec's example: a standup with a moved and a cancelled occurrence", () => {
    // Mon 5 Oct to Fri 9 Oct 2026, 9:00 Toronto (EDT, 13:00Z); Wednesday's moved to 10:00
    const seriesEvent = {
      ...timedSeries(
        'evt_standup',
        '2026-10-05T13:00:00Z',
        15,
        'America/Toronto',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        [new Date('2026-10-07T13:00:00Z'), new Date('2026-10-09T13:00:00Z')],
      ),
      title: 'Standup',
    };
    const moved = event({
      id: id('evt_standup_oct7'),
      startAt: new Date('2026-10-07T14:00:00Z'),
      endAt: new Date('2026-10-07T14:15:00Z'),
      seriesId: seriesEvent.id,
      originalStartAt: new Date('2026-10-07T13:00:00Z'),
    });

    for (const tz of ['America/Toronto', 'Asia/Tokyo']) {
      process.env.TZ = tz;
      const inputs = toEventInputs(seriesEvent, WORK, WEEK);
      // Monday, Tuesday and Thursday from the rule, each its own input naming the series
      expect(inputs.map((input) => (input.start as Date).toISOString())).toEqual([
        '2026-10-05T13:00:00.000Z',
        '2026-10-06T13:00:00.000Z',
        '2026-10-08T13:00:00.000Z',
      ]);
      for (const input of inputs) {
        expect(input).toMatchObject({ title: 'Standup', allDay: false });
        // an id of its own: FullCalendar draws inputs sharing one as one
        expect(input.id).toBe(`evt_standup@${(input.start as Date).toISOString()}`);
        expect((input.end as Date).getTime() - (input.start as Date).getTime()).toBe(15 * 60_000);
        expect(input.extendedProps).toMatchObject({ occurrenceOf: 'evt_standup', recurring: true });
        // nothing FullCalendar would drag as one with the others
        expect('groupId' in input || 'rrule' in input).toBe(false);
        expectNoUndefined(input);
      }
    }
    const input = one(toEventInputs(moved, WORK, WEEK));
    expect(input).toMatchObject({
      id: 'evt_standup_oct7',
      title: 'Standup',
      start: new Date('2026-10-07T14:00:00Z'),
      end: new Date('2026-10-07T14:15:00Z'),
      allDay: false,
    });
    expect('groupId' in input).toBe(false);
    expect(input.extendedProps).toMatchObject({
      seriesId: 'evt_standup',
      originalStartAt: new Date('2026-10-07T13:00:00Z'),
      recurring: false,
    });
    expect(input.extendedProps!.occurrenceOf).toBeUndefined();
    expectNoUndefined(input);
  });

  it("passes an all-day one-off's dates through as text", () => {
    const holiday = event({
      id: id('evt_holiday'),
      title: 'Canada Day',
      allDay: true,
      startDate: parseDateString('2026-07-01'),
      endDate: parseDateString('2026-07-02'),
      startAt: new Date(2026, 6, 1),
      endAt: new Date(2026, 6, 2),
    });
    const input = one(toEventInputs(holiday, WORK, WEEK));
    expect(input).toMatchObject({
      id: 'evt_holiday',
      start: '2026-07-01',
      end: '2026-07-02',
      allDay: true,
    });
    expectNoUndefined(input);
  });

  it("draws an all-day series' occurrences as dates, each as long as the first", () => {
    const series = allDaySeries(
      'evt_offsite',
      '2026-10-05',
      '2026-10-07',
      'RRULE:FREQ=WEEKLY;COUNT=4\nEXDATE;VALUE=DATE:20261019',
      ['2026-10-12'],
    );
    const month = { start: new Date(2026, 9, 1), end: new Date(2026, 10, 1) };
    expect(
      toEventInputs(series, WORK, month).map((input) => [input.start, input.end, input.allDay]),
    ).toEqual([
      ['2026-10-05', '2026-10-07', true],
      ['2026-10-26', '2026-10-28', true],
    ]);
  });

  it('draws only the occurrences in the days shown', () => {
    const series = timedSeries(
      'evt_daily',
      '2026-10-01T13:00:00Z',
      30,
      'America/Toronto',
      'RRULE:FREQ=DAILY',
    );
    const day = { start: new Date('2026-10-07T04:00:00Z'), end: new Date('2026-10-08T04:00:00Z') };
    expect(toEventInputs(series, WORK, day).map((input) => input.start)).toEqual([
      new Date('2026-10-07T13:00:00Z'),
    ]);
  });

  it("ignores a provider's DTSTART, starting from startAt", () => {
    const series = timedSeries(
      'evt_dtstart',
      '2026-10-05T13:00:00Z',
      30,
      'America/Toronto',
      'DTSTART:20200101T000000Z\nRRULE:FREQ=DAILY;COUNT=2',
    );
    expect(toEventInputs(series, WORK, WEEK).map((input) => input.start)).toEqual([
      new Date('2026-10-05T13:00:00Z'),
      new Date('2026-10-06T13:00:00Z'),
    ]);
  });

  it('draws a series rrule cannot read as its first occurrence', () => {
    const series = timedSeries(
      'evt_bad',
      '2026-10-05T13:00:00Z',
      30,
      'America/Toronto',
      'RRULE:FREQ=DAILY;BYDAY=XX',
    );
    expect(one(toEventInputs(series, WORK, WEEK))).toMatchObject({
      start: series.startAt,
      end: series.endAt,
    });
  });

  it("colours the event with its own colour, or else its calendar's, when valid", () => {
    const at = { id: id('e'), startAt: new Date(), endAt: new Date() };
    const input = (fields = {}, calendar = WORK) =>
      one(toEventInputs(event({ ...at, ...fields }), calendar, WEEK));
    expect(input({ color: '#ff0000' }).color).toBe('#ff0000');
    // the calendar's, when the event has none or an unsafe one
    expect(input().color).toBe('#22c55e');
    expect(input({ color: 'red;}' }).color).toBe('#22c55e');
    expect(input({ color: '#22C55E' }).color).toBe('#22c55e');
    // neither is a colour: left out, never set to something a style could not take
    expect('color' in input({}, { ...WORK, color: 'url(x)' })).toBe(false);
    expect('color' in input({}, { ...WORK, color: null })).toBe(false);
  });

  it('makes a synced event read-only and leaves a local one to the grid', () => {
    const at = { id: id('e'), startAt: new Date(), endAt: new Date() };
    const external = {
      provider: 'google',
      state: 'linked',
      key: null,
      url: 'https://calendar.google.com/event?eid=1',
      statusLabel: null,
      priorityLabel: null,
      lastSyncedAt: new Date(),
    } as never;
    const synced = one(toEventInputs(event({ ...at, external }), WORK, WEEK));
    expect(synced.editable).toBe(false);
    expect('editable' in one(toEventInputs(event(at), WORK, WEEK))).toBe(false);
    // the URL travels in extendedProps, never as `url`, which FullCalendar would navigate to
    expect('url' in synced).toBe(false);
  });

  it('puts the display hints in extendedProps', () => {
    const at = { id: id('e'), startAt: new Date(), endAt: new Date() };
    const props = (fields = {}) =>
      one(toEventInputs(event({ ...at, ...fields }), WORK, WEEK)).extendedProps;
    expect(
      props({
        kind: EventKind.FOCUS_TIME,
        status: EventStatus.TENTATIVE,
        meetingUrl: 'https://meet.example.com/x',
      }),
    ).toMatchObject({ kind: 'focus', tentative: true, declined: false, meeting: true });
    expect(
      props({ kind: EventKind.OUT_OF_OFFICE, response: EventResponse.DECLINED }),
    ).toMatchObject({ kind: 'out-of-office', tentative: false, declined: true, meeting: false });
    expect(props({ response: EventResponse.TENTATIVE })).toMatchObject({
      kind: 'event',
      tentative: true,
    });
  });
});

// A timed event a day or longer is drawn across its days, as Google Calendar draws it: a
// company's holidays, each a day in its own country's zone, were full-height columns on the hours
describe('a timed event a day or longer', () => {
  it('is drawn across the days it touches, with its instants handed on', () => {
    process.env.TZ = 'America/Toronto';
    // Boxing Day in Germany: midnight to midnight in Berlin, 6 PM to 6 PM in Toronto
    const holiday = event({
      id: id('evt_holiday'),
      startAt: new Date('2026-12-27T23:00:00Z'),
      endAt: new Date('2026-12-28T23:00:00Z'),
      external: { provider: 'google-calendar' } as never,
    });
    const input = one(toEventInputs(holiday, WORK, WEEK));
    expect(input).toMatchObject({
      allDay: true,
      start: '2026-12-27',
      end: '2026-12-29',
      editable: false,
    });
    expect(input.extendedProps?.timed).toEqual({ start: holiday.startAt, end: holiday.endAt });
    expectNoUndefined(input);
  });

  it('ends with the day before a midnight it ends at', () => {
    process.env.TZ = 'America/Toronto';
    expect(spanDays(new Date('2026-12-28T05:00:00Z'), new Date('2026-12-30T05:00:00Z'))).toEqual({
      start: '2026-12-28',
      end: '2026-12-30',
    });
  });

  it('leaves a shorter one on the hours, overnight too', () => {
    process.env.TZ = 'America/Toronto';
    const late = event({
      id: id('evt_late'),
      startAt: new Date('2026-12-28T23:00:00Z'),
      endAt: new Date('2026-12-29T22:59:00Z'),
    });
    const input = one(toEventInputs(late, WORK, WEEK));
    expect(input.allDay).toBe(false);
    expect(input.start).toEqual(late.startAt);
    expect(input.extendedProps?.timed).toBeUndefined();
    expect(input).not.toHaveProperty('editable');
  });

  it("draws a series' occurrences so too, each still named by its start", () => {
    process.env.TZ = 'America/Toronto';
    // every Monday for a day and a half
    const series = timedSeries(
      'evt_long',
      '2026-10-05T13:00:00Z',
      36 * 60,
      'America/Toronto',
      'RRULE:FREQ=WEEKLY;BYDAY=MO',
    );
    const input = one(toEventInputs(series, WORK, WEEK));
    expect(input).toMatchObject({ allDay: true, start: '2026-10-05', end: '2026-10-07' });
    expect(input.extendedProps).toMatchObject({
      occurrenceOf: series.id,
      timed: { start: new Date('2026-10-05T13:00:00Z'), end: new Date('2026-10-07T01:00:00Z') },
    });
  });
});
