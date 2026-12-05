import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { cn } from '../../lib/cn';
import { Skeleton } from '../../ui/Skeleton';
import styles from './ProjectHeader.module.css';

/**
 * A loading `ProjectHeader`, laid out as the header is so nothing moves when the project arrives:
 * the 40px tile, the name, two pills and how long is left, then a description's opening lines and
 * a second paragraph.
 */
export const ProjectHeaderSkeleton = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function ProjectHeaderSkeleton({ className, ...props }, ref) {
    return (
      <div ref={ref} aria-hidden className={cn(styles.header, className)} {...props}>
        <div className={styles.icon}>
          <Skeleton width={40} height={40} className={styles.skeletonTile} />
        </div>
        <div className={styles.skeletonTitle}>
          <Skeleton width={320} height={26} />
        </div>
        <div className={styles.properties}>
          <Skeleton shape="circle" width={76} height={24} />
          <Skeleton shape="circle" width={136} height={24} />
          <Skeleton width={64} height={12} className={styles.meta} />
        </div>
        <div className={cn(styles.description, styles.skeletonDescription)}>
          <div className={styles.skeletonLines}>
            <Skeleton width="100%" height={12} />
            <Skeleton width="94%" height={12} />
            <Skeleton width="68%" height={12} />
          </div>
          <div className={styles.skeletonLines}>
            <Skeleton width="97%" height={12} />
            <Skeleton width="42%" height={12} />
          </div>
        </div>
      </div>
    );
  },
);
