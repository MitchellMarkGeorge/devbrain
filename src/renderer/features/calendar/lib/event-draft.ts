import { DateTime } from 'luxon';
import type { EventInput } from '@fullcalendar/react';
import type { CalendarId } from '@common/ids';
import { toDateString } from '@common/dates';
import type { SheetItem } from '@renderer/sheets/types';
import { timedInput } from '@renderer/shared/lib/calendar/event-input';
import { meetingUrlOf } from './meeting-url';
import type { EventPatch } from './occurrence';
import { sameTiming, timingPatch, type ShownTiming } from './timing';

// The changes made to an event in its sheet and not saved yet: nothing is written until Save,
// which writes them as one edit, so a series asks which occurrences once for all of them.

/** What the sheet edits of an event, as its fields hold it: text as it is typed. */
export interface EventFields {
  title: string;
  timing: ShownTiming;
  recurrenceRule: string | null;
  calendarId: CalendarId;
  /** '' for none, as the fields under it */
  location: string;
  /** as the sheet shows a link: with no `https://` */
  meetingUrl: string;
  description: string;
}

/** An event's unsaved changes: the fields changed, over the event as it is saved. */
export interface EventDraft {
  /** the sheet's item they are for, as the URL names it */
  item: Pick<SheetItem, 'id' | 'originalStart'>;
  /** the event's fields as they are saved, which say what is a change */
  saved: EventFields;
  /** only those changed: a field put back to what is saved is dropped */
  fields: Partial<EventFields>;
  /** it has been saved, and is only shown until the sheet has moved to the item that holds it */
  settled?: boolean;
}

const TEXT_FIELDS = ['title', 'location', 'meetingUrl', 'description'] as const;

/** The fields with `change` made to them, those now exactly as saved dropped. */
export function changeFields(
  fields: Partial<EventFields>,
  change: Partial<EventFields>,
  saved: EventFields,
): Partial<EventFields> {
  const next = { ...fields, ...change };
  if (next.timing && sameTiming(next.timing, saved.timing)) delete next.timing;
  for (const key of ['recurrenceRule', 'calendarId', ...TEXT_FIELDS] as const) {
    if (next[key] === saved[key]) delete next[key];
  }
  return next;
}

/**
 * What the draft changes, in the sheet's order and its words: "title", "time". Text that differs
 * by the space around it alone is no change.
 */
export function changedLabels({ fields, saved }: Pick<EventDraft, 'fields' | 'saved'>): string[] {
  const text = (key: (typeof TEXT_FIELDS)[number], label: string) =>
    fields[key] !== undefined && fields[key].trim() !== saved[key].trim() ? [label] : [];
  return [
    ...text('title', 'title'),
    ...(fields.timing ? timingLabels(saved.timing, fields.timing) : []),
    ...(fields.recurrenceRule !== undefined ? ['repeat'] : []),
    ...(fields.calendarId !== undefined ? ['calendar'] : []),
    ...text('location', 'location'),
    ...text('meetingUrl', 'meeting link'),
    ...text('description', 'description'),
  ];
}

function timingLabels(from: ShownTiming, to: ShownTiming): string[] {
  if (sameTiming(from, to)) return [];
  const day = (date: Date) => DateTime.fromJSDate(date).startOf('day');
  const days = day(to.start).diff(day(from.start), 'days').days;
  // the old times on the new day: the same as the new ones when only the day moved
  const moved = (date: Date) => DateTime.fromJSDate(date).plus({ days: Math.round(days) });
  const timesMoved =
    moved(from.start).toMillis() !== to.start.getTime() ||
    moved(from.end).toMillis() !== to.end.getTime();
  return [...(days !== 0 ? ['date'] : []), ...(timesMoved ? ['time'] : [])];
}

/** "title", "title and time", "title, time and location" */
export function listText(items: readonly string[]): string {
  return items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Whether a meeting link typed is one, or none. */
export function isMeetingLink(text: string): boolean {
  return meetingUrlOf(text) !== null;
}

/**
 * The draft as one edit, for `events.update`: only what it changes. Null when it can't be saved: it
 * changes nothing, its title is empty, or its meeting link isn't a link.
 */
export function draftPatch({ fields, saved }: Pick<EventDraft, 'fields' | 'saved'>) {
  const changed = changedLabels({ fields, saved });
  if (changed.length === 0) return null;
  const patch: EventPatch = {};
  if (fields.title !== undefined && changed.includes('title')) {
    const title = fields.title.trim();
    if (!title) return null;
    patch.title = title;
  }
  if (fields.meetingUrl !== undefined && changed.includes('meeting link')) {
    const url = meetingUrlOf(fields.meetingUrl);
    if (url === null) return null;
    patch.meetingUrl = url ?? null;
  }
  if (fields.timing) Object.assign(patch, timingPatch(saved.timing, fields.timing));
  if (fields.recurrenceRule !== undefined) patch.recurrenceRule = fields.recurrenceRule;
  if (fields.calendarId !== undefined) patch.calendarId = fields.calendarId;
  if (fields.location !== undefined && changed.includes('location')) {
    patch.location = fields.location.trim();
  }
  if (fields.description !== undefined && changed.includes('description')) {
    patch.description = fields.description.trim() === '' ? '' : fields.description;
  }
  return patch;
}

/**
 * The calendar's items with the event in the sheet drawn as its draft has it (its title, day and
 * times), so a new time is seen against the rest of the week before it is saved. `shown` is the
 * item the sheet shows (`useSelectedOccurrence`), one occurrence of a series. The item is marked
 * (`draft` in its props): its start isn't the one the event has, and dragging it changes the draft.
 */
export function withEventDraft(
  items: EventInput[],
  shown: { id: string | undefined; start: Date | undefined },
  fields: Partial<EventFields> | undefined,
): EventInput[] {
  if (!fields || shown.id === undefined || (!fields.timing && fields.title === undefined)) {
    return items;
  }
  const { timing, title } = fields;
  return items.map((item) => {
    const props = item.extendedProps as { occurrenceOf?: string } | undefined;
    if ((props?.occurrenceOf ?? item.id) !== shown.id) return item;
    if (props?.occurrenceOf && shown.start && !startsAt(item, shown.start)) return item;
    // an all-day item's start and end are days as text (`toEventInputs`), a timed one's instants,
    // or its days when it is a day or longer (`timedInput`)
    const rest: Record<string, unknown> = { ...props };
    delete rest.timed;
    const drawn = !timing
      ? { extendedProps: props }
      : timing.allDay
        ? {
            allDay: true,
            start: toDateString(timing.start),
            end: toDateString(timing.end),
            extendedProps: rest,
          }
        : timedInput(timing.start, timing.end, rest);
    // only a local event has a draft, so `editable` is there for its length alone, which the
    // draft's timing decides anew
    const kept = { ...item };
    if (timing) delete kept.editable;
    return {
      ...kept,
      ...(title?.trim() && { title: title.trim() }),
      ...drawn,
      extendedProps: { ...drawn.extendedProps, draft: true },
    };
  });
}

/**
 * Whether an item handed to the calendar starts at `date`: an all-day one, on that day; a timed
 * one drawn across its days (`timedInput`), at that instant.
 */
export function startsAt(item: EventInput, date: Date): boolean {
  const start = (item.extendedProps as { timed?: { start: Date } } | undefined)?.timed?.start;
  if (start) return start.getTime() === date.getTime();
  return item.start instanceof Date
    ? item.start.getTime() === date.getTime()
    : item.start === toDateString(date);
}
