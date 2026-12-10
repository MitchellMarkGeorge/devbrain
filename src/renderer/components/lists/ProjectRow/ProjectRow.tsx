import { forwardRef, type CSSProperties } from 'react';
import { Projects } from '../../ui/icons';
import { Badge } from '../../ui/Badge';
import { Icon } from '../../ui/Icon';
import { ListRow, type ListRowProps } from '../ListRow';
import { ProgressRing } from '../../ui/ProgressRing';
import { PROJECT_STATUS_LABELS, ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { useFormat } from '../../lib/format';
import { cn } from '../../lib/cn';
import { PillHoverCard } from '../../entities/EntityHoverCard';
import { SourcePill } from '../../entities/SourcePill';
import {
  dateTone,
  NO_DATE_LABEL,
  percentOf,
  PROVIDER_LABELS,
  isDetached,
  providerOf,
  resolveColor,
} from '../../types';
import { ProjectStatus, type Project, type ProjectStats } from '@common/types';
import styles from './ProjectRow.module.css';

/** The fields of core's `Project` a project row reads; pass the project as it is. */
export type ProjectRowData = Pick<
  Project,
  'title' | 'color' | 'status' | 'dueDate' | 'completedAt' | 'external'
>;

export interface ProjectRowProps extends Omit<
  ListRowProps,
  'icon' | 'title' | 'excerpt' | 'meta' | 'metaWidth' | 'children'
> {
  project: ProjectRowData;
  /** its tasks done, from `projects.stats`: the progress ring and percent; none while it loads */
  stats?: Pick<ProjectStats, 'numOfCompleted' | 'totalTasks'>;
  /** shows the status pill (the default); a list grouped by status leaves it out, as its heading names it */
  showStatus?: boolean;
}

/**
 * A project in the Projects list, drawn from core's `Project` and its stats: its folder in the
 * project's colour, the name, a status pill, a progress ring with the percent of tasks done,
 * and its date: always the date ("Jul 1"; "Dec 2025" in another year, from `formatListDate`), the
 * due date coloured when it is today or overdue, or the day it was done once completed ("No date"
 * without one). A project synced from Linear shows a `SourcePill` ("Linear") right after its name, where a
 * synced task's key sits. A
 * strokeless 36px `ListRow`.
 */
export const ProjectRow = forwardRef<HTMLDivElement, ProjectRowProps>(function ProjectRow(
  { project, stats, showStatus = true, ...props },
  ref,
) {
  const { now, formatListDate } = useFormat();
  // a completed project ends with the day it was done (its status pill says so), else its due date
  const done = project.status === ProjectStatus.COMPLETED;
  const date = done ? (project.completedAt ?? project.dueDate) : project.dueDate;
  const tone = dateTone(project.dueDate, now, done);
  // a project synced from Linear says so, as a synced task's key does
  const { external } = project;
  const provider = external ? providerOf(external) : undefined;
  const color = resolveColor(project.color);
  const progress = stats && percentOf(stats.numOfCompleted, stats.totalTasks);
  return (
    <ListRow
      ref={ref}
      icon={
        <Icon
          icon={Projects}
          size={14}
          className={styles.folder}
          data-coloured={color ? '' : undefined}
          style={color ? ({ '--project-color': color } as CSSProperties) : undefined}
        />
      }
      title={project.title}
      titlePills={
        external && (
          <PillHoverCard target={{ type: 'source', title: project.title, external }}>
            <SourcePill provider={provider} detached={isDetached(project)}>
              {provider ? PROVIDER_LABELS[provider] : 'Synced'}
            </SourcePill>
          </PillHoverCard>
        )
      }
      meta={
        date ? (
          <span
            className={cn(tone === 'today' && styles.today, tone === 'overdue' && styles.overdue)}
          >
            {formatListDate(date)}
          </span>
        ) : (
          NO_DATE_LABEL
        )
      }
      {...props}
    >
      {showStatus && (
        <Badge
          variant="outline"
          muted
          icon={<ProjectStatusIcon status={project.status} size={12} />}
        >
          {PROJECT_STATUS_LABELS[project.status]}
        </Badge>
      )}
      <span
        className={styles.progress}
        aria-label={progress != null ? `${progress}% done` : undefined}
      >
        {stats && progress != null && (
          <>
            <ProgressRing value={stats.numOfCompleted} total={stats.totalTasks} size={14} />
            <span aria-hidden>{progress}%</span>
          </>
        )}
      </span>
    </ListRow>
  );
});
