import { Circle, OnHold, type IconComponent } from '../../ui/icons';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import { CoreCircle, FilledCheck } from '../StatusIcon';
import { ProjectStatus } from '@common/types';
import { PROJECT_STATUS_LABELS } from '../../types';
import styles from './ProjectStatusIcon.module.css';

export { PROJECT_STATUSES, PROJECT_STATUS_LABELS } from '../../types';

export const projectStatusIconVariants = cva(styles.icon, {
  variants: {
    status: {
      [ProjectStatus.NOT_STARTED]: styles.notStarted,
      [ProjectStatus.ACTIVE]: styles.active,
      [ProjectStatus.ON_HOLD]: styles.onHold,
      [ProjectStatus.COMPLETED]: styles.completed,
    },
  },
  defaultVariants: { status: ProjectStatus.NOT_STARTED },
});

const ICONS: Record<
  Exclude<ProjectStatus, ProjectStatus.COMPLETED | ProjectStatus.ACTIVE>,
  IconComponent
> = {
  [ProjectStatus.NOT_STARTED]: Circle,
  [ProjectStatus.ON_HOLD]: OnHold,
};

export interface ProjectStatusIconProps {
  status: ProjectStatus;
  /** 16px (the default), 12px inside a Badge or EntityPill */
  size?: number;
  className?: string;
  /**
   * hidden from screen readers: the icon sits beside its own name ("In progress" in a pill or a
   * menu item), which would otherwise be read twice
   */
  decorative?: boolean;
}

/**
 * A project's status (core's `ProjectStatus`) as a glyph in a task status's colour: `not-started` circle, `active`
 * circle with a solid core (in-progress yellow), `on-hold` paused circle (grey), `completed` filled check.
 * It carries the status's name for screen readers. Shown in the status pill on project cards,
 * rows and headers; health is not shown for now (`HealthIcon`).
 */
export function ProjectStatusIcon({
  status,
  size = 16,
  className,
  decorative,
}: ProjectStatusIconProps) {
  // a decorative icon has no name: FilledCheck and CoreCircle drop their role, Icon hides itself
  const hidden = decorative
    ? { role: undefined, 'aria-label': undefined, 'aria-hidden': true as const }
    : {};
  const label = PROJECT_STATUS_LABELS[status];
  const classes = cn(projectStatusIconVariants({ status }), className);
  if (status === ProjectStatus.COMPLETED)
    return (
      <FilledCheck
        size={size}
        label={decorative ? undefined : label}
        className={classes}
        {...hidden}
      />
    );
  if (status === ProjectStatus.ACTIVE)
    return (
      <CoreCircle
        size={size}
        label={decorative ? undefined : label}
        className={classes}
        {...hidden}
      />
    );
  return (
    <Icon
      icon={ICONS[status]}
      size={size}
      label={decorative ? undefined : label}
      className={classes}
    />
  );
}
