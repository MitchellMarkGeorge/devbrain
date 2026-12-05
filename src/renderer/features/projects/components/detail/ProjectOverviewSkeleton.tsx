import { Card, ProjectHeaderSkeleton, ScrollArea, Skeleton } from '@renderer/components';
import styles from './ProjectPage.module.css';

/**
 * The Overview while it loads: the header's skeleton in the document's column, and the rail's two
 * cards (Progress: the percent, the bar and a row per status; Notes: three titles).
 */
export function ProjectOverviewSkeleton() {
  return (
    <ScrollArea className={styles.overview} contentClassName={styles.overviewContent}>
      <div className={styles.layout} aria-hidden>
        <div className={styles.main}>
          <ProjectHeaderSkeleton />
        </div>
        <div className={styles.rail}>
          <Card className={styles.railCard}>
            <div className={styles.railHead}>
              <Skeleton width={56} height={12} />
            </div>
            <div className={styles.pendingFigure}>
              <Skeleton width={56} height={24} />
              <Skeleton width={96} height={12} />
            </div>
            <Skeleton width="100%" height={6} />
            <div className={styles.pendingRows}>
              {[72, 80, 76].map((width) => (
                <div key={width} className={styles.pendingRow}>
                  <Skeleton shape="circle" width={12} height={12} />
                  <Skeleton width={width} height={12} />
                  <Skeleton width={12} height={12} className={styles.pendingEnd} />
                </div>
              ))}
            </div>
          </Card>
          <Card className={styles.railCard}>
            <div className={styles.railHead}>
              <Skeleton width={40} height={12} />
            </div>
            <div className={styles.pendingRows}>
              {[132, 164, 108].map((width) => (
                <div key={width} className={styles.pendingRow} data-size="note">
                  <Skeleton shape="icon" width={14} height={14} />
                  <Skeleton width={width} height={12} />
                  <Skeleton width={36} height={12} className={styles.pendingEnd} />
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </ScrollArea>
  );
}
