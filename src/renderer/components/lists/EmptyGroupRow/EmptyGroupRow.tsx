import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Add } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import styles from './EmptyGroupRow.module.css';

export interface EmptyGroupRowProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  /** what isn't here, in the group's words: "No tasks in ML Platform" */
  children: ReactNode;
  /** adds a row to the group: a ghost "+ Add task" after the line; none: no button */
  onAdd?: () => void;
  /** the button's label; "Add task" by default */
  addLabel?: string;
}

/**
 * An empty group of a grouped list: one quiet line in place of its rows, in line with the rows'
 * titles, and a ghost "+ Add task". The group's heading stays above it.
 */
export const EmptyGroupRow = forwardRef<HTMLDivElement, EmptyGroupRowProps>(function EmptyGroupRow(
  { children, onAdd, addLabel = 'Add task', className, ...props },
  ref,
) {
  return (
    <div ref={ref} className={cn(styles.row, className)} {...props}>
      <span className={styles.text}>{children}</span>
      {onAdd && (
        <Button variant="ghost" size="sm" icon={Add} onClick={onAdd}>
          {addLabel}
        </Button>
      )}
    </div>
  );
});
