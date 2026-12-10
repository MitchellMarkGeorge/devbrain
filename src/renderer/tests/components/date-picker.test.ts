import { describe, expect, it } from 'vitest';
import {
  defaultQuickPicks,
  parseNaturalDate,
  pickerQuickPicks,
  quickPickDay,
} from '@renderer/components';

// The DatePicker's field, read with chrono. Today is Tuesday 17 Nov 2026.

const TODAY = new Date(2026, 10, 17, 15, 30);
const day = (month: number, date: number, year = 2026) => new Date(year, month, date);

describe('parseNaturalDate', () => {
  it.each([
    ['today', day(10, 17)],
    ['Tomorrow', day(10, 18)],
    ['next week', day(10, 24)],
    ['fri', day(10, 20)],
    ['friday', day(10, 20)],
    ['next Fri', day(10, 27)],
    ['next friday', day(10, 27)],
    ['tuesday', day(10, 17)],
    ['in 3 days', day(10, 20)],
    ['next month', day(11, 17)],
    ['Jun 30', day(5, 30, 2027)],
    ['30 June', day(5, 30, 2027)],
    ['dec 25 at 3pm', day(11, 25)],
    ['2027-01-05', day(0, 5, 2027)],
  ])('reads "%s"', (text, date) => {
    expect(parseNaturalDate(text, TODAY)).toEqual(date);
  });

  it('reads nothing from text without a date', () => {
    expect(parseNaturalDate('', TODAY)).toBeUndefined();
    expect(parseNaturalDate('   ', TODAY)).toBeUndefined();
    expect(parseNaturalDate('whenever', TODAY)).toBeUndefined();
  });
});

describe('defaultQuickPicks', () => {
  it.each([
    ['a Tuesday', TODAY, [day(10, 17), day(10, 18), day(10, 24)]],
    ['a Sunday', new Date(2026, 10, 22, 9), [day(10, 22), day(10, 23), day(10, 29)]],
    ['the end of a month', new Date(2026, 11, 28), [day(11, 28), day(11, 29), day(0, 4, 2027)]],
  ])('picks today, tomorrow and a week on, from %s', (_, today, dates) => {
    expect(defaultQuickPicks(today).map((pick) => pick.date)).toEqual(dates);
  });
});

describe('pickerQuickPicks', () => {
  it.each([
    ['a Tuesday', TODAY, ['Today', 'Tomorrow', 'This weekend', 'Next week'], day(10, 21)],
    [
      'a Thursday',
      new Date(2026, 10, 19),
      ['Today', 'Tomorrow', 'This weekend', 'Next week'],
      day(10, 21),
    ],
    ['a Friday', new Date(2026, 10, 20), ['Today', 'Tomorrow', 'Next week'], undefined],
    ['a Saturday', new Date(2026, 10, 21), ['Today', 'Tomorrow', 'Next week'], undefined],
    ['a Sunday', new Date(2026, 10, 22), ['Today', 'Tomorrow', 'Next week'], undefined],
  ])('offers the weekend only before Friday, from %s', (_, today, labels, weekend) => {
    const picks = pickerQuickPicks(today);
    expect(picks.map((pick) => pick.label)).toEqual(labels);
    expect(picks.find((pick) => pick.label === 'This weekend')?.date).toEqual(weekend);
  });
});

describe('quickPickDay', () => {
  it('names a day within the week by its weekday, and a later one by its date', () => {
    expect(quickPickDay(day(10, 17), TODAY)).toBe('Tue');
    expect(quickPickDay(day(10, 21), TODAY)).toBe('Sat');
    expect(quickPickDay(day(10, 23), TODAY)).toBe('Mon');
    expect(quickPickDay(day(10, 24), TODAY)).toBe('Nov 24');
  });
});
