import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { fromDateString } from '@common/dates';
import type { EventId, TaskId, TimeBlockId } from '@common/ids';
import type { Event, TimeBlock, TimeBlockTask } from '@common/types';
import { ipc } from '@renderer/ipc';
import { patchTaskInCaches } from '@renderer/features/tasks/api/queries';
import type { GridWrite } from '../lib/grid-change';
import type { EventPatch } from '../lib/occurrence';

// What a change on the calendar's grid writes to the cached reads as it is made, so the grid, the
// panel and an open sheet all show it on the frame it was let go, before core has answered. Each
// returns the function that puts the caches back, for a write that fails; the write's own change
// event then refetches the real rows (the query invalidator), as it does after any write.

type Rollback = () => void;

/**
 * Writes `update` over every cached read `matches`, first cancelling what is in flight (so a read
 * that started before the write can't overwrite it), as `patchTaskInCaches` does. `update` is
 * given a read's data and key, returns the same data for a read it doesn't change, and is safe to
 * run twice.
 */
async function writeCaches(
  queryClient: QueryClient,
  matches: (query: { queryKey: QueryKey }) => boolean,
  update: (data: unknown, queryKey: QueryKey) => unknown,
): Promise<Rollback> {
  const snapshot = queryClient.getQueriesData({ predicate: matches });
  const write = () => {
    for (const [queryKey, data] of queryClient.getQueriesData({ predicate: matches })) {
      if (data === undefined) continue;
      const next = update(data, queryKey);
      if (next !== data) queryClient.setQueryData(queryKey, next);
    }
  };
  // at once, so the change shows on the frame it was made; then again once what was in flight is
  // cancelled, in case a read landed in between
  write();
  await queryClient.cancelQueries({ predicate: matches });
  write();
  return () => {
    for (const [queryKey, data] of snapshot) queryClient.setQueryData(queryKey, data);
  };
}

const routerOf = (queryKey: QueryKey): string | undefined =>
  Array.isArray(queryKey[0]) ? String(queryKey[0][0]) : undefined;
const routeOf = (queryKey: QueryKey): string | undefined =>
  Array.isArray(queryKey[0]) ? String(queryKey[0][1]) : undefined;
const inputOf = (queryKey: QueryKey): Record<string, unknown> | undefined =>
  (queryKey[1] as { input?: Record<string, unknown> } | undefined)?.input;
const reads =
  (router: string) =>
  ({ queryKey }: { queryKey: QueryKey }) =>
    routerOf(queryKey) === router;

const hasId = (value: unknown, id: string): boolean =>
  typeof value === 'object' && value !== null && (value as { id?: unknown }).id === id;

// `patch` over the row with `id`, where a read is that row or a list holding it
function patchRow(id: string, patch: object) {
  return (data: unknown): unknown => {
    if (Array.isArray(data)) {
      return data.some((row) => hasId(row, id))
        ? data.map((row: unknown) => (hasId(row, id) ? { ...(row as object), ...patch } : row))
        : data;
    }
    return hasId(data, id) ? { ...(data as object), ...patch } : data;
  };
}

/**
 * An event's new timing as its cached row holds it: a timed one's start and end; an all-day one's
 * dates, and the instants its row keeps beside them.
 */
export function cachedTiming(patch: EventPatch): Partial<Event> {
  const timing: Partial<Event> = {};
  if (patch.startAt) timing.startAt = patch.startAt;
  if (patch.endAt) timing.endAt = patch.endAt;
  if (patch.startDate) {
    timing.startDate = patch.startDate;
    timing.startAt = fromDateString(patch.startDate);
  }
  if (patch.endDate) {
    timing.endDate = patch.endDate;
    timing.endAt = fromDateString(patch.endDate);
  }
  return timing;
}

/**
 * A one-off event's new timing, in every cached read that holds its row (the grid's and the
 * agenda's ranges, the sheet's `events.get`). Not for a series: what a change to one writes
 * (a row for the occurrence, a rule moved to other days) is core's to work out.
 */
export function patchEventInCaches(
  queryClient: QueryClient,
  id: EventId,
  patch: Partial<Event>,
): Promise<Rollback> {
  return writeCaches(queryClient, reads('events'), patchRow(id, patch));
}

// whether a `timeBlocks.listBetween` read's range holds a stretch of time
function overlaps(queryKey: QueryKey, block: Pick<TimeBlock, 'startAt' | 'endAt'>): boolean {
  const input = inputOf(queryKey);
  if (!(input?.start instanceof Date) || !(input.end instanceof Date)) return false;
  return block.startAt < input.end && block.endAt > input.start;
}

const byStart = (a: TimeBlock, b: TimeBlock) => a.startAt.getTime() - b.startAt.getTime();

/**
 * A task as a cached list of tasks holds it, as a block draws it (title and status), or undefined
 * when none has it: for the time scheduled from a row dragged in from the panel, which names only
 * its task.
 */
export function cachedBlockTask(queryClient: QueryClient, id: TaskId): TimeBlockTask | undefined {
  const find = (value: unknown): TimeBlockTask | undefined => {
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = find(item);
        if (found) return found;
      }
      return undefined;
    }
    if (typeof value !== 'object' || value === null) return undefined;
    const record = value as Record<string, unknown>;
    if (record.id === id && typeof record.title === 'string' && 'status' in record) {
      return { id, title: record.title, status: record.status as TimeBlockTask['status'] };
    }
    return find(record.pages) ?? find(record.items);
  };
  for (const [, data] of queryClient.getQueriesData({ predicate: reads('tasks') })) {
    const found = find(data);
    if (found) return found;
  }
  return undefined;
}

/**
 * What a write from the grid (`GridWrite`) changes in the cached reads, before it is sent:
 *
 * - `retime`: the stretch's start and end, wherever a read holds it;
 * - `schedule`: a stretch for the task in every range read that holds those hours, and in the
 *   task's own list, under an id of its own until the read after the write brings core's. Drawn
 *   from `task` (the task's title and status); with none, nothing is drawn until then;
 * - `due`: the task's due date, in every cached read of tasks (`patchTaskInCaches`);
 * - `unschedule`: the stretch gone from every read.
 */
export function writeGridWriteToCaches(
  queryClient: QueryClient,
  write: GridWrite,
  task?: TimeBlockTask,
): Promise<Rollback> {
  switch (write.kind) {
    case 'retime':
      return writeCaches(
        queryClient,
        reads('timeBlocks'),
        patchRow(write.id, { startAt: write.startAt, endAt: write.endAt }),
      );
    case 'schedule': {
      if (!task) return Promise.resolve(() => {});
      const now = new Date();
      const block: TimeBlock = {
        id: `tbk_pending-${crypto.randomUUID()}` as TimeBlockId,
        taskId: write.taskId,
        startAt: write.startAt,
        endAt: write.endAt,
        task,
        createdAt: now,
        updatedAt: now,
      };
      return writeCaches(queryClient, reads('timeBlocks'), (data, queryKey) => {
        if (!Array.isArray(data) || data.some((row) => hasId(row, block.id))) return data;
        const holds =
          routeOf(queryKey) === 'listBetween'
            ? overlaps(queryKey, block)
            : routeOf(queryKey) === 'listForTask' && inputOf(queryKey)?.taskId === write.taskId;
        return holds ? [...(data as TimeBlock[]), block].sort(byStart) : data;
      });
    }
    case 'due':
      return patchTaskInCaches(queryClient, [write.taskId], { dueDate: write.dueDate });
    case 'unschedule':
      return writeCaches(queryClient, reads('timeBlocks'), (data) =>
        Array.isArray(data) && data.some((row) => hasId(row, write.id))
          ? data.filter((row) => !hasId(row, write.id))
          : data,
      );
  }
}

/**
 * Saves what a change on the grid makes (`gridWriteOf`), or what takes one back (`undoOf`): the
 * cached reads first (`writeGridWriteToCaches`), so it shows at once everywhere, then core; a write that
 * fails puts the caches back and rejects. Resolves to the id of the time a `schedule` created.
 * `task` is what a `schedule` draws its stretch from until core's is read.
 */
export async function saveGridWrite(
  queryClient: QueryClient,
  write: GridWrite,
  task?: TimeBlockTask,
): Promise<TimeBlockId | undefined> {
  const rollback = await writeGridWriteToCaches(queryClient, write, task);
  try {
    switch (write.kind) {
      case 'retime':
        await ipc.timeBlocks.update.mutate({
          id: write.id,
          startAt: write.startAt,
          endAt: write.endAt,
        });
        return undefined;
      case 'schedule':
        return (
          await ipc.timeBlocks.create.mutate({
            taskId: write.taskId,
            startAt: write.startAt,
            endAt: write.endAt,
          })
        ).id;
      case 'due':
        await ipc.tasks.update.mutate({ id: write.taskId, dueDate: write.dueDate });
        return undefined;
      case 'unschedule':
        await ipc.timeBlocks.delete.mutate({ id: write.id });
        return undefined;
    }
  } catch (error) {
    rollback();
    throw error;
  }
}
