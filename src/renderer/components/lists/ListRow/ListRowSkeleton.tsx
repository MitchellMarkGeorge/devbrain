import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { Skeleton } from '../../ui/Skeleton';
import styles from './ListRow.module.css';

export interface ListRowSkeletonProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** the title's bar; vary it row to row (default 200px) */
  titleWidth?: number;
  /** a grey excerpt's bar after the title, as a note's first line; left out by default */
  excerptWidth?: number;
  /** the right side's pills, by width, in order (a project, a status); none by default */
  pills?: readonly number[];
  /** a bar for the quiet text at the end (a date, "Trashed …"); default true */
  meta?: boolean;
  /** the meta's column, as `ListRow`'s `metaWidth` (default 60px) */
  metaWidth?: number;
  /** the glyph's square: 14px (a note's, a project's), or 16px for a task's status (default 14) */
  iconSize?: 14 | 16;
  /** as `ListRow`'s: no selection strip */
  compact?: boolean;
}

/**
 * A `ListRow` while its list loads, drawn on `ListRow`'s own row, cell and classes, so each placeholder
 * sits where the row's part will: the glyph in its 24px slot 32px in, the title (and an excerpt),
 * then the pills and the meta's column on the right. `NoteRowSkeleton`, `ProjectRowSkeleton` and
 * `TrashRowSkeleton` set it up as their rows are.
 */
export function ListRowSkeleton({
  titleWidth = 200,
  excerptWidth,
  pills = [],
  meta = true,
  metaWidth = 60,
  iconSize = 14,
  compact = false,
  className,
  ...props
}: ListRowSkeletonProps) {
  return (
    <div
      aria-hidden
      className={cn(styles.row, compact && styles.compact, styles.placeholder, className)}
      {...props}
    >
      <div className={styles.cell}>
        <span className={styles.icon}>
          <Skeleton shape="icon" width={iconSize} height={iconSize} />
        </span>
        <div className={styles.main}>
          <Skeleton width={titleWidth} height={12} />
          {excerptWidth != null && <Skeleton width={excerptWidth} height={12} />}
        </div>
        {(pills.length > 0 || meta) && (
          <div className={styles.side}>
            {pills.map((width, index) => (
              <Skeleton key={index} shape="circle" width={width} height={20} />
            ))}
            {meta && (
              <span className={styles.placeholderMeta} style={{ minWidth: metaWidth }}>
                <Skeleton width={40} height={12} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
