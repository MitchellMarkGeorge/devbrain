import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { TaskId, TimeBlockId } from '@common/ids';
import { TaskStatus, type Event, type TaskListItem, type TimeBlock } from '@common/types';
import { trpc } from '@renderer/ipc';
import {
  cachedBlockTask,
  cachedTiming,
  patchEventInCaches,
  writeGridWriteToCaches,
} from '@renderer/features/calendar/api/grid-cache';
import {
  tasksDueBetweenQuery,
  timeBlocksBetweenQuery,
} from '@renderer/features/calendar/api/queries';
import { event, id } from '../../fixtures/calendar';

// What a change on the calendar's grid writes to the cached reads as it is made, and puts back.

const at = (hour: number, day = 24) => new Date(2026, 5, day, hour);
const WEEK = { start: new Date(2026, 5, 22), end: new Date(2026, 5, 29) };
const NEXT_WEEK = { start: new Date(2026, 5, 29), end: new Date(2026, 6, 6) };
const TASK = { id: 'tsk_1' as TaskId, title: 'Fix login', status: TaskStatus.NOT_STARTED };

const block = (fields: Partial<TimeBlock> = {}): TimeBlock => ({
  id: 'tbk_1' as TimeBlockId,
  taskId: TASK.id,
  startAt: at(10),
  endAt: at(11),
  task: TASK,
  createdAt: at(0),
  updatedAt: at(0),
  ...fields,
});

describe('time scheduled for a task', () => {
  it('shows a stretch at its new time wherever it is read, and puts it back', async () => {
    const client = new QueryClient();
    const week = timeBlocksBetweenQuery(WEEK).queryKey;
    const one = trpc.timeBlocks.get.queryKey({ id: block().id });
    const other = block({ id: 'tbk_2' as TimeBlockId });
    client.setQueryData(week, [block(), other]);
    client.setQueryData(one, block());

    const rollback = await writeGridWriteToCaches(client, {
      kind: 'retime',
      id: block().id,
      startAt: at(14),
      endAt: at(15),
    });
    expect(client.getQueryData(week)).toEqual([block({ startAt: at(14), endAt: at(15) }), other]);
    // a stretch that didn't move is the same object: the grid takes it as no change
    expect(client.getQueryData(week)?.[1]).toBe(other);
    expect(client.getQueryData(one)).toMatchObject({ startAt: at(14), endAt: at(15) });

    rollback();
    expect(client.getQueryData(week)).toEqual([block(), other]);
    expect(client.getQueryData(one)).toEqual(block());
  });

  it('draws an hour scheduled from a task in the ranges that hold it and the task’s own list', async () => {
    const client = new QueryClient();
    const week = timeBlocksBetweenQuery(WEEK).queryKey;
    const next = timeBlocksBetweenQuery(NEXT_WEEK).queryKey;
    const mine = trpc.timeBlocks.listForTask.queryKey({ taskId: TASK.id });
    const theirs = trpc.timeBlocks.listForTask.queryKey({ taskId: 'tsk_2' as TaskId });
    const later = block({ startAt: at(16), endAt: at(17) });
    client.setQueryData(week, [later]);
    client.setQueryData(next, []);
    client.setQueryData(mine, []);
    client.setQueryData(theirs, []);

    const write = { kind: 'schedule', taskId: TASK.id, startAt: at(9), endAt: at(10) } as const;
    const rollback = await writeGridWriteToCaches(client, write, TASK);
    const drawn = client.getQueryData(week);
    // by start, as core lists them, and only once though the caches are written twice
    expect(drawn).toHaveLength(2);
    expect(drawn?.[0]).toMatchObject({
      taskId: TASK.id,
      startAt: at(9),
      endAt: at(10),
      task: TASK,
    });
    expect(drawn?.[0].id).toMatch(/^tbk_/);
    expect(drawn?.[1]).toBe(later);
    expect(client.getQueryData(mine)).toHaveLength(1);
    expect(client.getQueryData(next)).toEqual([]);
    expect(client.getQueryData(theirs)).toEqual([]);

    rollback();
    expect(client.getQueryData(week)).toEqual([later]);
    expect(client.getQueryData(mine)).toEqual([]);
  });

  it('draws nothing for a task it knows nothing of', async () => {
    const client = new QueryClient();
    const week = timeBlocksBetweenQuery(WEEK).queryKey;
    client.setQueryData(week, []);
    await writeGridWriteToCaches(client, {
      kind: 'schedule',
      taskId: TASK.id,
      startAt: at(9),
      endAt: at(10),
    });
    expect(client.getQueryData(week)).toEqual([]);
  });

  it('takes an unscheduled stretch out of every read', async () => {
    const client = new QueryClient();
    const week = timeBlocksBetweenQuery(WEEK).queryKey;
    const other = block({ id: 'tbk_2' as TimeBlockId });
    client.setQueryData(week, [block(), other]);
    const rollback = await writeGridWriteToCaches(client, { kind: 'unschedule', id: block().id });
    expect(client.getQueryData(week)).toEqual([other]);
    rollback();
    expect(client.getQueryData(week)).toEqual([block(), other]);
  });
});

describe('a task on the day it is due', () => {
  const task = { ...TASK, dueDate: '2026-06-24' } as TaskListItem;

  it('shows its new due date in the grid’s read of tasks, and puts it back', async () => {
    const client = new QueryClient();
    const due = tasksDueBetweenQuery(WEEK).queryKey;
    client.setQueryData(due, [task]);
    const rollback = await writeGridWriteToCaches(client, {
      kind: 'due',
      taskId: TASK.id,
      dueDate: '2026-06-26',
    });
    expect(client.getQueryData(due)?.[0].dueDate).toBe('2026-06-26');
    rollback();
    expect(client.getQueryData(due)).toEqual([task]);
  });

  it('is found in a cached list of tasks, as a block draws it', () => {
    const client = new QueryClient();
    expect(cachedBlockTask(client, TASK.id)).toBeUndefined();
    client.setQueryData(tasksDueBetweenQuery(WEEK).queryKey, [task]);
    expect(cachedBlockTask(client, TASK.id)).toEqual(TASK);
    expect(cachedBlockTask(client, 'tsk_2' as TaskId)).toBeUndefined();
  });
});

describe('a one-off event', () => {
  it('shows its new timing in the ranges that hold it and in its own read', async () => {
    const client = new QueryClient();
    const row = event({ id: id('evt_1'), startAt: at(10), endAt: at(11) });
    const other = event({ id: id('evt_2'), startAt: at(12), endAt: at(13) });
    const range = trpc.events.listForCalendar.queryKey({ start: WEEK.start, end: WEEK.end });
    const one = trpc.events.get.queryKey({ id: row.id });
    client.setQueryData(range, [row, other]);
    client.setQueryData(one, row);

    const rollback = await patchEventInCaches(
      client,
      row.id,
      cachedTiming({ startAt: at(14), endAt: at(15) }),
    );
    expect(client.getQueryData(range)).toEqual([{ ...row, startAt: at(14), endAt: at(15) }, other]);
    expect(client.getQueryData(range)?.[1]).toBe(other);
    expect(client.getQueryData(one)).toMatchObject({ startAt: at(14), endAt: at(15) });

    rollback();
    expect(client.getQueryData(range)).toEqual([row, other]);
    expect(client.getQueryData(one)).toEqual(row);
  });

  it('keeps an all-day one’s dates and instants together', () => {
    const timing: Partial<Event> = cachedTiming({ startDate: '2026-06-25', endDate: '2026-06-27' });
    expect(timing).toEqual({
      startDate: '2026-06-25',
      endDate: '2026-06-27',
      startAt: new Date(2026, 5, 25),
      endAt: new Date(2026, 5, 27),
    });
  });
});
