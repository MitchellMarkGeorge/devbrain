import type { ReactNode } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { Project } from '@common/types';
import { PageToolbar, ToggleGroup } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { TrashedStatus } from '@renderer/shared/components/Trashed';
import { projectNotesQuery } from '../../api/queries';
import type { ProjectTab } from '../../api/search';
import styles from './ProjectPage.module.css';

const TAB_LABELS: Record<ProjectTab, string> = {
  overview: 'Overview',
  tasks: 'Tasks',
  notes: 'Notes',
};

/**
 * The project page's tabs, as the list pages' views (`ToggleGroup variant="views"`): Overview, then
 * Tasks and Notes with their counts, the current one on the control surface. The tasks are the
 * project's stats' (`totalTasks`, as Progress counts them); the notes are its Notes tab's first
 * page, counted once it holds them all. Both are primed by the page's loader, so the counts are
 * there on the first frame. A trashed project says so after them.
 */
export function ProjectTabs({
  project,
  tab,
  onTabChange,
}: {
  project: Project;
  tab: ProjectTab;
  onTabChange: (tab: ProjectTab) => void;
}) {
  // core has no stats for a project in the trash (not_found): none is asked for, and a failure
  // (the project just moved there) isn't retried, so the move's refetch doesn't wait on retries
  const stats = useQuery({
    ...trpc.projects.stats.queryOptions({ id: project.id }),
    enabled: project.archivedAt === null,
    retry: false,
  });
  const notes = useInfiniteQuery({
    ...projectNotesQuery(project.id),
    select: (data) => {
      const first = data.pages[0];
      return first && first.nextCursor === null ? first.items.length : undefined;
    },
  });
  const counts: Partial<Record<ProjectTab, number>> = {
    tasks: stats.data?.totalTasks,
    notes: notes.data,
  };
  const items = (Object.keys(TAB_LABELS) as ProjectTab[]).map((value) => ({
    value,
    label: TAB_LABELS[value],
    count: counts[value],
  }));
  return (
    <>
      <ToggleGroup
        variant="views"
        aria-label="Project"
        items={items}
        value={tab}
        onValueChange={(value) => onTabChange(value as ProjectTab)}
      />
      {project.archivedAt && (
        <TrashedStatus archivedAt={project.archivedAt} className={styles.trashed} />
      )}
    </>
  );
}

/**
 * The tabs' row on a tab with no header of its own (Overview, Notes): the tabs at its start and the
 * tab's actions at its end, laid out as the tasks views' header, so the tabs stay put from tab to
 * tab.
 */
export function ProjectTabsBar({ tabs, end }: { tabs: ReactNode; end?: ReactNode }) {
  return <PageToolbar className={styles.tabsBar} start={tabs} end={end} />;
}
