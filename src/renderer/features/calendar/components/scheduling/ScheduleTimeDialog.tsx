import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from '@renderer/components/ui/Icon/icons';
import type { TaskId, TimeBlockId } from '@common/ids';
import {
  Button,
  CalendarView,
  Dialog,
  DialogClose,
  DialogContent,
  IconButton,
  StatusIcon,
  useFormat,
  type CalendarViewSelection,
} from '@renderer/components';
import type { ModalProps } from '@renderer/app/modals';
import { ipc, trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useCalendarItems } from '../../hooks/use-calendar-items';
import { monthTitle, rangeOptionsOf, stepDate, visibleRange } from '../../lib/range';
import { draftFromSelection, SCHEDULED_MINUTES } from '../create/CreateEventDialog';
import styles from './ScheduleTimeDialog.module.css';

export interface ScheduleTimeDialogProps extends ModalProps {
  /** the task time is scheduled for */
  taskId: TaskId;
  /** the week it opens on: the one this day is in; today's when left out */
  day?: Date;
}

/**
 * Schedule time for one task, over whatever page asked (a task's Scheduled pill, its menu's
 * Schedule time…): the week's grid in a dialog, with the events and the time scheduled for other
 * tasks to plan around. A click on empty grid schedules an hour for the task and a drag what was
 * dragged; the task's own times are ringed, each with a × that unschedules it. Done, × and Esc
 * close it: every change was made as it happened.
 */
export function ScheduleTimeDialog({ taskId, day, ...modal }: ScheduleTimeDialogProps) {
  return (
    <Dialog {...modal}>
      <DialogContent
        className={styles.dialog}
        showClose={false}
        aria-label="Schedule time"
        data-testid="schedule-time"
      >
        <KeyScope name="dialog">
          <ScheduleTime taskId={taskId} day={day} />
        </KeyScope>
      </DialogContent>
    </Dialog>
  );
}

function ScheduleTime({ taskId, day }: { taskId: TaskId; day?: Date }) {
  const { now } = useFormat('minute');
  const showError = useMutationErrorToast();
  const settings = useQuery(trpc.settings.get.queryOptions()).data;
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data ?? [];
  const task = useQuery(trpc.tasks.get.queryOptions({ id: taskId })).data;
  const count = useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId })).data?.length;
  const [date, setDate] = useState(day ?? now);

  const options = settings
    ? rangeOptionsOf(settings, 'week')
    : { firstDay: 1 as const, hideWeekends: false };
  const shown = visibleRange('week', date, options);
  // the events and every task's scheduled time; what is due has no place on a grid of hours
  const { events } = useCalendarItems(calendars, shown, false, true);

  const schedule = (selection: CalendarViewSelection) => {
    // the all-day row is for what is due, not for time to work
    if (selection.allDay) return;
    const { start, end } = draftFromSelection(selection, SCHEDULED_MINUTES);
    ipc.timeBlocks.create
      .mutate({ taskId, startAt: start, endAt: end })
      .catch((error: unknown) => showError(error, 'Couldn’t schedule the time'));
  };
  const unschedule = (id: string) => {
    ipc.timeBlocks.delete
      .mutate({ id: id as TimeBlockId })
      .catch((error: unknown) => showError(error, 'Couldn’t unschedule the time'));
  };

  return (
    <>
      <header className={styles.header}>
        <div className={styles.task}>
          <span className={styles.label}>Schedule time for</span>
          <span className={styles.titleRow}>
            {task && <StatusIcon status={task.status} size={16} />}
            <span className={styles.title} data-testid="schedule-time-task">
              {task ? task.title || 'Untitled' : ''}
            </span>
          </span>
        </div>
        <span className={styles.month}>{monthTitle(date)}</span>
        <Button variant="outline" size="sm" onClick={() => setDate(now)}>
          Today
        </Button>
        <span className={styles.steps}>
          <IconButton
            size="sm"
            icon={ChevronLeft}
            label="Previous week"
            onClick={() => setDate(stepDate('week', date, -1))}
          />
          <IconButton
            size="sm"
            icon={ChevronRight}
            label="Next week"
            onClick={() => setDate(stepDate('week', date, 1))}
          />
        </span>
      </header>
      <div className={styles.grid}>
        <CalendarView
          view="week"
          date={date}
          events={events}
          firstDay={options.firstDay}
          hideWeekends={options.hideWeekends}
          timeFormat={settings?.general.timeFormat}
          selectedEventId={taskId}
          onSelect={schedule}
          onEventRemove={(event) => unschedule(event.id)}
          removeLabel="Unschedule"
        />
      </div>
      <footer className={styles.footer}>
        <span className={styles.hint}>Click or drag on the grid to add time</span>
        <span className={styles.count} data-testid="schedule-time-count">
          {count === undefined ? '' : count === 0 ? 'Nothing scheduled' : `${count} scheduled`}
        </span>
        <DialogClose render={<Button />}>Done</DialogClose>
      </footer>
    </>
  );
}
