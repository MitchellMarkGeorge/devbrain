import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Event } from '@common/types';
import { useFormat } from '@renderer/components';
import {
  usePickerSearch,
  type PickerRow,
} from '@renderer/features/search/components/picker-search';
import { linkEventsQuery } from '../api/queries';
import { eventLinkOf, linkRange, meetingsToPick, type EventLink } from '../lib/link-meetings';

/** A link picker's event row: the event drawn, the day shown beside it, and what a pick links. */
export interface EventLinkRow extends PickerRow<Event> {
  key: string;
  /** where the instance a pick links starts */
  day: Date;
  link: EventLink;
}

const EVENT_TYPES = ['event'] as const;

/**
 * The rows of a link picker's Events group (docs/calendar/meeting-links.md, "Link pickers"):
 * while nothing is typed, the meetings of the last week and the next four, each a row with its
 * day; once something is typed, the events search finds, a series once, as the meeting
 * `eventLinkOf` links. `offered` false (a picker not offering events) loads and searches nothing;
 * `load` false waits to load the meetings (a closed menu). Inside a `PickerSearchFilter`.
 */
export function useEventLinkRows(
  offered = true,
  load = true,
): { rows: EventLinkRow[]; searching: boolean } {
  const { now } = useFormat();
  const events = useQuery({ ...linkEventsQuery(now), enabled: offered && load });
  const search = usePickerSearch(EVENT_TYPES, offered);
  const meetings = useMemo(
    () => meetingsToPick(events.data ?? [], linkRange(now)),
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
          day: entity.recurrenceRule ? link.linkedEventOriginalStart : entity.startAt,
          link,
        };
      })
    : meetings.map((meeting) => ({
        key: meeting.key,
        entity: meeting.event,
        day: meeting.start,
        link: meeting.link,
      }));
  return { rows, searching: search.searching };
}
