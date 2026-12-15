import { forwardRef, type CSSProperties, type ReactNode } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { Projects } from '../../ui/icons';
import { EntityPill } from '../../entities/EntityPill';
import { Icon } from '../../ui/Icon';
import { ProgressRing } from '../../ui/ProgressRing';
import type { Project, ProjectStats } from '@common/types';
import { PROJECT_STATUS_LABELS, ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { percentOf, resolveColor } from '../../types';
import { cn } from '../../lib/cn';
import styles from './ProjectCard.module.css';

/** The fields of core's `Project` a project card reads; pass the project as it is. */
export type ProjectCardData = Pick<
  Project,
  'title' | 'color' | 'status' | 'dueDate' | 'completedAt' | 'description'
>;

export interface ProjectCardProps extends Omit<useRender.ComponentProps<'div'>, 'title'> {
  /** core's project: its name, folder colour (blue without one), status and description */
  project: ProjectCardData;
  /** its tasks done, from `projects.stats`: the ring, "25%" and "3/12" */
  stats?: Pick<ProjectStats, 'numOfCompleted' | 'totalTasks'>;
  /** the status pill: a StatusMenu trigger, or the pill itself (defaults to an EntityPill) */
  statusPill?: ReactNode;
  /**
   * opens the project: its name becomes the button that does, stretched over the card, so a click
   * anywhere on it (or Enter on the name) opens it, while an interactive `statusPill` stays a
   * control of its own beside it, never inside another
   */
  onOpen?: () => void;
}

/**
 * A project as a card (Projects, cards view), drawn from core's `Project` and its stats: a
 * rectangle with the field's fill and edge. The folder in the project's colour and its name, two
 * lines of its description ("No description" without one), then its status pill and its tasks
 * done (a ring, the percent and "3/12"). Opens the project on click: `onOpen` makes its name the
 * button that does (for a card holding a control: an interactive status pill), or
 * `render={<a href=… />}` makes the card a link. Lay cards out in a `Grid minColumnWidth="300px"` with 16px gaps.
 */
export const ProjectCard = forwardRef<HTMLDivElement, ProjectCardProps>(function ProjectCard(
  { project, stats, statusPill, onOpen, render, ...props },
  ref,
) {
  const { title: name, status } = project;
  const done = stats?.numOfCompleted ?? 0;
  const total = stats?.totalTasks ?? 0;
  const percent = percentOf(done, total);
  const description = project.description?.trim();
  return useRender({
    ref,
    defaultTagName: 'div',
    render,
    props: mergeProps<'div'>(
      {
        className: styles.card,
        // with `onOpen` its name is the stop that opens it; otherwise the card is the stop
        tabIndex: onOpen ? undefined : 0,
        'data-openable': onOpen ? '' : undefined,
        style: { '--project-color': resolveColor(project.color, 'blue') } as CSSProperties,
        children: (
          <>
            <div className={styles.head}>
              <Icon icon={Projects} size={14} className={styles.folder} />
              {onOpen ? (
                <button type="button" className={cn(styles.name, styles.open)} onClick={onOpen}>
                  {name}
                </button>
              ) : (
                <span className={styles.name}>{name}</span>
              )}
            </div>
            <p className={styles.description} data-empty={description ? undefined : ''}>
              {description || 'No description'}
            </p>
            <div className={styles.foot}>
              {statusPill ?? (
                <EntityPill glyph={<ProjectStatusIcon status={status} size={12} decorative />}>
                  {PROJECT_STATUS_LABELS[status]}
                </EntityPill>
              )}
              {stats && (
                <span className={styles.progress} aria-label={`${done} of ${total} tasks done`}>
                  <ProgressRing value={done} total={total} size={14} />
                  <span aria-hidden>
                    {percent}% · {done}/{total}
                  </span>
                </span>
              )}
            </div>
          </>
        ),
      } as object,
      props,
    ),
  });
});
