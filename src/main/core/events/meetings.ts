import type { EventId } from '@common/ids';
import { notes } from '@main/db/schema/notes';
import { and, inArray, isNull } from 'drizzle-orm';
import { originalStartKey } from '@common/original-starts';
import { occurrencesBetween } from '@common/recurrence';
import type {
  DayRange,
  Event,
  EventMeetings,
  EventRef,
  Meeting,
  OriginalStart,
  SearchLinkSource,
} from '@common/types';
import type { Db } from '../shared/db';
import { refOf } from './refs';

// Events expanded into their meetings in a range, for what offers meetings to open, link or
// mention: a search (SearchService) and the link pickers' list (EventService.listMeetings). "Meeting"
// as the UI says it: an occurrence, or a one-off (docs/calendar/glossary.md).

/**
 * The event's meetings in the range, in time order, as the calendar draws them
 * (`occurrencesBetween`): a series' without its cancelled occurrences and its overrides, which have
 * rows of their own to expand beside it.
 */
export function meetingsIn(event: Event, { start, end }: DayRange): Meeting[] {
  return occurrencesBetween(event, start, end).map((occurrence) => ({
    originalStart: occurrence.originalStart,
    startAt: occurrence.start,
  }));
}

/** The event a ref to one of this event's meetings names: an override's series, else itself. */
export function refEventId(event: Pick<Event, 'id' | 'seriesId'>): EventId {
  return event.seriesId ?? event.id;
}

/** The meetings linked from what a list leaves out, by event. */
export class LinkedMeetings {
  private readonly starts = new Map<EventId, Map<string, OriginalStart>>();

  constructor(refs: readonly EventRef[]) {
    for (const { eventId, originalStart } of refs) {
      const starts = this.starts.get(eventId) ?? new Map<string, OriginalStart>();
      starts.set(originalStartKey(originalStart), originalStart);
      this.starts.set(eventId, starts);
    }
  }

  has(eventId: EventId, originalStart: OriginalStart): boolean {
    return this.starts.get(eventId)?.has(originalStartKey(originalStart)) ?? false;
  }

  startsOf(eventId: EventId): OriginalStart[] {
    return [...(this.starts.get(eventId)?.values() ?? [])];
  }
}

/**
 * Which meetings of these events (`refEventId`) any of `sources` links to, a note in the trash not
 * counting.
 */
export function linkedMeetings(
  db: Db,
  eventIds: EventId[],
  sources: readonly SearchLinkSource[],
): LinkedMeetings {
  const refsFrom = {
    note: () =>
      db
        .select({
          linkedEventId: notes.linkedEventId,
          linkedEventOriginalStart: notes.linkedEventOriginalStart,
        })
        .from(notes)
        .where(and(isNull(notes.archivedAt), inArray(notes.linkedEventId, eventIds)))
        .all()
        .flatMap((row) => refOf(row) ?? []),
  } satisfies Record<SearchLinkSource, () => EventRef[]>;
  return new LinkedMeetings(eventIds.length ? sources.flatMap((kind) => refsFrom[kind]()) : []);
}

/**
 * Each event with its meetings in the range, less those any of `linkedFrom` links to. An event left
 * with none is left out.
 */
export function withMeetings(
  db: Db,
  events: readonly Event[],
  range: DayRange,
  linkedFrom: readonly SearchLinkSource[],
): EventMeetings[] {
  const linked = linkedMeetings(db, [...new Set(events.map(refEventId))], linkedFrom);
  return events.flatMap((event) => {
    const meetings = meetingsIn(event, range).filter(
      ({ originalStart }) => !linked.has(refEventId(event), originalStart),
    );
    return meetings.length > 0 ? [{ event, meetings }] : [];
  });
}
