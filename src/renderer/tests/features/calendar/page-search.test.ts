import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import FullCalendar, { type CalendarRef } from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import type { AppSettings } from '@common/types';
import { toDateString } from '@common/dates';
import {
  calendarSearchSchema,
  resolveCalendarSearch,
  type CalendarViewParam,
} from '@renderer/features/calendar/api/search';
import { agendaRange } from '@renderer/features/calendar/api/queries';
import {
  monthTitle,
  neighbouringRanges,
  rangeOptionsOf,
  stepDate,
  visibleRange,
  type CalendarRangeOptions,
} from '@renderer/features/calendar/lib/range';
import { headerLayout } from '@renderer/features/calendar/components/header/CalendarHeader';

// The calendar page's URL (?view, ?date, ?open, ?originalStart) and the ranges it derives from it:
// what FullCalendar shows for a view and an anchor day, with the week starting on Monday or
// Sunday and weekends hidden or not.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SETTINGS: Pick<AppSettings, 'calendar'> = {
  calendar: {
    defaultEventDuration: '30m',
    firstDayOfWeek: 'monday',
    defaultView: 'week',
    hideWeekends: false,
  },
};

const day = (iso: string) => new Date(`${iso}T00:00:00`);
const days = (range: { start: Date; end: Date }) => [
  toDateString(range.start),
  toDateString(range.end),
];

describe('the search schema', () => {
  it('takes each param as the URL writes it', () => {
    expect(
      calendarSearchSchema.parse({
        view: 'month',
        date: '2026-06-24',
        sheet: 'evt_standup',
        originalStart: '2026-06-24T13:00:00.000Z',
      }),
    ).toEqual({
      view: 'month',
      date: '2026-06-24',
      sheet: 'evt_standup',
      originalStart: '2026-06-24T13:00:00.000Z',
    });
    expect(calendarSearchSchema.parse({ sheet: 'tsk_guide' })).toEqual({ sheet: 'tsk_guide' });
  });

  it('drops a bad value back to its default, keeping the rest', () => {
    expect(
      calendarSearchSchema.parse({
        view: 'year',
        date: '2026-02-30',
        sheet: 'prj_api',
        originalStart: 'yesterday',
      }),
    ).toEqual({});
    expect(calendarSearchSchema.parse({ view: 'day', date: '24/06/2026' })).toEqual({
      view: 'day',
    });
  });

  it('resolves a missing view from the setting, and a missing date to today', () => {
    const today = new Date(2026, 5, 24, 15, 30);
    const resolved = resolveCalendarSearch({}, SETTINGS, today);
    expect(resolved.view).toBe('week');
    expect(resolved.date).toEqual(day('2026-06-24'));
    expect(resolved.isToday).toBe(true);
    const month = { calendar: { ...SETTINGS.calendar, defaultView: 'month' as const } };
    expect(resolveCalendarSearch({}, month, today).view).toBe('month');
    expect(resolveCalendarSearch({ view: 'day' }, month, today).view).toBe('day');
  });

  it('takes an event, a task or a note in the sheet, and drops any other id or an older param', () => {
    for (const sheet of ['evt_standup', 'tsk_guide', 'nte_review']) {
      expect(calendarSearchSchema.parse({ sheet })).toEqual({ sheet });
    }
    expect(calendarSearchSchema.parse({ sheet: 'prj_auth' })).toEqual({});
    // the params sheets had before `sheet`: an older link or saved last page opens with no sheet
    expect(calendarSearchSchema.parse({ sheet: 'note', open: 'evt_standup' })).toEqual({});
  });

  it('reads the original start with an event in the sheet, not with a note or a task', () => {
    const originalStart = '2026-06-24T13:00:00.000Z';
    const today = new Date(2026, 5, 24);
    const resolve = (sheet: string | undefined) =>
      resolveCalendarSearch({ sheet: sheet as never, originalStart }, SETTINGS, today)
        .originalStart;
    expect(resolve('evt_standup')).toBe(originalStart);
    // a note names its meeting from its own link
    expect(resolve('nte_review')).toBeUndefined();
    expect(resolve('tsk_guide')).toBeUndefined();
    expect(resolve(undefined)).toBeUndefined();
  });
});

const MONDAY: CalendarRangeOptions = { firstDay: 1, hideWeekends: false };
const SUNDAY: CalendarRangeOptions = { firstDay: 0, hideWeekends: false };

describe('the header', () => {
  it('steps down as it narrows, before its two sides meet', () => {
    expect(headerLayout(Infinity)).toBe('full');
    expect(headerLayout(1180)).toBe('full');
    expect(headerLayout(600)).toBe('full');
    expect(headerLayout(599)).toBe('compact');
    expect(headerLayout(460)).toBe('compact');
  });
});

describe('the visible range', () => {
  // Wednesday 24 June 2026; June starts on a Monday and ends on a Tuesday
  const wednesday = day('2026-06-24');

  it('is the week the day is in, from the first day of the week', () => {
    expect(days(visibleRange('week', wednesday, MONDAY))).toEqual(['2026-06-22', '2026-06-29']);
    expect(days(visibleRange('week', wednesday, SUNDAY))).toEqual(['2026-06-21', '2026-06-28']);
    // a Sunday ends a Monday week, and starts a Sunday one
    expect(days(visibleRange('week', day('2026-06-28'), MONDAY))).toEqual([
      '2026-06-22',
      '2026-06-29',
    ]);
    expect(days(visibleRange('week', day('2026-06-28'), SUNDAY))).toEqual([
      '2026-06-28',
      '2026-07-05',
    ]);
  });

  it('is the day itself in the day view', () => {
    expect(days(visibleRange('day', wednesday, MONDAY))).toEqual(['2026-06-24', '2026-06-25']);
  });

  it('is the weeks of the month in the month view', () => {
    expect(days(visibleRange('month', wednesday, MONDAY))).toEqual(['2026-06-01', '2026-07-06']);
    expect(days(visibleRange('month', wednesday, SUNDAY))).toEqual(['2026-05-31', '2026-07-05']);
  });

  it('trims hidden weekends off either end', () => {
    const weekdays = { ...MONDAY, hideWeekends: true };
    expect(days(visibleRange('week', wednesday, weekdays))).toEqual(['2026-06-22', '2026-06-27']);
    expect(days(visibleRange('week', wednesday, { ...SUNDAY, hideWeekends: true }))).toEqual([
      '2026-06-22',
      '2026-06-27',
    ]);
    expect(days(visibleRange('month', wednesday, weekdays))).toEqual(['2026-06-01', '2026-07-04']);
  });

  it('shows weekends in the day view whatever the setting', () => {
    const weekdays = { calendar: { ...SETTINGS.calendar, hideWeekends: true } };
    expect(rangeOptionsOf(weekdays, 'day').hideWeekends).toBe(false);
    expect(rangeOptionsOf(weekdays, 'week').hideWeekends).toBe(true);
    const sunday = { calendar: { ...SETTINGS.calendar, firstDayOfWeek: 'sunday' as const } };
    expect(rangeOptionsOf(sunday, 'week').firstDay).toBe(0);
  });

  it('steps a view at a time, and prefetches the ranges either side', () => {
    expect(toDateString(stepDate('week', wednesday, 1))).toBe('2026-07-01');
    expect(toDateString(stepDate('day', wednesday, -1))).toBe('2026-06-23');
    expect(toDateString(stepDate('month', wednesday, 1))).toBe('2026-07-24');
    // the 31st steps to the end of a shorter month
    expect(toDateString(stepDate('month', day('2026-01-31'), 1))).toBe('2026-02-28');
    expect(neighbouringRanges('week', wednesday, MONDAY).map(days)).toEqual([
      ['2026-06-15', '2026-06-22'],
      ['2026-06-29', '2026-07-06'],
    ]);
  });

  it('titles the page with the anchor’s month', () => {
    expect(monthTitle(wednesday)).toBe('June 2026');
    expect(monthTitle(wednesday, 'short')).toBe('Jun 2026');
  });
});

// the range FullCalendar itself shows (its activeRange), with the options CalendarView passes it
function fullCalendarRange(view: CalendarViewParam, date: Date, options: CalendarRangeOptions) {
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  const calendar = createRef<CalendarRef>();
  const type = { week: 'timeGridWeek', day: 'timeGridDay', month: 'dayGridMonth' }[view];
  act(() =>
    root.render(
      createElement(FullCalendar, {
        ref: calendar,
        plugins: [timeGridPlugin, dayGridPlugin],
        initialView: type,
        initialDate: date,
        timeZone: 'local',
        firstDay: options.firstDay,
        weekends: !options.hideWeekends,
        fixedWeekCount: false,
      }),
    ),
  );
  const { activeStart, activeEnd } = calendar.current!.getApi().view;
  act(() => root.unmount());
  el.remove();
  return { start: activeStart, end: activeEnd };
}

describe('the visible range agrees with FullCalendar', () => {
  const anchors = ['2026-06-24', '2026-06-28', '2026-03-01', '2026-11-30', '2027-02-14'];
  const views: CalendarViewParam[] = ['week', 'day', 'month'];
  const options: CalendarRangeOptions[] = [
    MONDAY,
    SUNDAY,
    { ...MONDAY, hideWeekends: true },
    { ...SUNDAY, hideWeekends: true },
  ];
  for (const view of views) {
    for (const option of options) {
      // the page never hides weekends in the day view
      if (view === 'day' && option.hideWeekends) continue;
      it(`${view}, week from ${option.firstDay ? 'Monday' : 'Sunday'}${
        option.hideWeekends ? ', weekends hidden' : ''
      }`, () => {
        for (const anchor of anchors) {
          expect(days(visibleRange(view, day(anchor), option)), anchor).toEqual(
            days(fullCalendarRange(view, day(anchor), option)),
          );
        }
      });
    }
  }

  // Where the clocks go forward at 00:00 the day starts at 01:00, and a range counted in days from
  // it would end (or start) an hour late on days that do have a midnight: an event in that hour
  // would not be read. Each zone with the day its midnight is skipped, in 2026.
  describe('to the instant, where a day has no midnight', () => {
    const originalTz = process.env.TZ;
    afterEach(() => {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    });
    const instants = (range: { start: Date; end: Date }) => [
      range.start.toISOString(),
      range.end.toISOString(),
    ];
    const skipped: [zone: string, year: number, month: number, day: number][] = [
      ['America/Santiago', 2026, 9, 6],
      ['Asia/Beirut', 2026, 3, 29],
      ['Africa/Cairo', 2026, 4, 24],
      ['America/Havana', 2026, 3, 8],
      // the clocks change at 2:00: every day has a midnight
      ['America/Toronto', 2026, 3, 8],
    ];
    for (const [zone, year, month, dayOfMonth] of skipped) {
      it(zone, () => {
        process.env.TZ = zone;
        // the day itself, the days around it, and a week either side (its neighbouring ranges)
        for (const offset of [-7, -1, 0, 1, 7]) {
          const anchor = new Date(year, month - 1, dayOfMonth + offset);
          for (const view of views) {
            for (const option of options) {
              if (view === 'day' && option.hideWeekends) continue;
              const label = `${view} ${toDateString(anchor)} ${JSON.stringify(option)}`;
              expect(instants(visibleRange(view, anchor, option)), label).toEqual(
                instants(fullCalendarRange(view, anchor, option)),
              );
            }
          }
        }
      });
    }

    it('steps to the start of a day, and the agenda ends at one', () => {
      process.env.TZ = 'America/Santiago';
      // Saturday 5 September 2026, the day before the one that starts at 01:00
      const saturday = new Date(2026, 8, 5);
      const sunday = stepDate('day', saturday, 1);
      expect(sunday.getHours()).toBe(1);
      expect(stepDate('day', sunday, 1)).toEqual(new Date(2026, 8, 7));
      expect(agendaRange(sunday).end).toEqual(new Date(2026, 8, 8));
    });
  });
});
