import { describe, expect, it } from 'vitest';
import type { TaskId } from '@common/ids';
import { TaskStatus } from '@common/types';
import {
  busyStretches,
  freeHour,
  scheduleWeekOf,
  scheduleItems,
  shortDay,
} from '@renderer/features/calendar/lib/schedule-time';

// What Schedule time draws on its week: only the task's own times move, other tasks' time is
// dimmed, and the task's due day is its chip in the all-day row.

const TASK = 'tsk_mine' as TaskId;
const at = (hour: number) => new Date(2026, 11, 15, hour);
const event = { id: 'evt_1', title: 'Standup', start: at(9), end: at(10), extendedProps: {} };
const mine = {
  id: 'tbk_1',
  title: 'Mine',
  start: at(10),
  end: at(11),
  extendedProps: { kind: 'task', selectionId: TASK },
};
const theirs = {
  id: 'tbk_2',
  title: 'Theirs',
  start: at(13),
  end: at(14),
  extendedProps: { kind: 'task', selectionId: 'tsk_other' },
};

describe('scheduleItems', () => {
  it('leaves the task’s own times as they are, so they move and resize', () => {
    const [item] = scheduleItems([mine], TASK, undefined);
    expect(item).toBe(mine);
  });

  it('fixes events and other tasks’ time in place, other tasks’ dimmed', () => {
    const [fixedEvent, fixedTime] = scheduleItems([event, theirs], TASK, undefined);
    expect(fixedEvent).toMatchObject({ id: 'evt_1', editable: false });
    expect(fixedEvent.extendedProps).not.toHaveProperty('muted');
    expect(fixedTime).toMatchObject({ id: 'tbk_2', editable: false });
    expect(fixedTime.extendedProps).toMatchObject({ muted: true, selectionId: 'tsk_other' });
  });

  it('puts the task’s due day first, as a chip that doesn’t move', () => {
    const task = {
      id: TASK,
      title: 'Mine',
      status: TaskStatus.IN_PROGRESS,
      dueDate: '2026-12-16' as never,
      external: null,
    };
    const [due, ...rest] = scheduleItems([mine], TASK, task);
    expect(due).toMatchObject({ id: TASK, allDay: true, start: '2026-12-16', editable: false });
    expect(rest).toEqual([mine]);
    expect(scheduleItems([mine], TASK, { ...task, dueDate: null })).toEqual([mine]);
  });
});

describe('shortDay', () => {
  const now = new Date(2026, 11, 15, 22, 30);

  it('says today and tomorrow by name', () => {
    expect(shortDay(new Date(2026, 11, 15, 9), now)).toBe('Today');
    expect(shortDay(new Date(2026, 11, 16, 0, 5), now)).toBe('Tomorrow');
  });

  it('gives a day this month its weekday, and one in another month its month', () => {
    expect(shortDay(new Date(2026, 11, 22, 9), now)).toBe('Tue 22');
    expect(shortDay(new Date(2027, 0, 4, 9), now)).toBe('Jan 4');
    expect(shortDay(new Date(2026, 11, 14, 9), now)).toBe('Mon 14');
  });
});

describe('freeHour', () => {
  const day = new Date(2026, 11, 15);
  const at = (hour: number, minute = 0) => new Date(2026, 11, 15, hour, minute);
  const stretch = (from: [number, number], to: [number, number]) => ({
    start: at(...from),
    end: at(...to),
  });

  it('is 9 AM on a day with nothing in it, looked for before it starts', () => {
    expect(freeHour(day, at(7), [])).toEqual({ start: at(9), end: at(10) });
  });

  it('starts on the next quarter hour after now', () => {
    expect(freeHour(day, at(9, 48), [])).toEqual({ start: at(10), end: at(11) });
    expect(freeHour(day, at(10, 0), [])).toEqual({ start: at(10), end: at(11) });
  });

  it('skips what’s in the way, an hour that only half fits included', () => {
    const busy = [stretch([9, 30], [9, 45]), stretch([10, 30], [11, 0])];
    expect(freeHour(day, at(9), busy)).toEqual({ start: at(11), end: at(12) });
  });

  it('rounds past an item that ends off the quarter hour', () => {
    expect(freeHour(day, at(9), [stretch([9, 0], [10, 5])])).toEqual({
      start: at(10, 15),
      end: at(11, 15),
    });
  });

  it('is null once no hour is left before 6 PM', () => {
    expect(freeHour(day, at(17, 1), [])).toBeNull();
    expect(freeHour(day, at(9), [stretch([9, 0], [17, 30])])).toBeNull();
  });
});

describe('busyStretches', () => {
  it('takes timed items, leaving out all-day ones and declined events', () => {
    const start = new Date(2026, 11, 15, 9);
    const end = new Date(2026, 11, 15, 10);
    expect(
      busyStretches([
        { start, end },
        { start: '2026-12-15', allDay: true },
        { start, end, extendedProps: { declined: true } },
      ]),
    ).toEqual([{ start, end }]);
  });
});

describe('scheduleWeekOf', () => {
  const time = (id: string, day: number) => ({
    id: id as never,
    startAt: new Date(2026, 5, day, 10),
  });

  it('is the time clicked’s day, the week the calendar shows', () => {
    const blocks = [time('tbk_a', 23), time('tbk_b', 30)];
    expect(scheduleWeekOf(blocks, 'tbk_b' as never, '2026-06-24' as never, blocks)).toEqual(
      new Date(2026, 5, 30, 10),
    );
  });

  it('is the due day when its chip was clicked, else the next time’s', () => {
    const coming = [time('tbk_a', 29)];
    expect(scheduleWeekOf(coming, undefined, '2026-06-24' as never, coming)).toEqual(
      new Date(2026, 5, 24),
    );
    expect(scheduleWeekOf(coming, undefined, null, coming)).toEqual(new Date(2026, 5, 29, 10));
    expect(scheduleWeekOf([], undefined, null, [])).toBeUndefined();
  });
});
