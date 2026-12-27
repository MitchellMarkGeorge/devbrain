import { describe, expect, it } from 'vitest';
import { eventMinutes, eventStart, parseCapture } from '@renderer/features/home/lib/capture';

// The capture box's parser: a date and (events) a time out of the text, the rest the title. Today
// is Tuesday 10 Nov 2026.

const TODAY = new Date(2026, 10, 10);
const day = (month: number, date: number, year = 2026) => new Date(year, month, date);
const parse = (text: string, times = false) => parseCapture(text, { today: TODAY, times });

describe('parseCapture', () => {
  it('reads a date out of the title', () => {
    expect(parse('Write rollout plan for PKCE tomorrow')).toEqual({
      title: 'Write rollout plan for PKCE',
      date: day(10, 11),
    });
  });

  it('counts a span of hours or minutes from now, not from midnight', () => {
    const at = (hour: number, minute: number) =>
      parseCapture('Call Sam in 2 hours', {
        today: TODAY,
        now: new Date(2026, 10, 10, hour, minute),
        times: true,
      });
    expect(at(15, 20)).toEqual({ title: 'Call Sam', date: day(10, 10), time: 17 * 60 + 20 });
    // past midnight, it is tomorrow's
    expect(at(23, 0)).toEqual({ title: 'Call Sam', date: day(10, 11), time: 60 });
    // a time named is the same whenever it is read
    expect(
      parseCapture('Standup tomorrow at 3pm', {
        today: TODAY,
        now: new Date(2026, 10, 10, 16, 0),
        times: true,
      }),
    ).toEqual({ title: 'Standup', date: day(10, 11), time: 15 * 60 });
    expect(
      parseCapture('Standup at 3pm', {
        today: TODAY,
        now: new Date(2026, 10, 10, 16, 0),
        times: true,
      }),
    ).toEqual({ title: 'Standup', time: 15 * 60 });
  });

  it('leaves a "#" alone: projects are picked, not typed', () => {
    expect(parse('Audit #Auth Overhaul storage')).toEqual({
      title: 'Audit #Auth Overhaul storage',
    });
  });

  it('leaves plain text alone', () => {
    expect(parse('Refactor token refresh logic')).toEqual({
      title: 'Refactor token refresh logic',
    });
    expect(parse('   ')).toEqual({ title: '' });
  });

  it.each([
    ['today', day(10, 10)],
    ['tomorrow', day(10, 11)],
    ['next week', day(10, 17)],
    ['friday', day(10, 13)],
    ['next friday', day(10, 20)],
    ['tuesday', day(10, 10)],
    ['Jul 1', day(6, 1, 2027)],
    ['dec 3rd', day(11, 3)],
    ['3 December', day(11, 3)],
    ['Sept. 4', day(8, 4, 2027)],
    ['in 3 days', day(10, 13)],
    ['next month', day(11, 10)],
  ])('reads "%s" as a day', (phrase, date) => {
    const parsed = parse(`Ship it ${phrase}`);
    expect(parsed.date).toEqual(date);
    expect(parsed.title).toBe('Ship it');
  });

  it('takes "on", "by" and "due" with the date', () => {
    expect(parse('Send invoice by friday')).toMatchObject({
      title: 'Send invoice',
      date: day(10, 13),
    });
    expect(parse('Demo on Jul 1, then rest')).toMatchObject({
      title: 'Demo, then rest',
      date: day(6, 1, 2027),
    });
  });

  it('reads the date anywhere, and the last one when there are two', () => {
    expect(parse('tomorrow write the plan')).toMatchObject({ title: 'write the plan' });
    expect(parse('Plan today’s demo tomorrow')).toMatchObject({
      title: 'Plan today’s demo',
      date: day(10, 11),
    });
  });

  it('does not read parts of words, or short words that are often titles', () => {
    expect(parse('Fix the yesterdays bug').date).toBeUndefined();
    expect(parse('Check sun glare on wed site').date).toBeUndefined();
    expect(parse('Review the may release').date).toBeUndefined();
    expect(parse('Upgrade to v12 3').date).toBeUndefined();
  });

  it('takes the day of a date with a time for a task', () => {
    expect(parse('Retro tomorrow at 10:30am')).toEqual({
      title: 'Retro',
      date: day(10, 11),
    });
  });

  it('takes "due" with the date', () => {
    expect(parse('Report due friday')).toMatchObject({
      title: 'Report',
      date: day(10, 13),
    });
  });

  it('reads a time only for events', () => {
    expect(parse('Design sync at 3pm').time).toBeUndefined();
    expect(parse('Design sync at 3pm', true)).toEqual({
      title: 'Design sync',
      time: 15 * 60,
    });
  });

  it.each([
    ['3pm', 15 * 60],
    ['3:30 pm', 15 * 60 + 30],
    ['12am', 0],
    ['12pm', 12 * 60],
    ['15:00', 15 * 60],
    ['at 9:15', 9 * 60 + 15],
    ['at 10', 10 * 60],
    ['at 3', 3 * 60],
    ['at 3pm', 15 * 60],
  ])('reads "%s" as a time', (phrase, minutes) => {
    expect(parse(`Sync ${phrase}`, true)).toMatchObject({ title: 'Sync', time: minutes });
  });

  it('reads a day and a time together', () => {
    expect(parse('Retro tomorrow at 10:30am', true)).toEqual({
      title: 'Retro',
      date: day(10, 11),
      time: 10 * 60 + 30,
    });
  });

  it('reads a day and a time apart', () => {
    expect(parse('Standup tomorrow with design at 3pm', true)).toEqual({
      title: 'Standup with design',
      date: day(10, 11),
      time: 15 * 60,
    });
  });

  it('ignores times that are not times', () => {
    expect(parse('Sync 25:00', true).time).toBeUndefined();
    expect(parse('Sync 13pm', true).time).toBeUndefined();
    expect(parse('Read RFC 7231', true).time).toBeUndefined();
  });
});

describe('eventStart', () => {
  const now = new Date(2026, 10, 10, 9, 48);
  it('starts at the day and time named', () => {
    expect(eventStart({ date: day(10, 11), time: 15 * 60 }, now)).toEqual(
      new Date(2026, 10, 11, 15),
    );
    expect(eventStart({ time: 15 * 60 }, now)).toEqual(new Date(2026, 10, 10, 15));
  });
  it('starts at the next half hour today, or 9 AM on another day', () => {
    expect(eventStart({}, now)).toEqual(new Date(2026, 10, 10, 10));
    expect(eventStart({}, new Date(2026, 10, 10, 9, 10))).toEqual(new Date(2026, 10, 10, 9, 30));
    expect(eventStart({ date: day(10, 12) }, now)).toEqual(new Date(2026, 10, 12, 9));
  });
  it('lasts as long as the setting says', () => {
    expect(eventMinutes('15m')).toBe(15);
    expect(eventMinutes('1h')).toBe(60);
    expect(eventMinutes(undefined)).toBe(30);
  });
});
