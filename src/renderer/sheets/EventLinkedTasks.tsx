import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { TaskId } from '@common/ids';
import { DetailSection, LinkedTaskRow, TaskComposerTrigger } from '@renderer/components';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import type { SheetEventRef } from '@renderer/features/calendar/lib/occurrence';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import type { WorkspaceApi } from '@renderer/ipc';

/** The tasks linked to the instance a ref names. */
export function eventTasksQuery({ trpc }: WorkspaceApi, ref: SheetEventRef) {
  return trpc.tasks.list.queryOptions({
    filter: { eventId: ref.eventId, eventOriginalStart: ref.originalStart },
    limit: 50,
  });
}

/**
 * The event sheet's Tasks: those linked to the instance the sheet shows (a one-off, or one
 * occurrence of a series, never the whole series), as a page's quiet section. A row each, opening
 * its sheet, then "+ Add task" at the foot, creating one linked to that instance.
 */
export function EventLinkedTasks({
  eventRef,
  readOnly = false,
  carried,
  onOpenTask,
}: {
  /** the instance the sheet shows (`eventRefOf`) */
  eventRef: SheetEventRef;
  /** a cancelled occurrence takes no new task: its own, if any, are listed, and nothing else */
  readOnly?: boolean;
  /** under the tasks: what the occurrence before left open (`EventCarriedTasks`) */
  carried?: ReactNode;
  onOpenTask: (id: TaskId) => void;
}) {
  const api = useWorkspaceApi();
  const createTask = useCreateTask();
  const actions = useTaskActions();
  const tasks = useQuery(eventTasksQuery(api, eventRef));
  const items = tasks.data?.items ?? [];
  const add = () =>
    createTask({
      defaults: {
        linkedEventId: eventRef.eventId,
        linkedEventOriginalStart: eventRef.originalStart,
      },
    });
  if (readOnly && items.length === 0) return null;
  return (
    <DetailSection
      spacing="page"
      tone="quiet"
      title="Tasks"
      count={items.length > 0 ? items.length : undefined}
      data-testid="event-linked-tasks"
    >
      {items.length > 0 && (
        <div>
          {items.map((task) => (
            <LinkedTaskRow
              key={task.id}
              task={task}
              onOpen={() => onOpenTask(task.id)}
              onStatusChange={(status) => actions.setStatus([task], status)}
            />
          ))}
        </div>
      )}
      {tasks.isSuccess && !readOnly && (
        <TaskComposerTrigger onClick={add}>Add task</TaskComposerTrigger>
      )}
      {carried}
    </DetailSection>
  );
}
