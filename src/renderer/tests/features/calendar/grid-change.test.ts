import { describe, expect, it } from 'vitest';
import { dropAllowed, type CalendarViewEvent } from '@renderer/components';
import type { TimeBlockId } from '@common/ids';
import { gridChangeLabel, gridWriteOf, undoOf } from '@renderer/features/calendar/lib/grid-change';

// What an item moved or resized on the calendar's grid may do, what it saves, and what undoes it.

const at = (hour: number, minute = 0, day = 24) => new Date(2026, 5, day, hour, minute);
const midnight = (day: number) => new Date(2026, 5, day);

const item = (extra: Partial<CalendarViewEvent>): CalendarViewEvent => ({
  id: 'tbk_1',
  groupId: '',
  title: 'Refresh token rotation',
  start: at(10),
  end: at(11),
  allDay: false,
  props: { kind: 'task' },
  ...extra,
});

describe('where a drag may let an item go', () => {
  it('keeps an item where it is drawn by default: timed on the hours, all-day on days', () => {
    const timed = item({});
    expect(dropAllowed(timed, false)).toBe(true);
    expect(dropAllowed(timed, true)).toBe(false);
    const day = item({ allDay: true, props: {} });
    expect(dropAllowed(day, true)).toBe(true);
    expect(dropAllowed(day, false)).toBe(false);
  });

  it('lets a task due on a day go anywhere, and a synced one only onto the hours', () => {
    const due = item({ id: 'tsk_1', allDay: true, props: { kind: 'task', dropOn: 'both' } });
    expect(dropAllowed(due, true)).toBe(true);
    expect(dropAllowed(due, false)).toBe(true);
    const synced = item({ id: 'tsk_1', allDay: true, props: { kind: 'task', dropOn: 'times' } });
    expect(dropAllowed(synced, true)).toBe(false);
    expect(dropAllowed(synced, false)).toBe(true);
  });
});

describe('gridWriteOf', () => {
  it('moves or resizes time scheduled for a task to where it was let go', () => {
    expect(gridWriteOf({ event: item({ start: at(14, 15), end: at(16) }) })).toEqual({
      kind: 'retime',
      id: 'tbk_1',
      startAt: at(14, 15),
      endAt: at(16),
    });
  });

  it('schedules an hour for a task dragged from its due day onto the hours, due date untouched', () => {
    // FullCalendar draws it there as an hour; the write is an hour whatever its end
    const dropped = item({ id: 'tsk_1', start: at(14), end: null, allDay: false });
    expect(gridWriteOf({ event: dropped })).toEqual({
      kind: 'schedule',
      taskId: 'tsk_1',
      startAt: at(14),
      endAt: at(15),
    });
  });

  it('moves a task’s due date to the day it was let go on', () => {
    const moved = item({ id: 'tsk_1', start: midnight(26), end: null, allDay: true });
    expect(gridWriteOf({ event: moved })).toEqual({
      kind: 'due',
      taskId: 'tsk_1',
      dueDate: midnight(26),
    });
  });

  it('saves nothing for an event, or for time let go on the all-day row', () => {
    expect(gridWriteOf({ event: item({ id: 'evt_1' }) })).toBeNull();
    expect(gridWriteOf({ event: item({ allDay: true, end: null }) })).toBeNull();
  });
});

describe('undoOf', () => {
  it('puts moved or resized time back where it was', () => {
    const before = item({});
    const write = gridWriteOf({ event: item({ start: at(14), end: at(16) }) })!;
    expect(undoOf(write, before)).toEqual({
      kind: 'retime',
      id: 'tbk_1',
      startAt: at(10),
      endAt: at(11),
    });
    expect(gridChangeLabel(write, 'Refresh token rotation')).toBe(
      'Changed the time for “Refresh token rotation”',
    );
  });

  it('removes the time a task dragged onto the hours was given', () => {
    const before = item({ id: 'tsk_1', start: midnight(24), end: null, allDay: true });
    const write = gridWriteOf({ event: { ...before, start: at(14), allDay: false } })!;
    expect(undoOf(write, before, 'tbk_new' as TimeBlockId)).toEqual({
      kind: 'unschedule',
      id: 'tbk_new',
    });
    expect(() => undoOf(write, before)).toThrow();
  });

  it('moves a task’s due date back to the day it was on', () => {
    const before = item({ id: 'tsk_1', start: midnight(24), end: null, allDay: true });
    const write = gridWriteOf({ event: { ...before, start: midnight(26) } })!;
    expect(undoOf(write, before)).toEqual({ kind: 'due', taskId: 'tsk_1', dueDate: midnight(24) });
    expect(gridChangeLabel(write, 'Ship it')).toBe('Changed the due date of “Ship it”');
  });
});
