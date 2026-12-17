import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Notes } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import styles from './TaskNoteRow.module.css';

export interface TaskNoteRowProps extends Omit<ComponentPropsWithoutRef<'button'>, 'title'> {
  /** the note's title */
  title: string;
  /** when it was edited, on the right: "2h ago", "Jun 18" */
  updated: ReactNode;
}

/**
 * An item's note as a row (an event's note in its sheet), drawn as a "Mentioned in" row is (`MentionRow`'s anatomy): the
 * file icon, the title, and when it was edited on the right. The whole row opens the note.
 */
export const TaskNoteRow = forwardRef<HTMLButtonElement, TaskNoteRowProps>(function TaskNoteRow(
  { title, updated, className, ...props },
  ref,
) {
  return (
    <button ref={ref} type="button" className={cn(styles.row, className)} {...props}>
      <span className={styles.glyph}>
        <Icon icon={Notes} size={14} />
      </span>
      <span className={styles.title}>{title}</span>
      <span className={styles.time}>{updated}</span>
    </button>
  );
});
