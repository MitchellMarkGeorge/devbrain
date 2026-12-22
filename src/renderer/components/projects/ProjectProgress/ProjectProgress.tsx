import { TaskStatus, type ProjectStats } from '@common/types';
import { percentOf, TASK_STATUS_LABELS } from '../../types';
import { Flag } from '../../ui/icons';
import { ProgressRing } from '../../ui/ProgressRing';
import { EntityPill } from '../../entities/EntityPill';
import { StatusIcon } from '../../entities/StatusIcon';
import { PropertyField, PropertyList } from '../../detail/PropertyRow';
import styles from './ProjectProgress.module.css';

/** The statuses progress counts: a cancelled task is left out of it. */
export type ProjectProgressStatus = Exclude<TaskStatus, TaskStatus.CANCELLED>;

export interface ProjectProgressProps {
  /** core's `ProjectStats`, of a project with tasks */
  stats: Pick<
    ProjectStats,
    'numOfCompleted' | 'numOfInProgress' | 'numOfNotStarted' | 'numOfOverdue' | 'totalTasks'
  >;
  /** a status's row was clicked: show the project's tasks in it */
  onOpenStatus: (status: ProjectProgressStatus) => void;
  /** the overdue row was clicked: show the project's overdue tasks */
  onOpenOverdue: () => void;
}

/**
 * How far along a project is, in its page's rail: a 64px ring with the percent completed in it,
 * beside a row per status ("3 completed", "2 in progress", "7 not started"), each opening its
 * tasks. A status with no tasks has no row, but Completed always has: at zero it says why the ring
 * is empty. Last, only when there are some, the overdue tasks, which
 * are among the counts above. The ring sweeps up as it is first drawn, and moves as tasks are completed.
 */
export function ProjectProgress({ stats, onOpenStatus, onOpenOverdue }: ProjectProgressProps) {
  const { numOfCompleted: completed, totalTasks: total } = stats;
  const rows: { status: ProjectProgressStatus; count: number; words: string }[] = [
    { status: TaskStatus.COMPLETED, count: completed, words: 'completed' },
    { status: TaskStatus.IN_PROGRESS, count: stats.numOfInProgress, words: 'in progress' },
    { status: TaskStatus.NOT_STARTED, count: stats.numOfNotStarted, words: 'not started' },
  ];
  return (
    <div className={styles.progress}>
      <div className={styles.ring}>
        <ProgressRing
          value={completed}
          total={total}
          size={64}
          stroke={5}
          color="var(--status-completed)"
          fillIn
        />
        <span className={styles.percent}>{percentOf(completed, total)}%</span>
      </div>
      <div className={styles.rows}>
        <PropertyList values="plain" names="hidden">
          {rows
            .filter(({ status, count }) => count > 0 || status === TaskStatus.COMPLETED)
            .map(({ status, count, words }) => (
              <PropertyField key={status} label={TASK_STATUS_LABELS[status]}>
                <EntityPill
                  interactive
                  glyph={<StatusIcon status={status} size={16} decorative />}
                  onClick={() => onOpenStatus(status)}
                >
                  {count} {words}
                </EntityPill>
              </PropertyField>
            ))}
          {stats.numOfOverdue > 0 && (
            <PropertyField label="Overdue">
              <EntityPill interactive glyph={Flag} tone="overdue" onClick={onOpenOverdue}>
                {stats.numOfOverdue} overdue
              </EntityPill>
            </PropertyField>
          )}
        </PropertyList>
      </div>
    </div>
  );
}
