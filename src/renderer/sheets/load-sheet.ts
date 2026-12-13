import { noop, type QueryClient } from '@tanstack/react-query';
import { isId, type EventId, type NoteId, type TaskId, type TimeBlockId } from '@common/ids';
import type { RouterContext } from '@renderer/app/router';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { primeLinks } from '@renderer/shared/api/loaders';
import { mentionsQuery } from '@renderer/shared/api/mentions';
import type { SheetId } from '@renderer/shared/lib/sheet';
import { eventRefOf, seriesOccurrenceOf } from '@renderer/features/calendar/lib/occurrence';
import { noteContentQuery, noteTasksQuery } from '@renderer/features/notes/api/queries';
import {
  taskNoteQuery,
  taskNoteTasksQuery,
} from '@renderer/features/tasks/components/sections/TaskNoteSection';
import { subtasksQuery } from '@renderer/features/tasks/api/queries';
import { carriedFrom, carriedTasksQuery } from './EventCarriedTasks';
import { eventTasksQuery } from './EventLinkedTasks';
import { eventNoteQuery } from './EventNoteSection';
import { asksInstance, eventTargetOf, occurrenceStartOf } from './event-target';

/**
 * How long a navigation waits for its sheet's reads. They are local and take a frame or two; one
 * that lasts longer no longer holds the page back, and the sheet draws its own loading state.
 * Under the router's `defaultPendingMs`, so waiting for a sheet never shows the page as pending.
 */
export const SHEET_LOAD_WAIT_MS = 100;

/** The route's sheet params, as its loader depends on them. */
export interface SheetToLoad {
  id: SheetId | undefined;
  /** the calendar's `originalStart`: the occurrence of a series shown */
  originalStart?: string;
}

/**
 * Primes what the sheet of a page draws from, in the page's loader: the item, and what each of
 * its sections reads. The router shows the page as it was (the sheet closed, or on the item
 * before) until the loader is done, so the sheet draws whole on its first frame: no skeleton, and
 * no section arriving after the others and moving them.
 *
 * It only primes React Query's cache; the sheet's content still reads its own data, with the same
 * queries, and loads it itself when this was not run or gave up waiting. Never fails: an item
 * that is gone, or a read that fails, is the sheet's to show.
 */
export async function loadSheet(context: RouterContext, { id, originalStart }: SheetToLoad) {
  if (!id) return;
  const reads = isId('task', id)
    ? loadTaskSheet(context, id)
    : isId('note', id)
      ? loadNoteSheet(context, id)
      : isId('timeBlock', id)
        ? loadTimeSheet(context, id)
        : isId('event', id)
          ? loadEventSheet(context, id, originalStart)
          : Promise.resolve();
  await Promise.race([
    reads.catch(noop),
    new Promise((resolve) => setTimeout(resolve, SHEET_LOAD_WAIT_MS)),
  ]);
}

// `TaskSheet`: the task, its link's and its parent's pills, its subtasks, its note's card
// and what mentions it
async function loadTaskSheet(context: RouterContext, id: TaskId) {
  const { queryClient, trpc } = context;
  const prime = primer(context);
  // alongside the task, as they don't depend on it
  const sections = Promise.allSettled([
    queryClient.infiniteQuery({ ...subtasksQuery(id), staleTime: 'static' }),
    prime(taskNoteQuery(id)).then((notes) => {
      const note = notes.items[0];
      return note && prime(taskNoteTasksQuery(note.id));
    }),
    prime(mentionsQuery(id)),
  ]);
  const task = await prime(trpc.tasks.get.queryOptions({ id }));
  // the properties block (`TaskPropertyList`): its link's pill (the meeting it names, or the
  // note) and its parent's
  await Promise.allSettled([
    sections,
    primeLinks(context, {
      linkedNoteId: task.linkedNoteId,
      linkedEventId: task.linkedEventId,
      linkedEventOriginalStart: task.linkedEventOriginalStart,
      linkedTaskId: task.parentTaskId,
    }),
  ]);
}

// `ScheduledTimeSheet`: the time, then its task's sheet
async function loadTimeSheet(context: RouterContext, id: TimeBlockId) {
  const block = await primer(context)(context.trpc.timeBlocks.get.queryOptions({ id }));
  await loadTaskSheet(context, block.taskId);
}

// `NoteSheet`: the note and its markdown, the occurrence over it (its strip and "‹ Event"), and
// its pills: the task it links to, the tasks made from it and what mentions it
async function loadNoteSheet(context: RouterContext, id: NoteId) {
  const prime = primer(context);
  // alongside the note, as they don't depend on it
  const sections = Promise.allSettled([
    prime(noteContentQuery(id)),
    prime(mentionsQuery(id)),
    context.queryClient.infiniteQuery({ ...noteTasksQuery(id), staleTime: 'static' }),
  ]);
  const note = await prime(context.trpc.notes.get.queryOptions({ id }));
  await Promise.allSettled([
    sections,
    note.linkedTaskId && prime(context.trpc.tasks.get.queryOptions({ id: note.linkedTaskId })),
    note.linkedEventId &&
      prime(
        eventInstanceQuery({
          eventId: note.linkedEventId,
          originalStart: note.linkedEventOriginalStart,
        }),
      ),
  ]);
}

// `EventSheet`: the event, the instance of it shown (as `EventSheetTarget` works it out), an
// occurrence row's series, and that instance's note, tasks, mentions and carried tasks
async function loadEventSheet(
  context: RouterContext,
  id: EventId,
  originalStart: string | undefined,
) {
  const { queryClient, trpc } = context;
  const prime = primer(context);
  const now = new Date();
  const event = await prime(trpc.events.get.queryOptions({ id }));
  const occurrenceStart = occurrenceStartOf(event, originalStart, now);
  const instance = asksInstance(event, occurrenceStart)
    ? await prime(eventInstanceQuery({ eventId: id, originalStart: occurrenceStart }))
    : undefined;
  const target = eventTargetOf(event, occurrenceStart, instance);
  const eventRef = eventRefOf(target);
  const occurrence = seriesOccurrenceOf(target);
  await Promise.allSettled([
    prime(eventNoteQuery(eventRef)).then((notes) => {
      const note = notes.items[0];
      // its card's "2 tasks, 1 in progress"
      return note && queryClient.infiniteQuery({ ...noteTasksQuery(note.id), staleTime: 'static' });
    }),
    prime(eventTasksQuery(eventRef)),
    prime(mentionsQuery(eventRef.eventId, eventRef.originalStart)),
    occurrence &&
      prime(trpc.events.get.queryOptions({ id: occurrence.seriesId })).then((series) => {
        // "2 still open from Jun 16": the occurrence before, and what it left open
        const before = carriedFrom(series, occurrence, now);
        return before === undefined
          ? undefined
          : Promise.all([
              prime(carriedTasksQuery(series.id, before)),
              prime(eventInstanceQuery({ eventId: series.id, originalStart: before })),
            ]);
      }),
  ]);
}

// reads a query into the cache, or takes what the cache holds: as every loader primes
function primer({ queryClient }: RouterContext): QueryClient['query'] {
  return ((options) =>
    queryClient.query({ ...options, staleTime: 'static' })) as QueryClient['query'];
}
