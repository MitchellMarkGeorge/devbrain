import { describe, it, expect } from 'vitest';
import { onlyEndChanged, seriesHasStart, startsAfterEnd } from '../../events/recurrence';
import { parseDateString } from '@common/dates';
import type { SeriesTiming } from '@common/recurrence';

// Google keeps a series' exceptions when only its end changes, and discards them for any other
// change to its rule (docs/calendar/occurrence-links.md, "A synced series changing in Google").

describe('onlyEndChanged', () => {
  it('is true when only UNTIL or COUNT is added, changed or dropped', () => {
    const weekly = 'RRULE:FREQ=WEEKLY;BYDAY=TU';
    expect(onlyEndChanged(weekly, 'RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261229T045959Z')).toBe(true);
    expect(
      onlyEndChanged('RRULE:FREQ=WEEKLY;COUNT=6', 'RRULE:FREQ=WEEKLY;UNTIL=20261229T045959Z'),
    ).toBe(true);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY;COUNT=6', 'RRULE:FREQ=WEEKLY;COUNT=3')).toBe(true);
    // the parts in another order are the same rule
    expect(onlyEndChanged(weekly, 'RRULE:BYDAY=TU;FREQ=WEEKLY;COUNT=2')).toBe(true);
    // EXDATE lines kept as they were
    expect(
      onlyEndChanged(
        `${weekly}\nEXDATE:20261215T153000Z`,
        `${weekly};COUNT=4\nEXDATE:20261215T153000Z`,
      ),
    ).toBe(true);
  });

  it('is false for any other change', () => {
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=WEEKLY;INTERVAL=2')).toBe(false);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY;BYDAY=TU', 'RRULE:FREQ=WEEKLY;BYDAY=WE')).toBe(false);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=DAILY;COUNT=5')).toBe(false);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=WEEKLY\nEXDATE:20261215T153000Z')).toBe(
      false,
    );
  });

  it("is null for a rule it can't read", () => {
    expect(
      onlyEndChanged('RRULE:FREQ=WEEKLY\nRDATE:20261231T140000Z', 'RRULE:FREQ=WEEKLY'),
    ).toBeNull();
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=WEEKLY\nRRULE:FREQ=DAILY')).toBeNull();
  });
});

describe('startsAfterEnd', () => {
  const TORONTO = 'America/Toronto';
  // Tuesdays at 10:30 Toronto, from Dec 8
  const timed: SeriesTiming = {
    startAt: new Date('2026-12-08T15:30:00Z'),
    allDay: false,
    startDate: null,
    timeZone: TORONTO,
  };

  it('is the first start past an UNTIL, and the one after it', () => {
    expect(startsAfterEnd('RRULE:FREQ=WEEKLY;UNTIL=20261229T045959Z', timed)?.then).toEqual(
      new Date('2027-01-05T15:30:00Z'),
    );
    expect(startsAfterEnd('RRULE:FREQ=WEEKLY;UNTIL=20261229T045959Z', timed)?.last).toEqual(
      new Date('2026-12-22T15:30:00Z'),
    );
    expect(startsAfterEnd('RRULE:FREQ=WEEKLY;UNTIL=20261229T045959Z', timed)?.at).toEqual(
      new Date('2026-12-29T15:30:00Z'),
    );
  });

  it('is the first start past a COUNT', () => {
    expect(startsAfterEnd('RRULE:FREQ=WEEKLY;COUNT=3', timed)?.at).toEqual(
      new Date('2026-12-29T15:30:00Z'),
    );
  });

  it('keeps the local time across a DST change', () => {
    // Tuesdays at 10:30 Toronto from Oct 6, four of them to Oct 27: the next, Nov 3, is after
    // the clocks go back, so 15:30Z
    const october = { ...timed, startAt: new Date('2026-10-06T14:30:00Z') };
    expect(startsAfterEnd('RRULE:FREQ=WEEKLY;COUNT=4', october)?.at).toEqual(
      new Date('2026-11-03T15:30:00Z'),
    );
  });

  it('is a local midnight for an all-day series', () => {
    const allDay: SeriesTiming = {
      startAt: new Date(2026, 11, 7),
      allDay: true,
      startDate: parseDateString('2026-12-07'),
      timeZone: null,
    };
    expect(startsAfterEnd('RRULE:FREQ=DAILY;UNTIL=20261209', allDay)?.at).toEqual(
      new Date(2026, 11, 10),
    );
  });

  it('is null for a rule without an end, or one it cannot read', () => {
    expect(startsAfterEnd('RRULE:FREQ=WEEKLY', timed)).toBeNull();
    expect(startsAfterEnd('RRULE:FREQ=WEEKLY;COUNT=2\nRDATE:20261230T153000Z', timed)).toBeNull();
  });
});

describe('seriesHasStart', () => {
  // Tuesdays at 10:30 Toronto, from Dec 8
  const series: SeriesTiming & { recurrenceRule: string | null } = {
    startAt: new Date('2026-12-08T15:30:00Z'),
    allDay: false,
    startDate: null,
    timeZone: 'America/Toronto',
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
  };

  it('is whether the rule makes a meeting there', () => {
    expect(seriesHasStart(series, new Date('2026-12-15T15:30:00Z'))).toBe(true);
    expect(seriesHasStart(series, new Date('2026-12-15T16:00:00Z'))).toBe(false);
  });

  it('is false without a rule, and true for a rule it cannot read', () => {
    const at = new Date('2026-12-15T15:30:00Z');
    expect(seriesHasStart({ ...series, recurrenceRule: null }, at)).toBe(false);
    expect(seriesHasStart({ ...series, recurrenceRule: 'RRULE:FREQ=NEVER' }, at)).toBe(true);
  });
});
