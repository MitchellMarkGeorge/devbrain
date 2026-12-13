import type { ReactNode } from 'react';
import type { Project } from '@common/types';
import { PageToolbar, ToggleGroup } from '@renderer/components';
import { TrashedStatus } from '@renderer/shared/components/Trashed';
import type { ProjectTab } from '../../api/search';
import styles from './ProjectPage.module.css';

const TAB_LABELS: Record<ProjectTab, string> = {
  overview: 'Overview',
  tasks: 'Tasks',
  notes: 'Notes',
};

/**
 * The project page's tabs, as the list pages' views (`ToggleGroup variant="views"`): Overview,
 * Tasks and Notes, in plain words, the current one on the control surface. A trashed project says
 * so after them.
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
  const items = (Object.keys(TAB_LABELS) as ProjectTab[]).map((value) => ({
    value,
    label: TAB_LABELS[value],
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
