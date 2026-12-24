import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Close } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { IconButton } from '../../ui/IconButton';
import { StatusIcon } from '../../entities/StatusIcon';
import { TaskStatus } from '@common/types';
import styles from './DraftTaskRow.module.css';

export interface DraftTaskRowProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  title: ReactNode;
  /** not started by default */
  status?: TaskStatus;
  /** what was picked for it, quiet on the right: its priority glyph and due date */
  meta?: ReactNode;
  /** takes the task out of the draft; shows the × */
  onRemove?: () => void;
  /** a static hover or focus, for pictures of the row */
  state?: 'hover' | 'focus';
}

/**
 * A task typed into a create dialog before it is saved (a new task's subtasks, a new project's
 * tasks): its status icon, the title, what was picked for it, and × to remove it. 32px.
 */
export const DraftTaskRow = forwardRef<HTMLDivElement, DraftTaskRowProps>(function DraftTaskRow(
  { title, status = TaskStatus.NOT_STARTED, meta, onRemove, state, className, ...props },
  ref,
) {
  return (
    <div ref={ref} data-state={state} className={cn(styles.row, className)} {...props}>
      <StatusIcon status={status} size={14} />
      <span className={styles.title}>{title}</span>
      {meta != null && <span className={styles.meta}>{meta}</span>}
      {onRemove && (
        <IconButton
          className={styles.remove}
          size="sm"
          tone="muted"
          icon={Close}
          label="Remove"
          tooltip={false}
          onClick={onRemove}
        />
      )}
    </div>
  );
});

export interface DraftTaskListProps extends ComponentPropsWithoutRef<'section'> {
  /** "Subtasks", "Tasks" */
  label: string;
  /** how many are drafted; shown after the label when there are any */
  count?: number;
  /** what adds the next one, after the rows: "+ Add subtask", opening a `TaskComposer` */
  adder?: ReactNode;
}

/**
 * The drafted tasks of a create dialog: a label and count, the `DraftTaskRow`s, then what adds the
 * next one (`adder`): the same "+ Add subtask" and `TaskComposer` a task page's Subtasks use.
 */
export function DraftTaskList({
  label,
  count,
  adder,
  className,
  children,
  ...props
}: DraftTaskListProps) {
  return (
    <section aria-label={label} className={cn(styles.list, className)} {...props}>
      <div className={styles.heading}>
        <span className={styles.label}>{label}</span>
        {count != null && count > 0 && <span className={styles.count}>{count}</span>}
      </div>
      {children}
      {adder}
    </section>
  );
}
