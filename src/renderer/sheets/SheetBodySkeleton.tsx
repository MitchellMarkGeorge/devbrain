import { SheetDivider, SheetItemHead, Skeleton } from '@renderer/components';
import styles from './SheetBodySkeleton.module.css';

export interface SheetBodySkeletonProps {
  /**
   * a note's: "Edited …" under the title, two pills, then the divider. Left out, a task's or an
   * event's: a row of three pills, and no divider before the description
   */
  note?: boolean;
}

/**
 * A sheet's body while its item loads (it opened with no list row to draw from, and its read is
 * slow), drawn from the sheet's own pieces: the item's title, then its row of pills (under
 * "Edited …" and over the divider, for a note) and the description's line. The task, note and
 * event sheets share it.
 */
export function SheetBodySkeleton({ note = false }: SheetBodySkeletonProps) {
  return (
    <div className={styles.root} aria-busy data-testid="sheet-skeleton">
      <SheetItemHead aria-hidden>
        <div className={styles.title}>
          <Skeleton width="70%" height={20} />
        </div>
        {note && (
          <div className={styles.line}>
            <Skeleton width={96} height={12} />
          </div>
        )}
      </SheetItemHead>
      <div className={styles.pills} aria-hidden>
        <Skeleton shape="circle" width={88} height={24} />
        <Skeleton shape="circle" width={64} height={24} />
        {!note && <Skeleton shape="circle" width={72} height={24} />}
      </div>
      {note && <SheetDivider />}
      <div className={styles.line} aria-hidden>
        <Skeleton width="50%" height={12} />
      </div>
    </div>
  );
}
