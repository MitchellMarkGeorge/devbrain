import { describe, expect, it } from 'vitest';
import type { CalendarId } from '@common/ids';
import {
  defaultCalendar,
  defaultDurationMinutes,
  draftForDay,
  timedFromAllDay,
  draftFromSelection,
} from '@renderer/features/calendar/components/create/CreateEventDialog';
import { meetingUrlOf } from '@renderer/features/calendar/lib/meeting-url';
import { WORK } from '../../fixtures/calendar';

// What the New event dialog starts with.

const at = (hour: number, minute = 0, day = 24) => new Date(2026, 5, day, hour, minute);

describe('a new event’s range', () => {
  it('keeps a dragged range, and gives a click the default length', () => {
    const drag = { start: at(13), end: at(14, 30), allDay: false };
    expect(draftFromSelection(drag, 30)).toEqual(drag);
    // a click selects one 15 minute slot
    expect(draftFromSelection({ start: at(13), end: at(13, 15), allDay: false }, 60)).toEqual({
      start: at(13),
      end: at(14),
      allDay: false,
    });
    const month = { start: new Date(2026, 5, 24), end: new Date(2026, 5, 25), allDay: true };
    expect(draftFromSelection(month, 60)).toEqual(month);
  });

  it('starts New Event at the next hour today, and at 9:00 on another day', () => {
    const now = at(10, 20);
    expect(draftForDay(new Date(2026, 5, 24), now, 30)).toEqual({
      start: at(11),
      end: at(11, 30),
      allDay: false,
    });
    expect(draftForDay(new Date(2026, 5, 26), now, 60)).toEqual({
      start: at(9, 0, 26),
      end: at(10, 0, 26),
      allDay: false,
    });
  });

  it('lasts the setting’s default', () => {
    expect(defaultDurationMinutes({ calendar: { defaultEventDuration: '15m' } as never })).toBe(15);
    expect(defaultDurationMinutes(undefined)).toBe(60);
  });

  it('goes on a local calendar, never a synced one', () => {
    const google = { ...WORK, id: 'cal_g' as CalendarId, sourceId: 'src_g' as never };
    expect(defaultCalendar([google, WORK])?.id).toBe(WORK.id);
    expect(defaultCalendar([google])).toBeUndefined();
  });

  it('takes a meeting link without its scheme, and refuses one it can’t open', () => {
    expect(meetingUrlOf('')).toBeUndefined();
    expect(meetingUrlOf('meet.example.com/pkce-sync')).toBe('https://meet.example.com/pkce-sync');
    expect(meetingUrlOf('javascript:alert(1)')).toBeNull();
  });
});

describe('All day switched off in New event', () => {
  const midnight = (day: number) => new Date(2026, 5, day);
  const now = new Date(2026, 5, 22, 10, 20);
  it('gives a day clicked in the month New Event’s times, not midnight to midnight', () => {
    expect(timedFromAllDay({ start: midnight(24), end: midnight(25) }, now, 30)).toEqual({
      start: new Date(2026, 5, 24, 9),
      end: new Date(2026, 5, 24, 9, 30),
    });
    // today: from the next hour
    expect(timedFromAllDay({ start: midnight(22), end: midnight(23) }, now, 60)).toEqual({
      start: new Date(2026, 5, 22, 11),
      end: new Date(2026, 5, 22, 12),
    });
  });

  it('keeps times the draft already had', () => {
    const timed = { start: new Date(2026, 5, 24, 14), end: new Date(2026, 5, 24, 15) };
    expect(timedFromAllDay(timed, now, 30)).toBe(timed);
  });
});
