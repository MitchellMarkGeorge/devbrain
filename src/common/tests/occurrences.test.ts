import { afterEach, describe, expect, it } from 'vitest';
import { occurrenceBefore, occurrenceToLink, occurrenceToOpen } from '../occurrences';
import type { Event } from '../types';

// The occurrence a series opens on when nothing names one, and the one a picker links
// (docs/calendar/occurrence-links.md).

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe('the occurrence a series opens on, and the one a picker links', () => {
  // a weekly 30-minute 1:1, Tuesdays 14:00Z from 2 June 2026
  const START = new Date('2026-06-02T14:00:00Z');
  const week = (n: number) => new Date(START.getTime() + n * 7 * 24 * 60 * 60 * 1000);
  const series = (extra: Partial<Event> = {}): Event =>
    ({
      id: 'evt_1on1',
      startAt: START,
      endAt: new Date(START.getTime() + 30 * 60 * 1000),
      allDay: false,
      startDate: null,
      endDate: null,
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
      exdates: [],
      overrideStarts: [],
      external: null,
      ...extra,
    }) as Event;
  const at = (iso: string) => new Date(iso);

  it('opens on the next occurrence, one in progress, or the last once the series has ended', () => {
    // Monday 22 June: the next is Tuesday 23 June
    expect(occurrenceToOpen(series(), at('2026-06-22T09:00:00Z'))).toEqual(week(3));
    // during Tuesday's occurrence: that one
    expect(occurrenceToOpen(series(), at('2026-06-23T14:10:00Z'))).toEqual(week(3));
    // just after it: the next week's
    expect(occurrenceToOpen(series(), at('2026-06-23T14:31:00Z'))).toEqual(week(4));
    // a series of four occurrences, ended: its last
    expect(
      occurrenceToOpen(
        series({ recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=4' }),
        at('2026-09-01T00:00:00Z'),
      ),
    ).toEqual(week(3));
    // a cancelled occurrence is passed over
    expect(occurrenceToOpen(series({ exdates: [week(3)] }), at('2026-06-22T09:00:00Z'))).toEqual(
      week(4),
    );
    // a series not begun: its first
    expect(occurrenceToOpen(series(), at('2026-05-01T00:00:00Z'))).toEqual(START);
  });

  it("links today's occurrence, else the latest before today, else the next", () => {
    process.env.TZ = 'UTC';
    // Tuesday 23 June, before the occurrence: today's
    expect(occurrenceToLink(series(), at('2026-06-23T08:00:00Z'))).toEqual(week(3));
    // Thursday 25 June: Tuesday's
    expect(occurrenceToLink(series(), at('2026-06-25T08:00:00Z'))).toEqual(week(3));
    // before the series begins: its first
    expect(occurrenceToLink(series(), at('2026-05-01T00:00:00Z'))).toEqual(START);
    // today's cancelled: the week before
    expect(occurrenceToLink(series({ exdates: [week(3)] }), at('2026-06-23T08:00:00Z'))).toEqual(
      week(2),
    );
  });

  it('counts an override, which exdates also lists', () => {
    process.env.TZ = 'UTC';
    // 23 June edited (a row), 30 June cancelled
    const edited = series({ exdates: [week(3), week(4)], overrideStarts: [week(3)] });
    expect(occurrenceToLink(edited, at('2026-06-23T08:00:00Z'))).toEqual(week(3));
    expect(occurrenceToOpen(edited, at('2026-06-22T09:00:00Z'))).toEqual(week(3));
    // after the edited one, the cancelled one is passed over
    expect(occurrenceToOpen(edited, at('2026-06-24T09:00:00Z'))).toEqual(week(5));
  });

  it('finds the occurrence before: the latest earlier one not cancelled, overrides counted', () => {
    expect(occurrenceBefore(series(), week(3))).toEqual(week(2));
    // the week before cancelled: the one before it
    expect(occurrenceBefore(series({ exdates: [week(2)] }), week(3))).toEqual(week(1));
    // the week before is an override (moved or edited): still an occurrence
    expect(
      occurrenceBefore(series({ exdates: [week(2)], overrideStarts: [week(2)] }), week(3)),
    ).toEqual(week(2));
    // the first occurrence has none, nor has a one-off
    expect(occurrenceBefore(series(), START)).toBeUndefined();
    expect(occurrenceBefore(series({ exdates: [START] }), week(1))).toBeUndefined();
    expect(occurrenceBefore(series({ recurrenceRule: null }), week(1))).toBeUndefined();
    // more than a year back is still found
    const yearly = series({
      recurrenceRule: 'RRULE:FREQ=YEARLY',
      exdates: [at('2027-06-02T14:00:00Z')],
    });
    expect(occurrenceBefore(yearly, at('2028-06-02T14:00:00Z'))).toEqual(START);
  });

  it("is a one-off's start, or the series' own when its rule can't be expanded", () => {
    const now = at('2026-06-22T09:00:00Z');
    expect(occurrenceToOpen(series({ recurrenceRule: null }), now)).toEqual(START);
    expect(occurrenceToLink(series({ recurrenceRule: 'RRULE:FREQ=NONSENSE' }), now)).toEqual(START);
  });
});
