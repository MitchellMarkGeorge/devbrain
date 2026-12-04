import { afterEach, describe, expect, it } from 'vitest';
import {
  compareInstanceStarts,
  drawnStart,
  instanceStartAt,
  instanceStartKey,
  instanceStartSchema,
  instanceStartText,
  isDay,
  ownInstanceStart,
  parseInstanceStart,
  sameInstanceStart,
} from '../instance-starts';

// Original starts: a day names an all-day instance, an instant a timed one, under zones west and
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
    it('draws a day from its local midnight, and an instant where it is', () => {
      process.env.TZ = zone;
      expect(drawnStart('2026-06-05')).toEqual(localMidnight('2026-06-05'));
      const at = new Date('2026-06-05T14:30:00Z');
      expect(drawnStart(at)).toBe(at);
    });

    it('never takes a day for an instant, its midnight included', () => {
      process.env.TZ = zone;
      expect(sameInstanceStart('2026-06-05', '2026-06-05')).toBe(true);
      expect(sameInstanceStart('2026-06-05', '2026-06-06')).toBe(false);
      expect(sameInstanceStart('2026-06-05', localMidnight('2026-06-05'))).toBe(false);
      expect(
        sameInstanceStart(new Date('2026-06-05T14:30:00Z'), new Date('2026-06-05T14:30:00Z')),
      ).toBe(true);
      expect(instanceStartKey('2026-06-05')).not.toBe(
        instanceStartKey(localMidnight('2026-06-05')),
      );
      expect(instanceStartKey(new Date(1000))).toBe(instanceStartKey(new Date(1000)));
    });

    it('sorts by where each is drawn, a day before an instant at its midnight', () => {
      process.env.TZ = zone;
      const nine = new Date(localMidnight('2026-06-05').getTime() + 9 * 3600_000);
      const sorted = [nine, '2026-06-06', localMidnight('2026-06-05'), '2026-06-05'].sort(
        compareInstanceStarts,
      );
      expect(sorted).toEqual(['2026-06-05', localMidnight('2026-06-05'), nine, '2026-06-06']);
    });

    it("names an event's instance by its day when it is all-day, else by its instant", () => {
      process.env.TZ = zone;
      const allDay = {
        allDay: true,
        startDate: '2026-06-01',
        // written in another zone: not this one's local midnight
        startAt: new Date('2026-05-31T15:00:00Z'),
      };
      const timed = { allDay: false, startDate: null, startAt: new Date('2026-06-01T16:00:00Z') };
      expect(ownInstanceStart(allDay)).toBe('2026-06-01');
      expect(ownInstanceStart(timed)).toBe(timed.startAt);
      expect(instanceStartAt(allDay, localMidnight('2026-06-04'))).toBe('2026-06-04');
      expect(instanceStartAt(timed, localMidnight('2026-06-04'))).toEqual(
        localMidnight('2026-06-04'),
      );
    });
  });
}

describe('as an input', () => {
  it('takes an instant or a real day, and nothing else', () => {
    expect(instanceStartSchema.parse('2026-06-05')).toBe('2026-06-05');
    const at = new Date('2026-06-05T14:30:00Z');
    expect(instanceStartSchema.parse(at)).toBe(at);
    for (const value of ['2026-02-30', '2026-06-05T00:00:00Z', 20260605, null]) {
      expect(instanceStartSchema.safeParse(value).success).toBe(false);
    }
    expect(isDay('2026-06-05')).toBe(true);
    expect(isDay(at)).toBe(false);
  });
});

describe('as text', () => {
  it('writes a day as it is and an instant in fixed-width ISO UTC, and reads both back', () => {
    const at = new Date(Date.UTC(2026, 5, 16, 14, 30, 0, 7));
    expect(instanceStartText('2026-06-05')).toBe('2026-06-05');
    expect(instanceStartText(at)).toBe('2026-06-16T14:30:00.007Z');
    expect(parseInstanceStart('2026-06-05')).toBe('2026-06-05');
    expect(parseInstanceStart(instanceStartText(at))).toEqual(at);
  });

  it('sorts each kind in time order as text', () => {
    const instants = [0, 999, 1_000, 86_400_000, Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31, 23)];
    const texts = instants.map((ms) => instanceStartText(new Date(ms)));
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
      '1780000000000',
    ]) {
      expect(() => parseInstanceStart(text)).toThrow();
    }
  });
});
