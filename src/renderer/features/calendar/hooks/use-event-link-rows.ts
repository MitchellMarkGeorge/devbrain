import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Event } from '@common/types';
import { originalStartKey, originalStartToDate, originalStartOf } from '@common/original-starts';
import { useFormat } from '@renderer/components';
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

/**
 * The rows of a link picker's Events group (docs/calendar/occurrence-links.md, "Link pickers"):
 * while nothing is typed, the instances of the last week and the next four (each series expanded
 * into its occurrences), each a row with its day; once something is typed, the events search
 * finds, best first, a series expanded into the same instances (`foundRows`). `offered` false (a picker not offering events) loads and searches nothing;
 * `load` false waits to load them (a closed menu). Inside a `PickerSearchFilter`.
 */
export function useEventLinkRows(
  offered = true,
  load = true,
): { rows: EventLinkRow[]; searching: boolean } {
  const { now } = useFormat();
  const events = useQuery({ ...linkEventsQuery(now), enabled: offered && load });
  const search = usePickerSearch(EVENT_TYPES, offered);
  const instances = useMemo(
    () => occurrencesToPick(events.data ?? [], linkRange(now)),
    [events.data, now],
  );
  if (!offered) return { rows: [], searching: false };
  const rows: EventLinkRow[] = search.results
    ? search.results.flatMap(({ entity, title }) => foundRows(entity, title, instances, now))
    : instances.map(instanceRow);
  return { rows, searching: search.searching };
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
