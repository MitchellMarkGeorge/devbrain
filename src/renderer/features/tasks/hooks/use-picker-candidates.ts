import { useQuery } from '@tanstack/react-query';
import { linkMeetingsQuery } from '@renderer/shared/api/events';
import { linkNotesQuery, parentTasksQuery } from '../api/queries';

/**
 * Loads what the task pickers list while the task is shown, so a picker opens with its rows
 * rather than empty and then growing as they arrive. Call it where the pickers can open.
 */
export function usePickerCandidates(enabled: boolean) {
  useQuery({ ...linkMeetingsQuery(), enabled });
  useQuery({ ...linkNotesQuery(), enabled });
  useQuery({ ...parentTasksQuery(), enabled });
}
