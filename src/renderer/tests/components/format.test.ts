import { describe, expect, it } from 'vitest';
import { TaskStatus } from '@common/types';
import { createFormat, dueText } from '@renderer/components/lib/format';
import { eventCountdown, eventTimeRange, repeatLabel } from '@renderer/components/event-text';
import { dueTone, resolveColor } from '@renderer/components/types';
import { parseDateString } from '@common/dates';
import { formatBriefTime } from '@renderer/components/calendar/calendar-events';

// Monday 22 June 2026, 9:48 AM local time, as the stories use
const NOW = new Date(2026, 5, 22, 9, 48);
const day = (days: number, hours = 0, minutes = 0) => new Date(2026, 5, 22 + days, hours, minutes);
const format = createFormat(NOW);

describe('formatDue', () => {
  it('words a date within a week of today relatively, and anything further as a short date', () => {
    expect(format.formatDue(day(0, 17))).toBe('Today');
    expect(format.formatDue(day(1))).toBe('Tomorrow');
    expect(format.formatDue(day(-1))).toBe('Yesterday');
    expect(format.formatDue(day(3))).toBe('In 3 days');
    expect(format.formatDue(day(-6))).toBe('6 days ago');
    expect(format.formatDue(day(7))).toBe('Jun 29');
    expect(format.formatDue(day(9))).toBe('Jul 1');
  });

  it('reads as a phrase in dueText', () => {
    expect(dueText(day(0), format)).toBe('Due today');
    expect(dueText(day(9), format)).toBe('Due Jul 1');
  });

  it('takes a day as YYYY-MM-DD, as a task stores its due date', () => {
    expect(format.formatDue(parseDateString('2026-06-22'))).toBe('Today');
    expect(format.formatDue(parseDateString('2026-06-23'))).toBe('Tomorrow');
    expect(format.formatDue(parseDateString('2026-07-01'))).toBe('Jul 1');
    expect(format.formatListDate(parseDateString('2027-01-03'))).toBe('Jan 2027');
    expect(dueText(parseDateString('2026-06-25'), format)).toBe('Due in 3 days');
  });
});

describe('formatDate', () => {
  it('is always the date, with the year only outside this one', () => {
    expect(format.formatDate(day(0))).toBe('Jun 22');
    expect(format.formatDate(day(1))).toBe('Jun 23');
    expect(format.formatDate(new Date(2027, 0, 3))).toBe('Jan 3, 2027');
    expect(format.formatDate(new Date(2025, 11, 30))).toBe('Dec 30, 2025');
  });
});

describe('formatListDate', () => {
  it('is the date this year, and the month and year in another', () => {
    expect(format.formatListDate(day(1))).toBe('Jun 23');
    expect(format.formatListDate(new Date(2027, 0, 3))).toBe('Jan 2027');
    expect(format.formatListDate(new Date(2025, 11, 30))).toBe('Dec 2025');
  });
});

describe('formatTime', () => {
  it('follows the time format', () => {
    expect(createFormat(NOW, '12').formatTime(day(0, 13, 5))).toBe('1:05 PM');
    expect(createFormat(NOW, '24').formatTime(day(0, 13, 5))).toBe('13:05');
  });
});

describe('formatRelative', () => {
  it('counts from now in the largest whole unit, narrow and capitalised', () => {
    expect(format.formatRelative(day(0, 10))).toBe('In 12m');
    expect(format.formatRelative(day(0, 7, 48))).toBe('2h ago');
    expect(format.formatRelative(day(-1, 9))).toBe('Yesterday');
    expect(format.formatRelative(day(-3, 9))).toBe('3d ago');
    expect(format.formatRelative(day(-28))).toBe('4w ago');
    expect(format.formatRelative(day(-400))).toBe('1y ago');
    expect(format.formatRelative(new Date(NOW.getTime() - 20_000))).toBe('Now');
  });

  it("says tomorrow and yesterday of the calendar's days, not of 24 hours", () => {
    const at = createFormat(day(0, 11));
    // 47 hours on is the day after tomorrow
    expect(at.formatRelative(day(2, 10))).toBe('In 2d');
    expect(at.formatRelative(day(1, 23))).toBe('Tomorrow');
    expect(at.formatRelative(day(-2, 12))).toBe('2d ago');
    expect(at.formatRelative(day(-1, 1))).toBe('Yesterday');
    // under a day stays hours, whichever day it falls on
    expect(at.formatRelative(day(1, 9))).toBe('In 22h');
  });
});

describe('overdue', () => {
  it('tones an open task due today or overdue, and never a closed one', () => {
    expect(dueTone(TaskStatus.NOT_STARTED, parseDateString('2026-06-22'), NOW)).toBe('today');
    expect(dueTone(TaskStatus.IN_PROGRESS, parseDateString('2026-06-20'), NOW)).toBe('overdue');
    expect(dueTone(TaskStatus.NOT_STARTED, parseDateString('2026-06-21'), NOW)).toBe('overdue');
    expect(dueTone(TaskStatus.COMPLETED, parseDateString('2026-06-22'), NOW)).toBeUndefined();
    expect(dueTone(TaskStatus.NOT_STARTED, parseDateString('2026-06-24'), NOW)).toBeUndefined();
    // late in the evening, today is still today
    expect(dueTone(TaskStatus.NOT_STARTED, parseDateString('2026-06-22'), day(0, 23, 59))).toBe(
      'today',
    );
  });
});

describe('resolveColor', () => {
  it('takes swatch names and #rrggbb, and falls back for anything else', () => {
    expect(resolveColor('blue')).toBe('var(--swatch-blue)');
    expect(resolveColor('#1a2B3c')).toBe('#1a2B3c');
    expect(resolveColor('red; background: url(x)')).toBeUndefined();
    expect(resolveColor('#fff', 'green')).toBe('var(--swatch-green)');
    expect(resolveColor(null, 'green')).toBe('var(--swatch-green)');
  });
});

describe('event text', () => {
  const event = { startAt: day(0, 10), endAt: day(0, 10, 30), allDay: false };

  it('words a time range and an all-day event', () => {
    expect(eventTimeRange(event, format)).toBe('10:00 AM – 10:30 AM');
    expect(eventTimeRange({ ...event, allDay: true }, format)).toBe('All day');
  });

  it('words how a series repeats', () => {
    expect(repeatLabel('RRULE:FREQ=WEEKLY;BYDAY=TU')).toBe('Weekly');
    expect(repeatLabel('RRULE:FREQ=WEEKLY;BYDAY=TU', 'long')).toBe('Every week on Tuesday');
    expect(repeatLabel('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')).toBe('Weekdays');
    expect(repeatLabel('RRULE:FREQ=MONTHLY;INTERVAL=2')).toBe('Every 2 months');
    expect(repeatLabel('EXDATE:20260623T100000Z\nRRULE:FREQ=DAILY')).toBe('Daily');
    expect(repeatLabel(null)).toBeUndefined();
    expect(repeatLabel('RRULE:FREQ=HOURLY')).toBeUndefined();
  });

  it('counts down to an event, red within the hour and while it runs', () => {
    expect(eventCountdown(event, format)).toMatchObject({ tone: 'soon' });
    expect(eventCountdown({ ...event, startAt: day(0, 9, 30) }, format)).toEqual({
      text: 'Now',
      tone: 'soon',
    });
    expect(eventCountdown({ ...event, startAt: day(0, 14), endAt: day(0, 15) }, format).tone).toBe(
      'today',
    );
    expect(eventCountdown({ ...event, startAt: day(1, 9), endAt: day(1, 10) }, format).tone).toBe(
      undefined,
    );
  });
});

describe('formatBriefTime', () => {
  it('leaves the minutes off a whole hour, on the 12-hour clock', () => {
    expect(formatBriefTime(day(0, 18))).toBe('6 PM');
    expect(formatBriefTime(day(0, 18, 30))).toBe('6:30 PM');
    expect(formatBriefTime(day(0, 0))).toBe('12 AM');
    expect(formatBriefTime(day(0, 10))).toBe('10 AM');
    expect(formatBriefTime(day(0, 18), '24')).toBe('18:00');
  });
});
