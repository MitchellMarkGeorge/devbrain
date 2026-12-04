import { afterEach, describe, expect, it } from 'vitest';
import {
  allDayDateOf,
  allDayName,
  allDayNameOf,
  allDayStart,
  drawnStart,
  instanceName,
  instanceStart,
  isAllDayName,
  placeholderStart,
  sameInstanceName,
  startName,
} from '../all-day';

// How an all-day instance is named (UTC midnight of its date) and drawn (its local midnight), under
// zones west and east of UTC, at UTC, and either side of the date line.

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
    it('names a day by its UTC midnight, and draws it at its local midnight', () => {
      process.env.TZ = zone;
      const name = allDayName('2026-06-05');
      expect(name.toISOString()).toBe('2026-06-05T00:00:00.000Z');
      expect(isAllDayName(name)).toBe(true);
      expect(allDayDateOf(name)).toBe('2026-06-05');
      expect(allDayStart(name)).toEqual(localMidnight('2026-06-05'));
    });

    it('reads a local midnight (a link written before) as its day, and nothing else', () => {
      process.env.TZ = zone;
      expect(allDayNameOf(allDayName('2026-06-05'))).toEqual(allDayName('2026-06-05'));
      expect(allDayNameOf(localMidnight('2026-06-05'))).toEqual(allDayName('2026-06-05'));
      expect(allDayDateOf(localMidnight('2026-06-05'))).toBe('2026-06-05');
      // a time on the day is no name of it, unless it is that day's UTC midnight
      const nine = new Date(localMidnight('2026-06-05').getTime() + 9 * 3600_000);
      expect(allDayNameOf(nine)).toEqual(nine);
      expect(sameInstanceName(allDayName('2026-06-05'), localMidnight('2026-06-05'))).toBe(true);
      expect(sameInstanceName(allDayName('2026-06-05'), localMidnight('2026-06-06'))).toBe(false);
    });

    it("turns an event's starts by whether it is all-day", () => {
      process.env.TZ = zone;
      const allDay = {
        allDay: true,
        startDate: '2026-06-01',
        // written in another zone: not this one's local midnight
        startAt: new Date('2026-05-31T15:00:00Z'),
      };
      const timed = { allDay: false, startDate: null, startAt: new Date('2026-06-01T16:00:00Z') };
      expect(startName(allDay)).toEqual(allDayName('2026-06-01'));
      expect(drawnStart(allDay)).toEqual(localMidnight('2026-06-01'));
      expect(instanceName(allDay, localMidnight('2026-06-04'))).toEqual(allDayName('2026-06-04'));
      expect(instanceStart(allDay, allDayName('2026-06-04'))).toEqual(localMidnight('2026-06-04'));
      expect(startName(timed)).toEqual(timed.startAt);
      expect(drawnStart(timed)).toEqual(timed.startAt);
      expect(instanceName(timed, localMidnight('2026-06-04'))).toEqual(localMidnight('2026-06-04'));
      expect(instanceStart(timed, allDayName('2026-06-04'))).toEqual(allDayName('2026-06-04'));
      expect(placeholderStart(allDayName('2026-06-04'))).toEqual(localMidnight('2026-06-04'));
    });
  });
}
