import { useEffect, useState } from 'react';
import { Failed, Add } from '@renderer/components/ui/icons';
import {
  Button,
  EmptyIllustration,
  EmptyState,
  GroupHeadingSkeleton,
  Stack,
  TaskRowSkeleton,
} from '@renderer/components';
import { useCommandShortcut } from '@renderer/keyboard';
import type { ProjectStatusFilter } from '../../api/search';
import { useCreateProject } from '../../hooks/use-create-project';

// The projects page's states: no projects yet, none matching the filters, and a read that failed.

// what an empty view says, with no filter set
const EMPTY_VIEWS: Record<ProjectStatusFilter, string> = {
  active: 'No active projects',
  not_started: 'No projects waiting to start',
  on_hold: 'No projects on hold',
  completed: 'No completed projects',
  all: 'No projects yet',
};

/**
 * No projects: what the view holds ("No active projects") with New project, or with filters on,
 * "No projects match these filters" with Clear filters.
 */
export function ProjectsEmptyState({
  view,
  filtered,
  onClearFilters,
}: {
  view: ProjectStatusFilter;
  filtered: boolean;
  onClearFilters: () => void;
}) {
  const createProject = useCreateProject();
  const newProjectKeys = useCommandShortcut('project.new');
  if (filtered) {
    return (
      <EmptyState
        illustration={<EmptyIllustration name="filter" />}
        title="No projects match these filters"
        description="Try fewer filters, or another view."
        action={
          <Button size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      illustration={<EmptyIllustration name="box" />}
      title={EMPTY_VIEWS[view]}
      description="Group tasks and notes toward a goal, and see how far along it is."
      action={
        <Button size="sm" icon={Add} keys={newProjectKeys} onClick={() => createProject()}>
          New project
        </Button>
      }
    />
  );
}

/** The projects couldn't be read: why, and Retry. */
export function ProjectsErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon={Failed}
      title="Projects couldn’t be loaded"
      description="Something went wrong reading this workspace’s projects."
      action={
        <Button size="sm" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  );
}

// how long a load runs before its skeleton shows: a local read is usually done well within it
const SKELETON_DELAY_MS = 150;

// the rows' title widths and which have a pill, so the placeholders read as a list, not one row
// repeated
const SKELETON_ROWS = [
  [200, true],
  [260, false],
  [180, true],
  [240, true],
  [160, false],
  [220, true],
] as const;

/**
 * The first page is loading: a few rows' skeleton, once the load has run for a moment, laid out as
 * the list will be. `grouped`: two groups' headings over their rows, as the All view draws them.
 */
export function ProjectsLoading({ grouped = false }: { grouped?: boolean }) {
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
    <Stack gap="0" aria-busy data-testid="projects-loading">
      {shown &&
        (grouped ? (
          <>
            <GroupHeadingSkeleton labelWidth={56} />
            {rows(0, 4)}
            <GroupHeadingSkeleton labelWidth={80} />
            {rows(4, 6)}
          </>
        ) : (
          rows(0, 6)
        ))}
    </Stack>
  );
}
