import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EventId } from '@common/ids';
import type { Event, OriginalStart } from '@common/types';
import { originalStartKey, originalStartToDate, originalStartOf } from '@common/original-starts';
import { useFormat } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import {
  usePickerSearch,
  type PickerRow,
} from '@renderer/features/search/components/picker-search';
import { linkEventsQuery } from '@renderer/shared/api/events';
import {
  eventLinkOf,
  instancesOfFound,
  linkRange,
  occurrencesToPick,
  type EventLink,
  type OccurrenceToPick,
} from '@renderer/shared/lib/calendar/link-occurrences';

/** A link picker's event row: the event drawn, the day shown beside it, and what a pick links. */
export interface EventLinkRow extends PickerRow<Event> {
  key: string;
  /** where the instance a pick links starts */
  day: Date;
  link: EventLink;
}

const EVENT_TYPES = ['event'] as const;
const WITHOUT_NOTE = { withoutNote: true };

/**
 * The rows of a link picker's Events group (docs/calendar/occurrence-links.md, "Link pickers"):
 * while nothing is typed, the instances of the last week and the next four (each series expanded
 * into its occurrences), each a row with its day; once something is typed, the events search
 * finds, best first, a series expanded into the same instances (`foundRows`). Inside a
 * `PickerSearchFilter`.
 */
export function useEventLinkRows({
  offered = true,
  load = true,
  withoutNote = false,
}: {
  /** false: a picker not offering events, which loads and searches nothing */
  offered?: boolean;
  /** false: wait to load them (a closed menu) */
  load?: boolean;
  /**
   * leave out the instances that have a note, for a picker of what a note is for: each takes one.
   * Nothing is listed until they are known
   */
  withoutNote?: boolean;
} = {}): { rows: EventLinkRow[]; searching: boolean } {
  const { now } = useFormat();
  const events = useQuery({ ...linkEventsQuery(now), enabled: offered && load });
  // search leaves out single events with a note; this says which meetings of a series have one, and
  // which of the events listed while nothing is typed
  const linked = useQuery({
    ...trpc.notes.linkedMeetings.queryOptions(),
    enabled: offered && load && withoutNote,
  });
  const search = usePickerSearch(EVENT_TYPES, offered, withoutNote ? WITHOUT_NOTE : undefined);
  const instances = useMemo(
    () => occurrencesToPick(events.data ?? [], linkRange(now)),
    [events.data, now],
  );
  const taken = useMemo(
    () => new Set(linked.data?.map((ref) => instanceKey(ref.eventId, ref.originalStart)) ?? []),
    [linked.data],
  );
  if (!offered) return { rows: [], searching: false };
  if (withoutNote && linked.isPending) return { rows: [], searching: true };
  const rows: EventLinkRow[] = search.results
    ? search.results.flatMap(({ entity, title }) => foundRows(entity, title, instances, now))
    : instances.map(instanceRow);
  return {
    rows: withoutNote
      ? rows.filter(
          ({ link }) => !taken.has(instanceKey(link.linkedEventId, link.linkedEventOriginalStart)),
        )
      : rows,
    searching: search.searching,
  };
}

// an instance as text to look up: two refs to one instance have the same key
function instanceKey(eventId: EventId, originalStart: OriginalStart): string {
  return `${eventId}:${originalStartKey(originalStart)}`;
}

function instanceRow({ key, event, start, link }: OccurrenceToPick): EventLinkRow {
  return { key, entity: event, day: start, link };
}

/**
 * The rows of an event search found. A series: the one `eventLinkOf` links (today's, else the
 * latest before) first, so Enter picks it, then its other instances listed around now, in time
 * order. A one-off, an override found on its own, or a series with none listed (its meetings are
 * further away, or its calendar is hidden): one row, as `eventLinkOf` links it.
 */
function foundRows(
  event: Event,
  titleHtml: string,
  instances: readonly OccurrenceToPick[],
  now: Date,
): EventLinkRow[] {
  const link = eventLinkOf(event, now);
  if (event.recurrenceRule) {
    const own = instancesOfFound(instances, event);
    const picked = originalStartKey(link.linkedEventOriginalStart);
    const isPicked = (instance: OccurrenceToPick) =>
      originalStartKey(instance.link.linkedEventOriginalStart) === picked;
    if (own.length > 0) {
      return [...own.filter(isPicked), ...own.filter((instance) => !isPicked(instance))].map(
        (instance) => ({ ...instanceRow(instance), titleHtml }),
      );
    }
  }
  return [
    {
      key: event.id,
      entity: event,
      titleHtml,
      // where the occurrence a pick links is (an all-day one from the start of its day)
      day: originalStartToDate(
        event.recurrenceRule ? link.linkedEventOriginalStart : originalStartOf(event),
      ),
      link,
    },
  ];
}
