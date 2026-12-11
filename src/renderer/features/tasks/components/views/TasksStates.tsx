import { useContext, useEffect, useState } from 'react';
import { Failed, Add } from '@renderer/components/ui/icons';
import {
  Button,
  EmptyIllustration,
  EmptyState,
  Stack,
  TaskRowSkeleton,
} from '@renderer/components';
import { useCommandShortcut } from '@renderer/keyboard';
import { useCreateTask } from '../../hooks/use-create-task';
import type { StatusScope } from '../../api/search';
import { TasksSearchContextOrNull } from '../../hooks/use-tasks-search';

// The tasks views' states (Figma `7175:35659`, `7175:36459`, `7426:44078`): no tasks yet, none
// matching the filters, and a read that failed.

// what an empty view says, with no filter set
const EMPTY_VIEWS: Record<StatusScope, { title: string; description: string }> = {
  open: {
    title: 'No open tasks',
    description: 'Tasks you create, and those synced from Linear, show up here.',
  },
  upcoming: {
    title: 'No upcoming tasks',
    description: 'Open tasks due after today show up here.',
  },
  completed: { title: 'No completed tasks', description: 'Tasks you finish show up here.' },
  all: {
    title: 'No tasks yet',
    description: 'Tasks you create, and those synced from Linear, show up here.',
  },
};

/**
 * No tasks: what the view holds ("No open tasks") with New task, or with filters on, "No tasks
 * match these filters" with Clear filters.
 */
export function TasksEmptyState({
  filtered,
  onClearFilters,
}: {
  filtered: boolean;
  onClearFilters: () => void;
}) {
  const createTask = useCreateTask();
  const newTaskKeys = useCommandShortcut('task.new');
  // a project's Tasks tab: New task files the task there
  const state = useContext(TasksSearchContextOrNull);
  const project = state?.project;
  if (!filtered && state?.resolved.scope === 'focus') {
    return (
      <EmptyState
        illustration={<EmptyIllustration name="focus" />}
        title="Nothing in focus"
        description="No open task is due or scheduled in this period."
        action={
          <Button size="sm" icon={Add} keys="C" onClick={() => createTask()}>
            New task
          </Button>
        }
      />
    );
  }
  if (filtered) {
    return (
      <EmptyState
        illustration={<EmptyIllustration name="filter" />}
        title="No tasks match these filters"
        description="Try fewer filters, or another view."
        action={
          <Button size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        }
      />
    );
  }
  const view = state?.resolved.status ?? 'all';
  const { title, description } = EMPTY_VIEWS[view];
  return (
    <EmptyState
      illustration={<EmptyIllustration name="checklist" />}
      title={title}
      description={
        project && view !== 'completed'
          ? 'Tasks you add to this project show up here.'
          : description
      }
      action={
        // no task is added as completed
        view !== 'completed' && (
          <Button
            size="sm"
            icon={Add}
            keys={newTaskKeys}
            onClick={() => createTask(project ? { defaults: { projectId: project } } : undefined)}
          >
            New task
          </Button>
        )
      }
    />
  );
}

/** The tasks couldn't be read: why, and Retry. */
export function TasksErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon={Failed}
      title="Tasks couldn’t be loaded"
      description="Something went wrong reading this workspace’s tasks."
      action={
        <Button size="sm" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  );
}

// how long a load runs before its skeleton shows: a local read is usually done well within it,
// and a skeleton drawn for a frame or two only flickers
const SKELETON_DELAY_MS = 150;

/** The first page is loading: a few rows' skeleton, once the load has run for a moment. */
export function TasksLoading() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Stack gap="0" aria-busy data-testid="tasks-loading">
      {shown && Array.from({ length: 8 }, (_, i) => <TaskRowSkeleton key={i} />)}
    </Stack>
  );
}
