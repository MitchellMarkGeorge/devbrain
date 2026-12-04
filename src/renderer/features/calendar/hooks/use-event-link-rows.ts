import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Event } from '@common/types';
import { originalStartToDate, originalStartOf } from '@common/original-starts';
import { useFormat } from '@renderer/components';
import {
  usePickerSearch,
  type PickerRow,
} from '@renderer/features/search/components/picker-search';
import { linkEventsQuery } from '@renderer/shared/api/events';
import {
  eventLinkOf,
  linkRange,
  occurrencesToPick,
  type EventLink,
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
 * finds, a series once, as the occurrence
 * `eventLinkOf` links. `offered` false (a picker not offering events) loads and searches nothing;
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
    ? search.results.map(({ entity, title }) => {
        const link = eventLinkOf(entity, now);
        return {
          key: entity.id,
          entity,
          titleHtml: title,
          // where the occurrence a pick links is (an all-day one from the start of its day)
          day: originalStartToDate(
            entity.recurrenceRule ? link.linkedEventOriginalStart : originalStartOf(entity),
          ),
          link,
        };
      })
    : instances.map((instance) => ({
        key: instance.key,
        entity: instance.event,
        day: instance.start,
        link: instance.link,
      }));
  return { rows, searching: search.searching };
}
