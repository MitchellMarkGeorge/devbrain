import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { ArrowRight } from '../../ui/Icon/icons';
import { cn } from '../../lib/cn';
import { useFormat } from '../../lib/format';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import styles from './CarriedTasksLine.module.css';

export interface CarriedTasksLineProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  /** how many tasks the meeting before left open */
  count: number;
  /** when the meeting before is (its start now): "Jun 16" */
  from: Date;
  /** opens the meeting before */
  onOpen: () => void;
  /** moves its open tasks to this meeting */
  onMove: () => void;
  /** a move is under way: Move here waits */
  moving?: boolean;
}

/**
 * "2 still open from Jun 16", with Move here on the right: under a meeting's Linked tasks, the tasks the meeting
 * before left open, in one line. The day opens that meeting; Move here moves them to this one.
 */
export const CarriedTasksLine = forwardRef<HTMLDivElement, CarriedTasksLineProps>(
  function CarriedTasksLine({ count, from, onOpen, onMove, moving, className, ...props }, ref) {
    const { formatDate } = useFormat();
    return (
      <div ref={ref} className={cn(styles.line, className)} {...props}>
        <Icon icon={ArrowRight} size={12} />
        <span className={styles.text}>
          {count} still open from{' '}
          <button type="button" className={styles.day} onClick={onOpen}>
            {formatDate(from)}
          </button>
        </span>
        <Button size="xs" variant="ghost" onClick={onMove} disabled={moving}>
          Move here
        </Button>
      </div>
    );
  },
);
