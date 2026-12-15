import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { Skeleton } from '../../ui/Skeleton';
import styles from './NoteCard.module.css';

/**
 * A `NoteCard` while the notes load, drawn on the card's own classes, so it has the card's height,
 * padding and surface, with each placeholder where the card's part will be: the glyph and the
 * title, the preview's lines, then the pill and the edited time at the foot.
 */
export function NoteCardSkeleton({ className, ...props }: Omit<ComponentProps<'div'>, 'children'>) {
  return (
    <div aria-hidden className={cn(styles.card, styles.placeholder, className)} {...props}>
      <div className={styles.head}>
        <Skeleton shape="icon" width={14} height={14} />
        <Skeleton width="55%" height={12} />
      </div>
      <div className={styles.placeholderLines}>
        <Skeleton width="100%" height={10} />
        <Skeleton width="70%" height={10} />
      </div>
      <div className={styles.foot}>
        <Skeleton shape="circle" width={88} height={20} />
        <span className={styles.time}>
          <Skeleton width={40} height={10} />
        </span>
      </div>
    </div>
  );
}
