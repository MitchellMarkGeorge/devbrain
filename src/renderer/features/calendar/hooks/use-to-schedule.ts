import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { TaskListItem } from '@common/types';
import { dueToScheduleQuery, inProgressToScheduleQuery } from '../api/queries';
import { dueBeforeToSchedule, tasksToSchedule } from '../lib/planning';
import type { DayRange } from '../lib/range';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * The tasks "To schedule" lists: the open ones overdue, due within a week (or by the end of the
 * days shown) or in progress, with no time from today on. Undefined until both reads are in the
 * first time: when the days shown change what is read (a later week lists what is due in it), the
 * last list stays until the new one arrives, so the button's count never blinks out.
 */
export function useToSchedule(today: Date, shown: DayRange): TaskListItem[] | undefined {
  const api = useWorkspaceApi();
  const due = useQuery({
    ...dueToScheduleQuery(api, today, dueBeforeToSchedule(today, shown)),
    placeholderData: keepPreviousData,
  }).data?.items;
  const inProgress = useQuery({
    ...inProgressToScheduleQuery(api, today),
    placeholderData: keepPreviousData,
  }).data?.items;
  return due && inProgress ? tasksToSchedule(due, inProgress) : undefined;
}
