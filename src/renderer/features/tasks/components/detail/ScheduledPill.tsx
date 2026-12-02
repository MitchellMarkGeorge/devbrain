import { useQuery } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import type { Task, TimeBlock } from '@common/types';
import { EntityPill, useFormat } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { dayText } from '@renderer/features/calendar/hooks/use-event-actions';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useScheduleTime } from '../../hooks/use-schedule-time';

export interface ScheduledPillProps {
  /** the task, as `tasks.get` returns it */
  task: Pick<Task, 'id'>;
}

/**
 * The time put on the calendar for a task, as a pill among its properties: "Schedule time" with
 * none, else the next stretch ("Fri, Nov 27, 11:00 AM", then "+2 more"). It is a way to the
 * calendar: with time scheduled a click opens the calendar's week of that next stretch with the
 * task's sheet at it, where it is changed or removed; with none it opens the dialog that schedules
 * time for this task (`ScheduleTimeDialog`). There for a synced task too: the time is DevBrain's own.
 */
export function ScheduledPill({ task }: ScheduledPillProps) {
  const { now, formatTime } = useFormat('minute');
  const scheduleTime = useScheduleTime();
  const openEntity = useOpenEntity();
  const query = useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId: task.id }));
  const next = nextScheduled(query.data ?? [], now);
  const more = (query.data?.length ?? 0) - 1;
  return (
    <EntityPill
      interactive
      glyph={CalendarClock}
      data-testid="task-scheduled"
      onClick={() =>
        next ? openEntity({ id: next.id, startAt: next.startAt }) : scheduleTime(task.id)
      }
    >
      {next ? (
        <>
          {dayText(next.startAt)}, {formatTime(next.startAt)}
          {more > 0 && <span style={{ color: 'var(--muted-foreground)' }}> +{more} more</span>}
        </>
      ) : (
        'Schedule time'
      )}
    </EntityPill>
  );
}

/** The stretch coming (or running) soonest, else the latest one that has passed; none with none. */
export function nextScheduled(blocks: readonly TimeBlock[], now: Date): TimeBlock | undefined {
  const byStart = [...blocks].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  return byStart.find((block) => block.endAt > now) ?? byStart.at(-1);
}
