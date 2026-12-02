import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { occurrenceBefore } from '@common/occurrences';
import type { EventId } from '@common/ids';
import type { Event } from '@common/types';
import { CarriedTasksLine, useFormat } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { canLinkTask } from '@renderer/features/tasks/components/detail/TaskProperties';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import type { SeriesOccurrence } from '@renderer/features/calendar/lib/occurrence';

// an occurrence still to come: only one is offered what the one before left open
const isUpcoming = (occurrence: SeriesOccurrence, now: Date) =>
  occurrence.start.getTime() > now.getTime();

/**
 * The occurrence whose open tasks one still to come is offered: the latest earlier one of its
 * series that was not cancelled. None for an occurrence under way or past, or a series' first.
 */
export function carriedFrom(series: Event, occurrence: SeriesOccurrence, now: Date) {
  return isUpcoming(occurrence, now)
    ? occurrenceBefore(series, occurrence.originalStartAt)
    : undefined;
}

/** The tasks an occurrence left open: not started or in progress, and not archived. */
export function carriedTasksQuery(seriesId: EventId, before: Date | undefined) {
  return trpc.tasks.list.queryOptions({
    filter: { eventId: seriesId, eventOriginalStart: before, excludeClosed: true },
    limit: 50,
  });
}

/**
 * The tasks still open from the occurrence before, on an occurrence still to come
 * (docs/calendar/occurrence-links.md, decision 3): "2 still open from Jun 16", with Move here on the right. The
 * occurrence before is the latest earlier one of the series that was not cancelled
 * (`occurrenceBefore`); its tasks are read by its ref, those not started or in progress and not
 * archived. The day is where that occurrence is now (`events.getInstance`: an override's own day),
 * and opens it; Move here links them to this one. Nothing on an occurrence under way or past, or
 * when the one before left nothing open. A local subtask takes its parent's link, so it is
 * neither counted nor moved on its own: Move here re-links its parent, and core gives the parent's
 * new link to its subtasks (TaskService.updateLinks).
 */
export function EventCarriedTasks({
  series,
  occurrence,
  onOpenOccurrence,
}: {
  /** the series */
  series: Event;
  /** the occurrence shown */
  occurrence: SeriesOccurrence;
  /** shows an occurrence of the series, by its original start */
  onOpenOccurrence: (originalStart: Date) => void;
}) {
  const { now } = useFormat('minute');
  const actions = useTaskActions();
  const upcoming = isUpcoming(occurrence, now);
  const before = useMemo(
    () => (upcoming ? occurrenceBefore(series, occurrence.originalStartAt) : undefined),
    [upcoming, series, occurrence.originalStartAt],
  );
  const tasks = useQuery({
    ...carriedTasksQuery(series.id, before),
    enabled: before !== undefined,
  });
  // the occurrence before as it is now: an override is on its own day, not its original start's
  const instance = useQuery({
    ...eventInstanceQuery({ eventId: series.id, originalStart: before ?? null }),
    enabled: before !== undefined,
  });
  const open = (tasks.data?.items ?? []).filter(canLinkTask);
  if (before === undefined || open.length === 0 || !instance.data) return null;
  return (
    <CarriedTasksLine
      count={open.length}
      from={instance.data.start}
      onOpen={() => onOpenOccurrence(before)}
      onMove={() =>
        actions.setEventLink(open, {
          linkedEventId: occurrence.seriesId,
          linkedEventOriginalStart: occurrence.originalStartAt,
        })
      }
      data-testid="event-carried-tasks"
    />
  );
}
