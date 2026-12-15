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

/** The route's sheet params, as its loader depends on them. */
export interface SheetToLoad {
  id: SheetId | undefined;
  /** the calendar's `originalStart`: the occurrence of a series shown */
  originalStart?: string;
}

/**
 * Primes what the sheet of a page draws from, in the page's loader, beside the page's own reads
 * (`loadPage`, which waits for them both `PAGE_LOAD_WAIT_MS` at most): the item, and what each of
 * its sections reads. The router shows the page as it was (the sheet closed, or on the item before)
 * until then, so the sheet usually draws whole on its first frame: no skeleton, and no section
 * arriving after the others and moving them. A slower read opens the sheet on its own loading
 * state (`SheetBodySkeleton`).
 *
 * It only primes React Query's cache; the sheet's content still reads its own data, with the same
 * queries. Never fails: an item that is gone, or a read that fails, is the sheet's to show.
 */
export async function primeSheet(context: RouterContext, { id, originalStart }: SheetToLoad) {
  if (!id) return;
  const reads = isId('task', id)
    ? primeTaskSheet(context, id)
    : isId('note', id)
      ? primeNoteSheet(context, id)
      : isId('timeBlock', id)
        ? primeTimeSheet(context, id)
        : isId('event', id)
          ? primeEventSheet(context, id, originalStart)
          : Promise.resolve();
  await reads.catch(noop);
}

// `TaskSheet`: the task, its link's and its parent's pills, its subtasks, its note's card
// and what mentions it
async function primeTaskSheet(context: RouterContext, id: TaskId) {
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
async function primeTimeSheet(context: RouterContext, id: TimeBlockId) {
  const block = await primer(context)(context.trpc.timeBlocks.get.queryOptions({ id }));
  await primeTaskSheet(context, block.taskId);
}

// `NoteSheet`: the note and its markdown, the occurrence over it (its strip and "‹ Event"), and
// its pills: the task it links to, the tasks made from it and what mentions it
async function primeNoteSheet(context: RouterContext, id: NoteId) {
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
async function primeEventSheet(
  context: RouterContext,
  id: EventId,
  originalStart: string | undefined,
) {
  const { trpc } = context;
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
    prime(eventNoteQuery(eventRef)),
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
