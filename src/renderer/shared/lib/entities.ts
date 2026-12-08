import { linkOptions } from '@tanstack/react-router';
import { isId, type WorkspaceId } from '@common/ids';
import { occurrenceToOpen } from '@common/occurrences';
import {
  LinkState,
  type Event,
  type EventInstance,
  type EventSummary,
  type OriginalStart,
} from '@common/types';
import { toDateString } from '@common/dates';
import { originalStartParam } from './sheet';
import { originalStartToDate, originalStartOf } from '@common/original-starts';

// Where an entity's page is, by its id's prefix (tsk_, prj_, nte_, evt_): the one place that knows,
// for useOpenEntity, links and tests.

/**
 * What opening an entity needs: its id, and for an event the instance to show. A summary of one
 * (`EventSummary`, a note's or task's `link`) is one as it is.
 */
export interface EntityRef {
  id: string;
  /**
   * an event's start (the occurrence's, for one of a series) or a scheduled time's, to open the
   * calendar on its day
   */
  startAt?: Date | null;
  /** for an occurrence of a series: its original start, which the sheet shows (the calendar's `originalStart`) */
  originalStart?: OriginalStart | null;
  /** an event no longer on the calendar: shown in the sheet, on no day of its own */
  cancelled?: boolean;
}

/**
 * An event as it opens when nothing names an occurrence of it (search, Recents, Favorites, a mention):
 * a series on its next occurrence, or its last once it has ended (`occurrenceToOpen`), so every place
 * opens it on the same one.
 */
export function eventEntityRef(event: Event, now: Date): EntityRef {
  if (event.recurrenceRule) {
    const start = occurrenceToOpen(event, now);
    return { id: event.id, startAt: originalStartToDate(start), originalStart: start };
  }
  return {
    id: event.id,
    startAt: originalStartToDate(originalStartOf(event)),
    cancelled: event.external?.state === LinkState.REMOVED,
  };
}

/**
 * The instance a note's or task's event link names (`events.getInstance`), summarised as a row's
 * `link` is (`EventSummary`): `originalStart` is the link's own for an occurrence of a series (its
 * row's too, and a start a series that stopped repeating no longer has), as core read it (an old
 * link's instant for an all-day occurrence is its day), null for a one-off.
 */
export function instanceSummary(
  instance: EventInstance,
  originalStart: OriginalStart | null,
): EventSummary {
  const { event } = instance;
  // a series that stopped repeating keeps the start too, so its sheet shows it no longer in the series
  const meeting =
    event.recurrenceRule !== null || event.seriesId !== null || instance.notInSeries === true;
  return {
    id: event.id,
    title: event.title,
    startAt: instance.start,
    color: event.color ?? event.calendarColor ?? null,
    originalStart: meeting ? (instance.originalStart ?? originalStart) : null,
    cancelled: instance.cancelled,
    ...(instance.notInSeries && { notInSeries: true }),
  };
}

/**
 * Where an entity opens, as options for a `Link` or `navigate`, or null for an id of no page: a
 * task, project or note's page, a time scheduled for a task (`tbk_…`, with its `startAt`) in the
 * sheet beside the calendar's week of it, or an event in the calendar's sheet on its day (events have no
 * page of their own), an occurrence of a series with its `originalStart`. A cancelled event opens in the
 * sheet on no day: it isn't drawn on one. Typed against the route tree, so a renamed route or a wrong search param
 * fails the build.
 */
export function entityLink(workspaceId: WorkspaceId, entity: EntityRef) {
  const { id } = entity;
  // a time scheduled for a task: the calendar's week of it, with the task's sheet at that time
  if (isId('timeBlock', id))
    return linkOptions({
      to: '/app/$workspaceId/calendar',
      params: { workspaceId },
      search: {
        view: 'week',
        date: entity.startAt ? toDateString(entity.startAt) : undefined,
        sheet: id,
      },
    });
  if (isId('task', id))
    return linkOptions({
      to: '/app/$workspaceId/tasks/$taskId',
      params: { workspaceId, taskId: id },
    });
  if (isId('project', id))
    return linkOptions({
      to: '/app/$workspaceId/projects/$projectId',
      params: { workspaceId, projectId: id },
    });
  if (isId('note', id))
    return linkOptions({
      to: '/app/$workspaceId/notes/$noteId',
      params: { workspaceId, noteId: id },
    });
  if (isId('event', id))
    return linkOptions({
      to: '/app/$workspaceId/calendar',
      params: { workspaceId },
      search: {
        date: entity.startAt && !entity.cancelled ? toDateString(entity.startAt) : undefined,
        sheet: id,
        originalStart: entity.originalStart ? originalStartParam(entity.originalStart) : undefined,
      },
    });
  return null;
}
