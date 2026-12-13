import { useContext, useEffect, useState } from 'react';
import { Failed, Add } from '@renderer/components/ui/icons';
import {
  Button,
  EmptyIllustration,
  EmptyState,
  Stack,
  Board,
  BoardColumnSkeleton,
  GroupHeadingSkeleton,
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

// the rows' title widths and which have a pill, so the placeholders read as a list of tasks, not
// one row repeated
const SKELETON_ROWS = [
  [220, true],
  [300, false],
  [180, true],
  [260, true],
  [200, false],
  [280, true],
  [160, false],
  [240, true],
] as const;

/**
 * The first page is loading: a few rows' skeleton, once the load has run for a moment, laid out as
 * the list will be. `grouped`: two groups' headings over their rows, as the grouped list draws
 * them, so the bands arrive where their placeholders were.
 */
export function TasksLoading({ grouped = false }: { grouped?: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  const rows = (from: number, to: number) =>
    SKELETON_ROWS.slice(from, to).map(([width, pill], i) => (
      <TaskRowSkeleton key={from + i} titleWidth={width} pill={pill} sourceKey={false} />
    ));
  return (
    <Stack gap="0" aria-busy data-testid="tasks-loading">
      {shown &&
        (grouped ? (
          <>
            <GroupHeadingSkeleton labelWidth={88} />
            {rows(0, 5)}
            <GroupHeadingSkeleton labelWidth={72} />
            {rows(5, 8)}
          </>
        ) : (
          rows(0, 8)
        ))}
    </Stack>
  );
}

// the board's columns' header widths and cards, so no two lanes look the same
const SKELETON_LANES = [
  {
    labelWidth: 80,
    cards: [
      [200, false],
      [150, true],
      [220, false],
      [170, true],
    ],
  },
  {
    labelWidth: 72,
    cards: [
      [180, true],
      [210, false],
      [140, true],
    ],
  },
  {
    labelWidth: 88,
    cards: [
      [160, false],
      [200, true],
    ],
  },
  { labelWidth: 64, cards: [[190, false]] },
] as const;

/**
 * The board's columns are loading: one lane per column it will show (`columns`), each with its
 * header and a few cards' placeholders, once the load has run for a moment.
 */
export function TasksBoardLoading({ columns }: { columns: number }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Board aria-busy data-testid="tasks-loading">
      {shown &&
        Array.from({ length: columns }, (_, i) => {
          const lane = SKELETON_LANES[i % SKELETON_LANES.length]!;
          return <BoardColumnSkeleton key={i} labelWidth={lane.labelWidth} cards={lane.cards} />;
        })}
    </Board>
  );
}
