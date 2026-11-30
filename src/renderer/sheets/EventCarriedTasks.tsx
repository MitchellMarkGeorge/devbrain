import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { meetingBefore } from '@common/meetings';
import type { Event } from '@common/types';
import { CarriedTasksLine, useFormat } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { canLinkTask } from '@renderer/features/tasks/components/detail/TaskProperties';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import type { SeriesOccurrence } from '@renderer/features/calendar/lib/occurrence';

/**
 * The tasks still open from the meeting before, on a meeting still to come
 * (docs/calendar/meeting-links.md, decision 3): "2 still open from Jun 16 · Move here". The meeting
 * before is the latest earlier one of the series that was not cancelled (`meetingBefore`); its
 * tasks are read by its ref, those not started or in progress and not archived. The day opens that
 * meeting; Move here links them to this one. Nothing on a meeting under way or past, or when the
 * meeting before left nothing open. A local subtask takes its parent's link, so it is neither
 * counted nor moved on its own.
 */
export function EventCarriedTasks({
  series,
  occurrence,
  onOpenMeeting,
}: {
  /** the series' master */
  series: Event;
  /** the meeting shown */
  occurrence: SeriesOccurrence;
  /** shows a meeting of the series, by its original start */
  onOpenMeeting: (originalStart: Date) => void;
}) {
  const { now } = useFormat('minute');
  const actions = useTaskActions();
  const upcoming = occurrence.start.getTime() > now.getTime();
  const before = useMemo(
    () => (upcoming ? meetingBefore(series, occurrence.originalStartAt) : undefined),
    [upcoming, series, occurrence.originalStartAt],
  );
  const tasks = useQuery({
    ...trpc.tasks.list.queryOptions({
      filter: { eventId: series.id, eventOriginalStart: before, excludeClosed: true },
      limit: 50,
    }),
    enabled: before !== undefined,
  });
  const open = (tasks.data?.items ?? []).filter(canLinkTask);
  if (before === undefined || open.length === 0) return null;
  // where the meeting before is now, as its tasks' link names it (a moved one, at its new day)
  const link = open[0].link;
  const from = link?.type === 'event' ? link.startAt : before;
  return (
    <CarriedTasksLine
      count={open.length}
      from={from}
      onOpen={() => onOpenMeeting(before)}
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
