import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Add } from '@renderer/components/ui/Icon/icons';
import type { TaskId } from '@common/ids';
import { AddSlot, Button, DetailSection, LinkedTaskRow } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import type { SheetEventRef } from '@renderer/features/calendar/lib/occurrence';

/** The tasks linked to the instance a ref names. */
export function eventTasksQuery(ref: SheetEventRef) {
  return trpc.tasks.list.queryOptions({
    filter: { eventId: ref.eventId, eventOriginalStart: ref.originalStart },
    limit: 50,
  });
}

/**
 * The tasks linked to the instance the sheet shows (a one-off, or one occurrence of a series, never
 * the whole series): a row each, opening its sheet, with "+ Add" (or the empty "+ Add a task")
 * creating one linked to that instance.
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
  const createTask = useCreateTask();
  const actions = useTaskActions();
  const tasks = useQuery(eventTasksQuery(eventRef));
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
      title="Linked tasks"
      count={items.length > 0 ? items.length : undefined}
      action={
        readOnly ? undefined : (
          <Button size="xs" icon={Add} onClick={add}>
            Add
          </Button>
        )
      }
      data-testid="event-linked-tasks"
    >
      {items.length > 0 ? (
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
      ) : (
        tasks.isSuccess && !readOnly && <AddSlot onClick={add}>Add a task</AddSlot>
      )}
      {carried}
    </DetailSection>
  );
}
