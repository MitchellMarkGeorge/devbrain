import {
  PropertyField,
  PropertyList,
  SheetDivider,
  SheetItemHead,
  Skeleton,
} from '@renderer/components';
import styles from './SheetBodySkeleton.module.css';

// the values' pills' widths, row by row
const PILL_WIDTHS = [96, 64, 72, 88];

export interface SheetBodySkeletonProps {
  /**
   * the item's properties as its sheet names them (a task's Status, Priority, Due; an event's
   * Date, Time, Repeats, Calendar), drawn with a pill's placeholder each. Left out, a note's
   * "Edited …" line and pill row instead.
   */
  properties?: readonly string[];
}

/**
 * A sheet's body while its item loads (it opened with no list row to draw from, and its read is
 * slow), drawn from the sheet's own pieces: the item's title, then its property rows (their names
 * drawn, the values' placeholders) or, for a note, "Edited …" and its pills; then the divider and
 * the description's line. The task, note and event sheets share it.
 */
export function SheetBodySkeleton({ properties }: SheetBodySkeletonProps) {
  return (
    <div className={styles.root} aria-busy data-testid="sheet-skeleton">
      <SheetItemHead aria-hidden>
        <div className={styles.title}>
          <Skeleton width="70%" height={20} />
        </div>
        {!properties && (
          <div className={styles.line}>
            <Skeleton width={96} height={12} />
          </div>
        )}
      </SheetItemHead>
      {properties ? (
        <PropertyList aria-hidden>
          {properties.map((label, index) => (
            <PropertyField key={label} label={label}>
              <Skeleton
                shape="circle"
                width={PILL_WIDTHS[index % PILL_WIDTHS.length]}
                height={24}
              />
            </PropertyField>
          ))}
        </PropertyList>
      ) : (
        <div className={styles.pills} aria-hidden>
          <Skeleton shape="circle" width={88} height={24} />
          <Skeleton shape="circle" width={64} height={24} />
        </div>
      )}
      <SheetDivider />
      <div className={styles.line} aria-hidden>
        <Skeleton width="50%" height={12} />
      </div>
    </div>
  );
}
