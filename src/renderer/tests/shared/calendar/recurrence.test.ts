import { afterEach, describe, expect, it } from 'vitest';
import type { Event } from '@common/types';
import { occurrencesBetween } from '@renderer/shared/lib/calendar';
import { allDaySeries, event, id, localMidnight, timedSeries } from '../../fixtures/calendar';

// occurrencesBetween, which the calendar's grid, Home and the agenda all draw from (the grid as
// toEventInputs' inputs), in several system zones: every occurrence at the instant core expects,
// since an occurrence edit names one by its start. Pins where they are drawn across DST changes,
// which is where core resolves local times (core/events/recurrence.ts): 9:00 stays 9:00, a skipped
// time moves forward by the change, and of a repeated one the first. The expected starts were
// checked against FullCalendar's own RRule expansion while it drew series.

const ZONES = ['America/Toronto', 'Europe/London', 'Asia/Tokyo', 'UTC'];

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

function occurrences(events: Event[], start: Date, end: Date) {
  return events
    .flatMap((e) => occurrencesBetween(e, start, end))
    .map((o) => ({ id: o.event.id, start: o.start.toISOString(), end: o.end.toISOString() }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

const starts = (list: { start: string }[]) => list.map((o) => o.start);

interface Case {
  name: string;
  events: () => Event[];
  range: [string, string];
  /** the starts expected, as instants */
  expected: string[];
}

const CASES: Case[] = [
  {
    name: "the spec's standup: Mon, Tue and Thu from the rule, Wed moved, Fri cancelled",
    events: () => {
      const seriesEvent = timedSeries(
        'standup',
        '2026-10-05T13:00:00Z',
        15,
        'America/Toronto',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        [new Date('2026-10-07T13:00:00Z'), new Date('2026-10-09T13:00:00Z')],
      );
      const moved = event({
        id: id('standup_oct7'),
        startAt: new Date('2026-10-07T14:00:00Z'),
        endAt: new Date('2026-10-07T14:15:00Z'),
        seriesId: seriesEvent.id,
        originalStartAt: new Date('2026-10-07T13:00:00Z'),
      });
      return [seriesEvent, moved];
    },
    range: ['2026-10-05T00:00:00Z', '2026-10-12T12:00:00Z'],
    expected: [
      '2026-10-05T13:00:00.000Z',
      '2026-10-06T13:00:00.000Z',
      '2026-10-07T14:00:00.000Z',
      '2026-10-08T13:00:00.000Z',
    ],
  },
  {
    name: 'a 9:00 series stays at 9:00 across the change to standard time, EXDATEs on both sides',
    events: () => [
      timedSeries(
        'dst',
        '2026-10-26T13:00:00Z',
        15,
        'America/Toronto',
        'RRULE:FREQ=DAILY;COUNT=10',
        [new Date('2026-10-28T13:00:00Z'), new Date('2026-11-03T14:00:00Z')],
      ),
    ],
    range: ['2026-10-25T12:00:00Z', '2026-11-08T12:00:00Z'],
    expected: [
      '2026-10-26T13:00:00.000Z',
      '2026-10-27T13:00:00.000Z',
      '2026-10-29T13:00:00.000Z',
      '2026-10-30T13:00:00.000Z',
      '2026-10-31T13:00:00.000Z',
      '2026-11-01T14:00:00.000Z',
      '2026-11-02T14:00:00.000Z',
      '2026-11-04T14:00:00.000Z',
    ],
  },
  {
    name: 'a 2:30 series on the night 2:00 jumps to 3:00 is drawn at 3:30',
    events: () => [
      timedSeries(
        'skip',
        '2026-03-06T07:30:00Z',
        30,
        'America/Toronto',
        'RRULE:FREQ=DAILY;COUNT=4',
      ),
    ],
    range: ['2026-03-05T12:00:00Z', '2026-03-10T12:00:00Z'],
    expected: [
      '2026-03-06T07:30:00.000Z',
      '2026-03-07T07:30:00.000Z',
      '2026-03-08T07:30:00.000Z', // 3:30 EDT
      '2026-03-09T06:30:00.000Z',
    ],
  },
  {
    name: 'a 1:30 series on the night 1:00 to 2:00 repeats is drawn at the first 1:30',
    events: () => [
      timedSeries(
        'repeat',
        '2026-10-30T05:30:00Z',
        30,
        'America/Toronto',
        'RRULE:FREQ=DAILY;COUNT=4',
      ),
    ],
    range: ['2026-10-29T12:00:00Z', '2026-11-03T12:00:00Z'],
    expected: [
      '2026-10-30T05:30:00.000Z',
      '2026-10-31T05:30:00.000Z',
      '2026-11-01T05:30:00.000Z', // 1:30 EDT
      '2026-11-02T06:30:00.000Z',
    ],
  },
  {
    name: "a provider's UTC UNTIL is an instant, and UTC and other-zone EXDATEs exclude",
    events: () => [
      timedSeries(
        'google',
        '2026-10-26T13:00:00Z',
        30,
        'America/Toronto',
        [
          // the last occurrence starts at 14:00Z on 1 November; 2 November's is a second late
          'RRULE:FREQ=DAILY;UNTIL=20261102T135959Z',
          'EXDATE:20261027T130000Z',
          'EXDATE;TZID=Europe/London:20261029T130000',
        ].join('\n'),
      ),
    ],
    range: ['2026-10-25T12:00:00Z', '2026-11-08T12:00:00Z'],
    expected: [
      '2026-10-26T13:00:00.000Z',
      '2026-10-28T13:00:00.000Z',
      '2026-10-30T13:00:00.000Z',
      '2026-10-31T13:00:00.000Z',
      '2026-11-01T14:00:00.000Z',
    ],
  },
  {
    name: 'RDATE adds, EXRULE removes, and two RRULEs both make occurrences',
    events: () => [
      timedSeries(
        'lines',
        '2026-10-26T13:00:00Z',
        15,
        'America/Toronto',
        [
          'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3',
          'RRULE:FREQ=WEEKLY;BYDAY=WE;COUNT=2',
          'RDATE;TZID=America/Toronto:20261030T090000',
          'EXRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
        ].join('\n'),
      ),
    ],
    range: ['2026-10-25T12:00:00Z', '2026-11-15T12:00:00Z'],
    expected: [
      '2026-10-28T13:00:00.000Z',
      '2026-10-30T13:00:00.000Z',
      '2026-11-02T14:00:00.000Z',
      '2026-11-04T14:00:00.000Z',
    ],
  },
  {
    name: 'a series whose zone is not the system’s keeps its own local time',
    events: () => [
      timedSeries('tokyo', '2026-10-26T00:00:00Z', 60, 'Asia/Tokyo', 'RRULE:FREQ=DAILY;COUNT=3'),
    ],
    range: ['2026-10-25T00:00:00Z', '2026-10-30T00:00:00Z'],
    expected: ['2026-10-26T00:00:00.000Z', '2026-10-27T00:00:00.000Z', '2026-10-28T00:00:00.000Z'],
  },
];

/** An all-day series by its dates, with an EXDATE, an RDATE and an exdate */
const allDay = () =>
  allDaySeries(
    'allday',
    '2026-10-26',
    '2026-10-28',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,TH;COUNT=6\nEXDATE;VALUE=DATE:20261029\nRDATE;VALUE=DATE:20261031',
    ['2026-11-05'],
  );

describe('occurrencesBetween', () => {
  for (const zone of ZONES) {
    describe(`with the system in ${zone}`, () => {
      for (const c of CASES) {
        it(c.name, () => {
          process.env.TZ = zone;
          const events = c.events();
          const start = new Date(c.range[0]);
          const end = new Date(c.range[1]);
          expect(starts(occurrences(events, start, end))).toEqual(c.expected);
        });
      }

      it('starts an all-day occurrence at local midnight of its date, for its length in days', () => {
        process.env.TZ = zone;
        const list = occurrencesBetween(
          allDay(),
          localMidnight('2026-10-25'),
          localMidnight('2026-11-14'),
        );
        expect(list.map((o) => [o.start, o.end])).toEqual(
          [
            ['2026-10-26', '2026-10-28'],
            ['2026-10-31', '2026-11-02'],
            ['2026-11-02', '2026-11-04'],
            ['2026-11-09', '2026-11-11'],
            ['2026-11-12', '2026-11-14'],
          ].map(([a, b]) => [localMidnight(a), localMidnight(b)]),
        );
      });
    });
  }

  it('returns a one-off event when it overlaps the range, and nothing otherwise', () => {
    const one = event({
      id: id('one'),
      startAt: new Date('2026-10-05T13:00:00Z'),
      endAt: new Date('2026-10-05T14:00:00Z'),
    });
    expect(
      occurrencesBetween(one, new Date('2026-10-05T13:30:00Z'), new Date('2026-10-06T00:00:00Z')),
    ).toEqual([{ event: one, start: one.startAt, end: one.endAt, originalStart: one.startAt }]);
    expect(
      occurrencesBetween(one, new Date('2026-10-05T14:00:00Z'), new Date('2026-10-06T00:00:00Z')),
    ).toEqual([]);
  });

  it('lists only the occurrences overlapping the range, including one that started before it', () => {
    const series = timedSeries(
      'long',
      '2026-10-05T13:00:00Z',
      120,
      'America/Toronto',
      'RRULE:FREQ=DAILY',
    );
    const list = occurrencesBetween(
      series,
      new Date('2026-10-07T14:00:00Z'),
      new Date('2026-10-08T14:00:00Z'),
    );
    expect(list.map((o) => o.start.toISOString())).toEqual([
      '2026-10-07T13:00:00.000Z',
      '2026-10-08T13:00:00.000Z',
    ]);
  });

  it('treats a series rrule cannot read as its first occurrence', () => {
    const series = timedSeries(
      'bad',
      '2026-10-05T13:00:00Z',
      30,
      'America/Toronto',
      'RRULE:FREQ=DAILY;BYDAY=XX',
    );
    expect(
      occurrencesBetween(
        series,
        new Date('2026-10-01T00:00:00Z'),
        new Date('2026-10-31T00:00:00Z'),
      ),
    ).toEqual([
      { event: series, start: series.startAt, end: series.endAt, originalStart: series.startAt },
    ]);
  });
});
