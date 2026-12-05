import { describe, expect, it } from 'vitest';
import { endsOnLaterDay, formatTime } from '@renderer/components';
import { endTimes, endTimeText, lengthText } from '@renderer/features/calendar/components/pickers';

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const time = (date: Date) => formatTime(date);

describe('endTimes', () => {
  it('offers only times after the start, a day of quarter hours', () => {
    const start = at(4, 23, 30);
    const times = endTimes(start);
    expect(times).toHaveLength(96);
    expect(times[0]).toEqual(at(4, 23, 45));
    expect(times.at(-1)).toEqual(at(5, 23, 30));
    expect(times.every((end) => end.getTime() > start.getTime())).toBe(true);
  });

  it('keeps to the quarter hours after a start that is off them', () => {
    expect(endTimes(at(4, 9, 10))[0]).toEqual(at(4, 9, 25));
  });
});

describe('lengthText', () => {
  it('says how long a range is', () => {
    expect(lengthText(at(4, 9), at(4, 9, 45))).toBe('45 min');
    expect(lengthText(at(4, 9), at(4, 10))).toBe('1 hr');
    expect(lengthText(at(4, 9), at(4, 11, 30))).toBe('2 hr 30 min');
    expect(lengthText(at(4, 9), at(5, 9))).toBe('1 day');
    expect(lengthText(at(4, 9), at(6, 10))).toBe('2 days 1 hr');
  });
});

describe('a range that lasts past midnight', () => {
  it('is one ending after the midnight that closes its first day', () => {
    expect(endsOnLaterDay(at(4, 23), at(4, 23, 30))).toBe(false);
    expect(endsOnLaterDay(at(4, 23), at(5, 0))).toBe(false);
    expect(endsOnLaterDay(at(4, 23), at(5, 0, 15))).toBe(true);
  });

  it('names the day in the end time pill', () => {
    expect(endTimeText(at(4, 23, 30), at(5, 7, 15), time)).toBe('Sat, Dec 5, 7:15 AM');
    expect(endTimeText(at(4, 23), at(5, 0), time)).toBe('12:00 AM');
    expect(endTimeText(at(4, 9), at(4, 10), time)).toBe('10:00 AM');
  });
});
