import { describe, expect, it } from 'vitest';
import { allDayRows } from '@renderer/features/calendar/lib/all-day';

// The all-day row's lines, which the calendar keeps so a first read holds the row at its height.

const day = (date: number) => new Date(2026, 11, date);
const WEEK = [14, 15, 16, 17, 18, 19, 20].map(day);
const allDay = (from: number, to = from + 1) => ({ start: day(from), end: day(to), allDay: true });

describe('allDayRows', () => {
  it('is one line with nothing all-day, timed events not counting', () => {
    expect(allDayRows([], WEEK, 3)).toBe(1);
    expect(allDayRows([{ start: day(15), end: day(15), allDay: false }], WEEK, 3)).toBe(1);
  });

  it("is the busiest day's count, an event over several days counting on each", () => {
    expect(allDayRows([allDay(15), allDay(15), allDay(16)], WEEK, 3)).toBe(2);
    expect(allDayRows([allDay(14, 17), allDay(16)], WEEK, 3)).toBe(2);
  });

  it('past the most a day shows, those chips and the "+N more" line', () => {
    expect(allDayRows([allDay(15), allDay(15), allDay(15)], WEEK, 3)).toBe(3);
    expect(allDayRows([allDay(15), allDay(15), allDay(15), allDay(15), allDay(15)], WEEK, 3)).toBe(
      4,
    );
  });

  it('under no limit (the row expanded), a line for each', () => {
    const five = [allDay(15), allDay(15), allDay(15), allDay(15), allDay(15)];
    expect(allDayRows(five, WEEK, Infinity)).toBe(5);
  });

  it('reads string dates, and leaves out days outside the range', () => {
    expect(allDayRows([{ start: '2026-12-15', allDay: true }], WEEK, 3)).toBe(1);
    expect(allDayRows([allDay(22), allDay(22)], WEEK, 3)).toBe(1);
  });

  it("reads a day given as a string in the system's zone, not as midnight UTC", () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // one on each of two days running: never two on a day
      const days = [new Date(2026, 11, 15), new Date(2026, 11, 16)];
      const items = [
        { start: '2026-12-15', end: '2026-12-16', allDay: true },
        { start: '2026-12-16', end: '2026-12-17', allDay: true },
      ];
      expect(allDayRows(items, days, 3)).toBe(1);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});
