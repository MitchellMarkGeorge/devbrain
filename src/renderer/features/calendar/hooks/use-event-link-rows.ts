import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Event, SearchResult } from '@common/types';
import { originalStartOf, originalStartToDate, sameOriginalStart } from '@common/original-starts';
import { useFormat } from '@renderer/components';
import {
  usePickerSearch,
  type PickerRow,
} from '@renderer/features/search/components/picker-search';
import { linkMeetingsQuery } from '@renderer/shared/api/events';
import {
  eventLinkOf,
  occurrencesToPick,
  occurrenceToPick,
  type EventLink,
  type OccurrenceToPick,
} from '@renderer/shared/lib/calendar/link-occurrences';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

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
 * while nothing is typed, the meetings of the last week and the next four, each a row with its day;
 * once something is typed, the events search finds, best first, a series as its meetings in the
 * same weeks (`foundRows`). Inside a `PickerSearchFilter`.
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
  /** leave out the meetings that have a note, for a picker of what a note is for: each takes one */
  withoutNote?: boolean;
} = {}): { rows: EventLinkRow[]; searching: boolean } {
  const api = useWorkspaceApi();
  const { now } = useFormat();
  const listed = useQuery({ ...linkMeetingsQuery(api, { withoutNote }), enabled: offered && load });
  const search = usePickerSearch(EVENT_TYPES, {
    enabled: offered,
    exclude: withoutNote ? { linkedFrom: ['note'] } : undefined,
    withMeetings: true,
  });
  const loaded = useMemo(
    () => occurrencesToPick(listed.data ?? []).map(occurrenceRow),
    [listed.data],
  );
  if (!offered) return { rows: [], searching: false };
  if (search.results) {
    return {
      rows: search.results.flatMap((result) => foundRows(result, now)),
      searching: search.searching,
    };
  }
  return { rows: loaded, searching: search.searching || (withoutNote && listed.isPending) };
}

function occurrenceRow({ key, event, start, link }: OccurrenceToPick): EventLinkRow {
  return { key, entity: event, day: start, link };
}

/**
 * The rows of an event search found. A series: the meeting `eventLinkOf` links (today's, else the
 * latest before) first, so Enter picks it, then its others around now, in time order. A one-off, an
 * override found on its own, or a series with no meeting around now: one row, as `eventLinkOf` links
 * it. None for a series whose meetings around now are all taken, or whose one row would be.
 */
function foundRows(
  { entity: event, title: titleHtml, meetings = [], excludedMeetings }: SearchResult<'event'>,
  now: Date,
): EventLinkRow[] {
  const link = eventLinkOf(event, now);
  const isPicked = (start: EventLink['linkedEventOriginalStart']) =>
    sameOriginalStart(start, link.linkedEventOriginalStart);
  if (meetings.length > 0) {
    return [
      ...meetings.filter(({ originalStart }) => isPicked(originalStart)),
      ...meetings.filter(({ originalStart }) => !isPicked(originalStart)),
    ].map((meeting) => ({ ...occurrenceRow(occurrenceToPick(event, meeting)), titleHtml }));
  }
  if (excludedMeetings?.inRange || excludedMeetings?.originalStarts.some(isPicked)) return [];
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
