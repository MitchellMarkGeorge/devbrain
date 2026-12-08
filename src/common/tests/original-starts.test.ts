import { afterEach, describe, expect, it } from 'vitest';
import {
  type AllDayFields,
  compareOriginalStarts,
  originalStartToDate,
  originalStartFromDate,
  originalStartKey,
  originalStartSchema,
  formatOriginalStart,
  isDayStart,
  originalStartOf,
  parseOriginalStart,
  sameOriginalStart,
} from '../original-starts';
import { parseDateString as day } from '@common/dates';

// Original starts: a day identifies an all-day occurrence, an instant a timed one, under zones west and
// east of UTC, at UTC, and either side of the date line.

const ZONES = [
  'America/Los_Angeles',
  'Asia/Tokyo',
  'UTC',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
];

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const localMidnight = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
};

for (const zone of ZONES) {
  describe(`with the system in ${zone}`, () => {
    it('converts a day to its local midnight, and an instant to itself', () => {
      process.env.TZ = zone;
      expect(originalStartToDate(day('2026-06-05'))).toEqual(localMidnight('2026-06-05'));
      const at = new Date('2026-06-05T14:30:00Z');
      expect(originalStartToDate(at)).toBe(at);
    });

    it('never takes a day for an instant, its midnight included', () => {
      process.env.TZ = zone;
      expect(sameOriginalStart(day('2026-06-05'), day('2026-06-05'))).toBe(true);
      expect(sameOriginalStart(day('2026-06-05'), day('2026-06-06'))).toBe(false);
      expect(sameOriginalStart(day('2026-06-05'), localMidnight('2026-06-05'))).toBe(false);
      expect(
        sameOriginalStart(new Date('2026-06-05T14:30:00Z'), new Date('2026-06-05T14:30:00Z')),
      ).toBe(true);
      expect(originalStartKey(day('2026-06-05'))).not.toBe(
        originalStartKey(localMidnight('2026-06-05')),
      );
      expect(originalStartKey(new Date(1000))).toBe(originalStartKey(new Date(1000)));
    });

    it('sorts by the time each is shown at, a day before an instant at its midnight', () => {
      process.env.TZ = zone;
      const nine = new Date(localMidnight('2026-06-05').getTime() + 9 * 3600_000);
      const sorted = [nine, day('2026-06-06'), localMidnight('2026-06-05'), day('2026-06-05')].sort(
        compareOriginalStarts,
      );
      expect(sorted).toEqual([
        day('2026-06-05'),
        localMidnight('2026-06-05'),
        nine,
        day('2026-06-06'),
      ]);
    });

    it("gives an event's own start as its day when it is all-day, else as its instant", () => {
      process.env.TZ = zone;
      const allDay: AllDayFields & { startAt: Date } = {
        allDay: true,
        startDate: day('2026-06-01'),
        // written in another zone: not this one's local midnight
        startAt: new Date('2026-05-31T15:00:00Z'),
      };
      const timed: AllDayFields & { startAt: Date } = {
        allDay: false,
        startDate: null,
        startAt: new Date('2026-06-01T16:00:00Z'),
      };
      expect(originalStartOf(allDay)).toBe(day('2026-06-01'));
      expect(originalStartOf(timed)).toBe(timed.startAt);
      expect(originalStartFromDate(true, localMidnight('2026-06-04'))).toBe(day('2026-06-04'));
      const at = new Date('2026-06-04T16:00:00Z');
      expect(originalStartFromDate(false, at)).toBe(at);
    });
  });
}

describe('as an input', () => {
  it('takes an instant or a real day, and nothing else', () => {
    expect(originalStartSchema.parse('2026-06-05')).toBe('2026-06-05');
    const at = new Date('2026-06-05T14:30:00Z');
    expect(originalStartSchema.parse(at)).toBe(at);
    for (const value of ['2026-02-30', '2026-06-05T00:00:00Z', 20260605, null]) {
      expect(originalStartSchema.safeParse(value).success).toBe(false);
    }
    expect(isDayStart(day('2026-06-05'))).toBe(true);
    expect(isDayStart(at)).toBe(false);
  });
});

describe('as text', () => {
  it('writes a day as it is and an instant in fixed-width ISO UTC, and reads both back', () => {
    const at = new Date(Date.UTC(2026, 5, 16, 14, 30, 0, 7));
    expect(formatOriginalStart(day('2026-06-05'))).toBe(day('2026-06-05'));
    expect(formatOriginalStart(at)).toBe('2026-06-16T14:30:00.007Z');
    expect(parseOriginalStart('2026-06-05')).toBe('2026-06-05');
    expect(parseOriginalStart(formatOriginalStart(at))).toEqual(at);
  });

  it('sorts each kind in time order as text', () => {
    const instants = [0, 999, 1_000, 86_400_000, Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31, 23)];
    const texts = instants.map((ms) => formatOriginalStart(new Date(ms)));
    expect([...texts].sort()).toEqual(texts);
    expect(['2026-12-01', '2026-01-31', '2025-12-31'].sort()).toEqual([
      '2025-12-31',
      '2026-01-31',
      '2026-12-01',
    ]);
  });

  it('refuses any other text', () => {
    for (const text of [
      '',
      '2026-02-30',
      '2026-6-5',
      '2026-06-05T14:30:00Z',
      '2026-06-05T14:30:00.000',
      '2026-06-05 14:30:00.000Z',
      '2026-06-05T25:30:00.000Z',
      '2026-06-05T24:00:00.000Z',
      '2026-06-05T14:60:00.000Z',
      '2026-02-30T14:30:00.000Z',
      '1780000000000',
    ]) {
      expect(() => parseOriginalStart(text)).toThrow();
    }
  });
});
