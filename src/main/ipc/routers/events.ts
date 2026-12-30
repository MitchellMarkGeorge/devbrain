import { z } from 'zod';
import { dateStringSchema } from '@common/dates';
import { originalStartSchema } from '@common/original-starts';
import { hexColorSchema } from '@common/color';
import { safeUrlSchema } from '@common/safe-url';
import { timeZoneSchema } from '@main/core/shared/dates';
import {
  type Event,
  type EventInstance,
  EventKind,
  type EventMeetings,
  EventStatus,
  SEARCH_LINK_SOURCES,
} from '@common/types';
import {
  createEvent,
  deleteEvent,
  deleteOccurrence,
  getEvent,
  getEventInstance,
  listEventsForCalendar,
  listMeetings,
  updateEvent,
  updateOccurrence,
} from '@main/core/events';
import { setEventFavorite } from '@main/core/favorites';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId } from '../zod';

// The calendar's events. Events on a synced calendar are read-only: writes to them, or creating one
// there, fail with external_read_only.

const byId = z.object({ id: zId('event') });

// An occurrence of a series by its start in the series: an expanded occurrence's start, or a
// moved or edited occurrence's originalStartAt.
const occurrence = z.object({
  seriesId: zId('event'),
  originalStartAt: originalStartSchema,
  scope: z.enum(['this', 'following']),
});

// what create and update share; an all-day event's dates are YYYY-MM-DD, the end exclusive
const fields = {
  description: z.string().optional(),
  calendarId: zId('calendar').optional(),
  allDay: z.boolean().optional(),
  startDate: dateStringSchema.optional(),
  endDate: dateStringSchema.optional(),
  timeZone: timeZoneSchema.optional(),
  location: z.string().optional(),
  status: z.enum(EventStatus).optional(),
  kind: z.enum(EventKind).optional(),
};

export const eventsRouter = t.router({
  // every event of the visible calendars that may occur in [start, end], unpaged: a series once,
  // with its rule and exdates, for FullCalendar to expand. A range before what synced calendars
  // mirror has its older events fetched from their sources first (see listEventsForCalendar)
  listForCalendar: wsProcedure
    .input(
      z.object({
        start: z.date(),
        end: z.date(),
        // only these calendars, among the visible ones
        calendarIds: z.array(zId('calendar')).optional(),
      }),
    )
    .query(
      ({ ctx, input: { start, end, ...options } }): Promise<Event[]> =>
        listEventsForCalendar(ctx.ws, ctx.workspace.fetchHistory, start, end, options),
    ),

  // the visible calendars' events of the last week and the next four, each with its meetings then,
  // for a link picker with nothing typed; `exclude` leaves out the meetings linked from any of
  // these, as search's does
  listMeetings: wsProcedure
    .input(
      z.object({
        exclude: z
          .object({ linkedFrom: z.array(z.enum(SEARCH_LINK_SOURCES)).optional() })
          .optional(),
      }),
    )
    .query(
      ({ ctx, input }): Promise<EventMeetings[]> =>
        listMeetings(ctx.ws, ctx.workspace.fetchHistory, input.exclude),
    ),

  get: wsProcedure.input(byId).query(({ ctx, input }): Event => getEvent(ctx.ws.db, input.id)),

  // what a note's or task's event link names (an EventRef), as it is now: an override, or the
  // series at that occurrence, or a one-off; and whether it is cancelled. `originalStart` may be left
  // out for a one-off or an override
  getInstance: wsProcedure
    .input(z.object({ eventId: zId('event'), originalStart: originalStartSchema.optional() }))
    .query(({ ctx, input }): EventInstance => getEventInstance(ctx.ws.db, input)),

  // on the default local calendar when no calendarId is given
  create: wsProcedure
    .input(
      z.object({
        ...fields,
        title: z.string(),
        startAt: z.date(),
        endAt: z.date(),
        recurrenceRule: z.string().optional(),
        color: hexColorSchema.optional(),
        meetingUrl: safeUrlSchema.optional(),
      }),
    )
    .mutation(({ ctx, input }): Event => createEvent(ctx.ws, input)),

  // a null recurrenceRule makes a series a one-off; a null color falls back to the calendar's; a
  // null meetingUrl removes the link
  update: wsProcedure
    .input(
      byId.extend({
        ...fields,
        title: z.string().optional(),
        startAt: z.date().optional(),
        endAt: z.date().optional(),
        recurrenceRule: z.string().nullable().optional(),
        color: hexColorSchema.nullable().optional(),
        // null removes the link
        meetingUrl: safeUrlSchema.nullable().optional(),
      }),
    )
    .mutation(({ ctx, input: { id, ...updates } }): Event => updateEvent(ctx.ws, id, updates)),

  // a hard delete; a series takes its moved and edited occurrences with it
  delete: wsProcedure.input(byId).mutation(({ ctx, input }): void => deleteEvent(ctx.ws, input.id)),

  // One occurrence of a series ("this") or it and every later one ("following"); the whole series
  // goes through update. Returns the occurrence's own row for "this", and the series starting at the
  // occurrence for "following". "this" refuses a calendarId or recurrenceRule.
  updateOccurrence: wsProcedure
    .input(
      occurrence.extend({
        ...fields,
        title: z.string().optional(),
        startAt: z.date().optional(),
        endAt: z.date().optional(),
        recurrenceRule: z.string().nullable().optional(),
        color: hexColorSchema.nullable().optional(),
        // null removes the link
        meetingUrl: safeUrlSchema.nullable().optional(),
      }),
    )
    .mutation(
      ({ ctx, input: { seriesId, originalStartAt, scope, ...updates } }): Event =>
        updateOccurrence(ctx.ws, { seriesId, originalStartAt }, scope, updates),
    ),

  // "this" cancels the occurrence; "following" ends the series before it. The whole series goes
  // through delete.
  deleteOccurrence: wsProcedure
    .input(occurrence)
    .mutation(({ ctx, input: { scope, ...ref } }): void => deleteOccurrence(ctx.ws, ref, scope)),

  // the state wanted, not a toggle: a repeat changes nothing. A synced event can be favorited.
  setFavorite: wsProcedure
    .input(byId.extend({ favorite: z.boolean() }))
    .mutation(({ ctx, input }): Event => setEventFavorite(ctx.ws, input.id, input.favorite)),
});
