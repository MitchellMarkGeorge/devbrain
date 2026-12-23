import { z } from 'zod';
import { DateTime } from 'luxon';
import { isId, type EventId } from '@common/ids';
import type { AppSettings } from '@common/types';
import {
  originalStartParam,
  originalStartParamSchema,
  sheetParam,
  type SheetId,
} from '@renderer/shared/lib/sheet';
import type { OriginalStart } from '@common/types';

// The calendar page's search params (docs/renderer/implementation-plan.md, "Search params ›
// /app/calendar"), each `.optional().catch(undefined)`, so a bad value drops that one field back to
// its default rather than failing the page. A missing param means "the setting's default" or
// "today", read at render (`resolveCalendarSearch`), so no default is ever written into the URL.
// Which calendars show is not here: core keeps it per calendar (`calendars.setVisible`).

const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

export const CALENDAR_VIEWS = ['week', 'month', 'day'] as const;
export type CalendarViewParam = (typeof CALENDAR_VIEWS)[number];

/** A real day written `YYYY-MM-DD` (not `2026-02-30`). */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => DateTime.fromISO(value).isValid, 'Not a date');

/** What the calendar's sheet shows: an event, a task due (the agenda lists both), an event's note. */
export const CALENDAR_SHEET_KINDS = ['event', 'task', 'note', 'timeBlock'] as const;

export const calendarSearchSchema = z.object({
  view: optional(z.enum(CALENDAR_VIEWS)),
  /** the anchor day: the range shown is the week, day or month it falls in */
  date: optional(day),
  /** the event, task or note in the sheet: the id's prefix says which */
  sheet: sheetParam(CALENDAR_SHEET_KINDS),
  /**
   * with `sheet=evt_…` of a series: the original start of the occurrence shown, which identifies it
   * (an EventRef's `originalStart`): its day for an all-day series, its instant in ISO form for a
   * timed one (`originalStartParamSchema`). A note gives the occurrence it is for from its own link, so
   * it takes none
   */
  originalStart: optional(originalStartParamSchema),
});

export type CalendarSearch = z.infer<typeof calendarSearchSchema>;

/** The page's state, with every missing param filled in. */
export interface ResolvedCalendarSearch {
  view: CalendarViewParam;
  /** the anchor day, at local midnight */
  date: Date;
  /** the date param was missing: the page follows today */
  isToday: boolean;
  sheet: SheetId<(typeof CALENDAR_SHEET_KINDS)[number]> | undefined;
  /**
   * the original start of the occurrence of a series the sheet shows, as the param holds it (a day,
   * or an instant in ISO form); none with a task or a note
   */
  originalStart: string | undefined;
}

export function resolveCalendarSearch(
  search: CalendarSearch,
  settings: Pick<AppSettings, 'calendar'>,
  today: Date,
): ResolvedCalendarSearch {
  const date = search.date
    ? DateTime.fromISO(search.date).startOf('day').toJSDate()
    : DateTime.fromJSDate(today).startOf('day').toJSDate();
  const view = search.view ?? settings.calendar.defaultView;
  return {
    view,
    date,
    isToday: search.date === undefined,
    sheet: search.sheet,
    originalStart: search.sheet && isId('event', search.sheet) ? search.originalStart : undefined,
  };
}

/** Which of the tasks a view draws: those due on their day, and the time scheduled for them. */
export interface TasksShown {
  due: boolean;
  scheduled: boolean;
}

/**
 * Which of the tasks a view draws, from the workspace's settings (the Filter's "Tasks" and
 * Settings' "Only scheduled tasks"). With the tasks, a task is drawn on the day it is due, and the time scheduled for it
 * on the week's and day's grid; the month has no grid, and shows a task on its due day only. With
 * "Only scheduled tasks", no task is drawn on its due day: the time scheduled for it alone, on the grid
 * or, in the month, as a line on its day.
 */
export function tasksShown(
  settings: { showTasks: boolean; onlyScheduledTasks: boolean } | undefined,
  view: CalendarViewParam,
): TasksShown {
  const { showTasks = true, onlyScheduledTasks = false } = settings ?? {};
  if (!showTasks) return { due: false, scheduled: false };
  if (onlyScheduledTasks) return { due: false, scheduled: true };
  return { due: true, scheduled: view !== 'month' };
}

/** The sheet's search for an event: its id, and for an expanded occurrence of a series its start. */
export function openEventSearch(
  id: EventId,
  originalStart?: OriginalStart,
): Pick<CalendarSearch, 'sheet' | 'originalStart'> {
  return { sheet: id, originalStart: originalStart && originalStartParam(originalStart) };
}
