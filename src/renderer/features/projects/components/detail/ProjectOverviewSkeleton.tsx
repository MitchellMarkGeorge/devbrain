import { ScrollArea, Skeleton } from '@renderer/components';
import styles from './ProjectPage.module.css';

/**
 * The Overview while it loads, laid out as it will be so nothing moves when it arrives: the tile
 * and the name, then a description's lines in the document's column, and the rail's groups
 * (Properties' rows, Progress's figure, bar and rows, and three notes). The page is wide when
 * this shows, the rail beside the column; narrow, the rail's placeholder is dropped.
 */
export function ProjectOverviewSkeleton() {
  return (
    <ScrollArea className={styles.overview} contentClassName={styles.overviewContent}>
      <div className={styles.layout} aria-hidden>
        <div className={styles.main}>
          <div className={styles.titleRow}>
            <Skeleton width={40} height={40} className={styles.pendingTile} />
            <Skeleton width={320} height={26} />
          </div>
          <div className={styles.pendingLines}>
            <Skeleton width="100%" height={12} />
            <Skeleton width="94%" height={12} />
            <Skeleton width="68%" height={12} />
          </div>
        </div>
        <div className={`${styles.rail} ${styles.pendingRail}`}>
          <div className={styles.railGroups}>
            <div className={styles.pendingRows}>
              <Skeleton width={64} height={12} />
              {[76, 96, 88, 72].map((width) => (
                <div key={width} className={styles.pendingRow} data-size="property">
                  <Skeleton width={48} height={12} />
                  <Skeleton shape="circle" width={width} height={24} />
                </div>
              ))}
            </div>
            <div className={styles.pendingRows}>
              <Skeleton width={56} height={12} />
              <div className={styles.pendingFigure}>
                <Skeleton width={56} height={24} />
                <Skeleton width={96} height={12} />
              </div>
              <Skeleton width="100%" height={6} />
            </div>
            <div className={styles.pendingRows}>
              <Skeleton width={40} height={12} />
              {[132, 164, 108].map((width) => (
                <div key={width} className={styles.pendingRow} data-size="note">
                  <Skeleton shape="icon" width={14} height={14} />
                  <Skeleton width={width} height={12} />
                  <Skeleton width={36} height={12} className={styles.pendingEnd} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </ScrollArea>
  );
}
