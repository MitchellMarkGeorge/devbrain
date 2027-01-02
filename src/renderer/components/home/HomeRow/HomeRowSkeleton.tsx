import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { Skeleton } from '../../ui/Skeleton';
import styles from './HomeRow.module.css';

export interface HomeRowSkeletonProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** the title's bar; vary it row to row (default 200px) */
  titleWidth?: number;
}

/**
 * A `HomeRow` while Home loads, drawn on the row's own classes (its height, insets and gaps): the
 * 16px glyph, the title, then the meta's 104px column, so the section's rows arrive where their
 * placeholders were.
 */
export function HomeRowSkeleton({ titleWidth = 200, className, ...props }: HomeRowSkeletonProps) {
  return (
    <div aria-hidden className={cn(styles.row, styles.placeholder, className)} {...props}>
      <span className={styles.icon}>
        <Skeleton shape="icon" width={14} height={14} />
      </span>
      <span className={styles.title}>
        <Skeleton width={titleWidth} height={12} />
      </span>
      <span className={cn(styles.meta, styles.placeholderMeta)}>
        <Skeleton width={40} height={12} />
      </span>
    </div>
  );
}
