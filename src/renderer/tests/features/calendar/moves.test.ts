import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { CalendarId, WorkspaceId } from '@common/ids';
import { createWorkspaceApi } from '@renderer/ipc';
import { calendarEventsQuery, listedEvent } from '@renderer/features/calendar/api/queries';
import { dropAllowed, type CalendarViewEvent } from '@renderer/components';
import type { TimeBlockId } from '@common/ids';
import { eventTiming, undoEventMove } from '@renderer/features/calendar/hooks/use-move-event';
import {
  taskMoveLabel,
  taskMoveOf,
  undoTaskMove,
} from '@renderer/features/calendar/hooks/use-move-task';
import {
  pendingMoveOf,
  withPendingMoves,
} from '@renderer/features/calendar/hooks/use-pending-moves';
import { allDaySeries, event, id } from '../../fixtures/calendar';
import { parseDateString } from '@common/dates';

// What an item moved or resized on the calendar's grid may do, what it saves, and what undoes it.

const API = createWorkspaceApi('wsp_work' as WorkspaceId);

const at = (hour: number, minute = 0, day = 24) => new Date(2026, 5, day, hour, minute);
const midnight = (day: number) => new Date(2026, 5, day);

const item = (extra: Partial<CalendarViewEvent>): CalendarViewEvent => ({
  id: 'tbk_1',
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

describe('taskMoveOf', () => {
  it('moves or resizes time scheduled for a task to where it was let go', () => {
    expect(taskMoveOf({ event: item({ start: at(14, 15), end: at(16) }) })).toEqual({
      kind: 'retime',
      id: 'tbk_1',
      startAt: at(14, 15),
      endAt: at(16),
    });
  });

  it('schedules an hour for a task dragged from its due day onto the hours, due date untouched', () => {
    // FullCalendar draws it there as an hour; the write is an hour whatever its end
    const dropped = item({ id: 'tsk_1', start: at(14), end: null, allDay: false });
    expect(taskMoveOf({ event: dropped })).toEqual({
      kind: 'schedule',
      taskId: 'tsk_1',
      startAt: at(14),
      endAt: at(15),
    });
  });

  it("moves a task's due date to the day it was let go on", () => {
    const moved = item({ id: 'tsk_1', start: midnight(26), end: null, allDay: true });
    expect(taskMoveOf({ event: moved })).toEqual({
      kind: 'due',
      taskId: 'tsk_1',
      dueDate: parseDateString('2026-06-26'),
    });
  });

  it('saves nothing for an event, or for time let go on the all-day row', () => {
    expect(taskMoveOf({ event: item({ id: 'evt_1' }) })).toBeNull();
    expect(taskMoveOf({ event: item({ allDay: true, end: null }) })).toBeNull();
  });
});

describe('undoTaskMove', () => {
  it('puts moved or resized time back where it was', () => {
    const before = item({});
    const move = taskMoveOf({ event: item({ start: at(14), end: at(16) }) })!;
    expect(undoTaskMove(move, before)).toEqual({
      kind: 'retime',
      id: 'tbk_1',
      startAt: at(10),
      endAt: at(11),
    });
    expect(taskMoveLabel(move, 'Refresh token rotation')).toBe(
      'Changed the time for "Refresh token rotation"',
    );
  });

  it('removes the time a task dragged onto the hours was given', () => {
    const before = item({ id: 'tsk_1', start: midnight(24), end: null, allDay: true });
    const move = taskMoveOf({ event: { ...before, start: at(14), allDay: false } })!;
    expect(undoTaskMove(move, before, 'tbk_new' as TimeBlockId)).toEqual({
      kind: 'unschedule',
      id: 'tbk_new',
    });
    expect(() => undoTaskMove(move, before)).toThrow();
  });

  it("moves a task's due date back to the day it was on", () => {
    const before = item({ id: 'tsk_1', start: midnight(24), end: null, allDay: true });
    const move = taskMoveOf({ event: { ...before, start: midnight(26) } })!;
    expect(undoTaskMove(move, before)).toEqual({
      kind: 'due',
      taskId: 'tsk_1',
      dueDate: parseDateString('2026-06-24'),
    });
    expect(taskMoveLabel(move, 'Ship it')).toBe('Changed the due date of "Ship it"');
  });
});

describe('an event moved on the grid', () => {
  it("is saved as the timing it is drawn with: instants, or an all-day one's dates", () => {
    expect(eventTiming(item({ id: 'evt_1', start: at(14), end: at(15, 30) }))).toEqual({
      startAt: at(14),
      endAt: at(15, 30),
    });
    // a one-day all-day event may be drawn with no end
    expect(
      eventTiming(item({ id: 'evt_1', start: midnight(25), end: null, allDay: true })),
    ).toEqual({ startDate: parseDateString('2026-06-25'), endDate: parseDateString('2026-06-26') });
  });

  it('is undone by moving a one-off back', () => {
    const saved = event({ id: id('evt_review'), startAt: at(14), endAt: at(15) });
    expect(undoEventMove(saved, 'all', at(14), { startAt: at(10), endAt: at(11) })).toEqual({
      route: 'update',
      input: { id: saved.id, startAt: at(10), endAt: at(11) },
    });
  });

  it('is undone for "This event" by moving the occurrence\'s own row back', () => {
    const series = id('evt_standup');
    const row = event({
      id: id('evt_standup_tue'),
      startAt: at(11, 0, 23),
      endAt: at(11, 15, 23),
      seriesId: series,
      originalStartAt: at(9, 30, 23),
    });
    const before = { startAt: at(9, 30, 23), endAt: at(9, 45, 23) };
    expect(undoEventMove(row, 'this', at(11, 0, 23), before)).toEqual({
      route: 'updateOccurrence',
      input: { seriesId: series, originalStartAt: at(9, 30, 23), scope: 'this', ...before },
    });
  });

  it('is undone for "All events" by moving the series back, its weekdays too', () => {
    // every Monday at 9:00 from 1 June; the 22nd's was dragged to Tuesday the 23rd at 10:00, so the
    // series now starts Tuesday 2 June at 10:00 and repeats on Tuesdays
    const saved = event({
      id: id('evt_one_on_one'),
      startAt: at(10, 0, 2),
      endAt: at(10, 30, 2),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU',
    });
    const before = { startAt: at(9, 0, 22), endAt: at(9, 30, 22) };
    expect(undoEventMove(saved, 'all', at(10, 0, 23), before)).toEqual({
      route: 'update',
      input: {
        id: saved.id,
        startAt: at(9, 0, 1),
        endAt: at(9, 30, 1),
        recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO',
      },
    });
  });

  it('is undone for an all-day series by the day its occurrence went to', () => {
    // every Tuesday from 2 June; the 23rd's was dragged to Wednesday the 24th, so the series now
    // starts Wednesday 3 June. Its occurrences are named by day, never by an instant
    const saved = allDaySeries(
      'evt_focus',
      '2026-06-03',
      '2026-06-04',
      'RRULE:FREQ=WEEKLY;BYDAY=WE',
    );
    const before = {
      startDate: parseDateString('2026-06-23'),
      endDate: parseDateString('2026-06-24'),
    };
    expect(undoEventMove(saved, 'all', parseDateString('2026-06-24'), before)).toEqual({
      route: 'update',
      input: {
        id: saved.id,
        startDate: parseDateString('2026-06-02'),
        endDate: parseDateString('2026-06-03'),
        recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU',
      },
    });
  });
});

describe('a move whose save is pending', () => {
  const props = { occurrenceOf: 'evt_standup' };
  const occurrence = (day: number) => ({
    id: `evt_standup@${at(9, 0, day).toISOString()}`,
    title: 'Standup',
    start: at(9, 0, day),
    end: at(9, 30, day),
    extendedProps: props,
  });
  const dragged = (extra: Partial<CalendarViewEvent>) =>
    item({ id: 'evt_standup', title: 'Standup', props: {}, ...extra });

  it('draws only the occurrence dragged at its new time, and the rest as they are', () => {
    const items = [occurrence(23), occurrence(24), { id: 'evt_lunch', start: at(12), end: at(13) }];
    const change = pendingMoveOf({
      event: dragged({ start: at(14), end: at(15) }),
      oldEvent: dragged({ start: at(9), end: at(9, 30), props }),
    });
    const drawn = withPendingMoves(items, [change]);
    expect(drawn[1]).toMatchObject({ id: items[1].id, start: at(14), end: at(15) });
    expect(drawn[0]).toBe(items[0]);
    expect(drawn[2]).toBe(items[2]);
  });

  it("names an all-day item's days as text, as its input does", () => {
    const items = [{ id: 'evt_offsite', allDay: true, start: '2026-06-24', end: '2026-06-25' }];
    const change = pendingMoveOf({
      event: dragged({ id: 'evt_offsite', allDay: true, start: midnight(26), end: midnight(27) }),
      oldEvent: dragged({
        id: 'evt_offsite',
        allDay: true,
        start: midnight(24),
        end: midnight(25),
      }),
    });
    expect(withPendingMoves(items, [change])).toEqual([
      { ...items[0], start: '2026-06-26', end: '2026-06-27' },
    ]);
  });

  it('hands back the same items when nothing is pending, or the item is no longer among them', () => {
    const items = [occurrence(23)];
    expect(withPendingMoves(items, [])).toBe(items);
    const change = pendingMoveOf({
      event: dragged({ start: at(14), end: at(15) }),
      oldEvent: dragged({ start: at(9), end: at(9, 30), props }),
    });
    // once the save is read, the occurrence is another day's or a row of its own
    expect(withPendingMoves(items, [change])).toBe(items);
  });

  it("draws a task's chip let go on the hours as the hour it becomes", () => {
    const chip = {
      id: 'tsk_1',
      allDay: true,
      start: '2026-06-24',
      extendedProps: { kind: 'task' },
    };
    const change = pendingMoveOf({
      event: item({ id: 'tsk_1', start: at(14), end: at(15) }),
      oldEvent: item({ id: 'tsk_1', allDay: true, start: midnight(24), end: null }),
    });
    expect(withPendingMoves([chip], [change])).toEqual([
      { ...chip, allDay: false, start: at(14), end: at(15) },
    ]);
  });

  it('draws an item dragged twice where it was last let go', () => {
    const items = [{ id: 'tbk_1', start: at(10), end: at(11) }];
    const first = pendingMoveOf({
      event: item({ start: at(12), end: at(13) }),
      oldEvent: item({}),
    });
    const second = pendingMoveOf({
      event: item({ start: at(15), end: at(16) }),
      oldEvent: item({}),
    });
    expect(withPendingMoves(items, [first, second])[0]).toMatchObject({
      start: at(15),
      end: at(16),
    });
  });
});

// A move is planned from the event's row as a range read for the grid holds it. A change marks
// every range out of date and reads again only the ones on screen, so a range left behind (the
// week, with the day view shown) still holds the row as it was.
describe('the row a move is planned from', () => {
  it('is never one from a range that is out of date', async () => {
    const queryClient = new QueryClient();
    const calendar = 'cal_1' as CalendarId;
    const week = calendarEventsQuery(API, calendar, { start: midnight(22), end: midnight(29) });
    const day = calendarEventsQuery(API, calendar, { start: midnight(24), end: midnight(25) });
    const before = event({ id: id('evt_moved'), startAt: at(10), endAt: at(11) });
    const after = { ...before, startAt: at(11), endAt: at(12) };
    queryClient.setQueryData(week.queryKey, [before]);
    queryClient.setQueryData(day.queryKey, [before]);
    expect(listedEvent(API, queryClient, before.id)).toEqual(before);

    // the event moved: both ranges are out of date, and the day's, on screen, is read again
    await queryClient.invalidateQueries({ refetchType: 'none' });
    expect(listedEvent(API, queryClient, before.id)).toBeUndefined();
    queryClient.setQueryData(day.queryKey, [after]);
    expect(listedEvent(API, queryClient, before.id)).toEqual(after);
  });
});
