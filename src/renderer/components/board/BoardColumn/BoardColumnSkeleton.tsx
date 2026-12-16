import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '../../lib/cn';
import { Skeleton } from '../../ui/Skeleton';
import styles from './BoardColumn.module.css';

/** A placeholder card: its title's width, and whether it has a pill line. */
export type BoardCardSkeletonSpec = readonly [titleWidth: number, pill: boolean];

export interface BoardColumnSkeletonProps extends Omit<
  ComponentPropsWithoutRef<'section'>,
  'children'
> {
  /** the header's name bar; vary it column to column (default 80px) */
  labelWidth?: number;
  /** its cards, top to bottom: vary the titles and leave the pill off some */
  cards?: readonly BoardCardSkeletonSpec[];
}

const SKELETON_CARDS: readonly BoardCardSkeletonSpec[] = [
  [200, false],
  [150, true],
  [220, false],
  [170, true],
];

/**
 * A `BoardColumn` while the board loads: the same lane and header (a pulsing circle for the
 * column's glyph, bars for its name and count), then placeholder cards on the card's surface, each a
 * title bar, a pill on some, and the priority and the date, so the board's columns and cards arrive
 * where theirs were. Put them in a `Board`, one per column the board will show.
 */
export function BoardColumnSkeleton({
  labelWidth = 80,
  cards = SKELETON_CARDS,
  className,
  ...props
}: BoardColumnSkeletonProps) {
  return (
    <section aria-hidden className={cn(styles.column, className)} {...props}>
      <div className={styles.header}>
        <Skeleton shape="circle" width={14} height={14} />
        <Skeleton className={styles.skeletonLine} width={labelWidth} />
        <Skeleton className={styles.skeletonLine} width={16} />
      </div>
      <div className={styles.cards}>
        {cards.map(([titleWidth, pill], i) => (
          <div key={i} className={styles.skeletonCard}>
            <Skeleton className={styles.skeletonLine} width={titleWidth} />
            {pill && <Skeleton className={styles.skeletonPill} width={96} />}
            <div className={styles.skeletonMeta}>
              <Skeleton className={styles.skeletonLine} width={14} />
              <Skeleton className={styles.skeletonLine} width={40} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
