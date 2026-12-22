import { useState } from 'react';
import { Circle, None, type IconComponent } from '../../ui/icons';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import { TaskStatus } from '@common/types';
import { TASK_STATUS_LABELS } from '../../types';
import { CoreCircle } from './CoreCircle';
import { FilledCheck } from './FilledCheck';
import styles from './StatusIcon.module.css';

export const statusIconVariants = cva(styles.icon, {
  variants: {
    status: {
      [TaskStatus.NOT_STARTED]: styles.notStarted,
      [TaskStatus.IN_PROGRESS]: styles.inProgress,
      [TaskStatus.COMPLETED]: styles.completed,
      [TaskStatus.CANCELLED]: styles.cancelled,
    },
  },
  defaultVariants: { status: TaskStatus.NOT_STARTED },
});

const ICONS: Record<
  Exclude<TaskStatus, TaskStatus.COMPLETED | TaskStatus.IN_PROGRESS>,
  IconComponent
> = {
  [TaskStatus.NOT_STARTED]: Circle,
  [TaskStatus.CANCELLED]: None,
};

export interface StatusIconProps {
  status: TaskStatus;
  /** 16px in rows and menus (the default), 12px inside pills */
  size?: number;
  className?: string;
  /**
   * hidden from screen readers: the icon sits beside its own name ("In progress" in a pill or a
   * menu item), which would otherwise be read twice
   */
  decorative?: boolean;
}

/**
 * A task's status (core's `TaskStatus`) as an icon in its `status-*` colour: not started circle,
 * in progress circle with a solid core, completed filled check, cancelled slashed circle. It carries the status's name for screen readers. In a row it sits inside the button
 * that opens the `StatusMenu`.
 *
 * Completing plays in place: an icon that is showing another status when its `status` turns to
 * completed draws the filled check growing from `complete-scale` (60%), in `duration-normal`. One
 * drawn completed from the start (a done task's row scrolling into view) is simply there. An icon
 * kept mounted to show a different task needs that task's id as its `key`, or a done task shown
 * after an open one would play it.
 */
export function StatusIcon({ status, size = 16, className, decorative }: StatusIconProps) {
  // whether the status turned to completed while this icon was drawn: derived as the prop
  // changes, so the check is drawn with its starting style in the same render that swaps it in
  const [shown, setShown] = useState(status);
  const [completing, setCompleting] = useState(false);
  if (shown !== status) {
    setShown(status);
    setCompleting(status === TaskStatus.COMPLETED);
  }
  // a decorative icon has no name: FilledCheck and CoreCircle drop their role, Icon hides itself
  const hidden = decorative
    ? { role: undefined, 'aria-label': undefined, 'aria-hidden': true as const }
    : {};
  const label = TASK_STATUS_LABELS[status];
  const classes = cn(statusIconVariants({ status }), className);
  if (status === TaskStatus.COMPLETED) {
    return (
      <FilledCheck
        size={size}
        label={decorative ? undefined : label}
        className={classes}
        data-completing={completing ? '' : undefined}
        {...hidden}
      />
    );
  }
  if (status === TaskStatus.IN_PROGRESS) {
    return (
      <CoreCircle
        size={size}
        label={decorative ? undefined : label}
        className={classes}
        {...hidden}
      />
    );
  }
  return (
    <Icon
      icon={ICONS[status]}
      size={size}
      label={decorative ? undefined : label}
      className={classes}
    />
  );
}
