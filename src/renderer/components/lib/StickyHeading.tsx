import type { CSSProperties, ReactNode, Ref } from 'react';
import styles from './StickyHeading.module.css';

export interface StickyHeadingProps {
  /** the virtualizer's `measureElement` */
  measureRef: Ref<HTMLDivElement>;
  /** the heading's index among the list's entries */
  index: number;
  /** the list's first heading, which has no group-gap above it */
  first: boolean;
  /** how far its group goes on after it, in pixels (`headingRunway`) */
  runway: number;
  children: ReactNode;
}

/**
 * The row a virtualized list draws a group's heading in. It sticks to the top of the list while its
 * group is there, and the next group's heading pushes it out rather than sliding over it. The rows
 * stay its siblings, not its children, so one that moves to another group keeps its element, and
 * with it its focus and open menu.
 */
export function StickyHeading({ measureRef, index, first, runway, children }: StickyHeadingProps) {
  return (
    <div
      role="presentation"
      className={styles.group}
      style={{ '--runway': `${runway}px` } as CSSProperties}
    >
      <div
        ref={measureRef}
        data-index={index}
        role="row"
        aria-rowindex={index + 1}
        data-gap={first ? undefined : ''}
        className={styles.heading}
      >
        <div role="gridcell">{children}</div>
      </div>
    </div>
  );
}
