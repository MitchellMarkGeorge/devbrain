import { useCallback } from 'react';
import type { TaskId } from '@common/ids';
import { useModals } from '@renderer/app/modals';
import { ScheduleTimeDialog } from '@renderer/features/calendar/components/scheduling/ScheduleTimeDialog';

/**
 * Opens the dialog that schedules time for a task (`ScheduleTimeDialog`), over the page it is
 * asked from: a task's Scheduled pill with no time yet, and its "…" menu's Schedule time…. It opens
 * on the week of `day`, or on today's.
 */
export function useScheduleTime(): (taskId: TaskId, day?: Date) => void {
  const modals = useModals();
  return useCallback(
    (taskId, day) => {
      modals.open((props) => <ScheduleTimeDialog {...props} taskId={taskId} day={day} />);
    },
    [modals],
  );
}
