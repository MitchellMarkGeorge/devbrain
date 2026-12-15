import {
  Page,
  PropertyField,
  PropertyGroup,
  PropertyList,
  ScrollArea,
  Skeleton,
  usePageSize,
} from '@renderer/components';
import styles from './TaskPage.module.css';

// the rail's first properties (every task has a status and a priority), with their pills' widths
const RAIL = [
  ['Status', 96],
  ['Priority', 64],
  ['Due', 72],
] as const;

/**
 * A task's page while its loader is slow (the route's pending page), laid out as `TaskPage` with
 * its own frame and pieces, so nothing moves when it arrives: the title in the centred column,
 * then the description's line; on a wide page the rail's Properties beside it (their names drawn,
 * the values' pills placeholders), on a narrow one their pills under the title.
 */
export function TaskPagePending() {
  const wide = usePageSize() === 'wide';
  return (
    <Page title="Tasks" aria-busy data-testid="task-pending">
      <ScrollArea className={styles.scroll} contentClassName={styles.scrollContent}>
        <div className={styles.page} aria-hidden>
          <div className={styles.layout}>
            <div className={styles.content}>
              <div className={styles.titleBlock}>
                <div className={styles.pendingTitle}>
                  <Skeleton width="60%" height={28} />
                </div>
              </div>
              {!wide && (
                <div className={styles.pendingPills}>
                  {RAIL.map(([label, width]) => (
                    <Skeleton key={label} shape="circle" width={width} height={24} />
                  ))}
                </div>
              )}
              <Skeleton width="40%" height={14} />
            </div>
            {wide && (
              <aside className={styles.rail}>
                <PropertyGroup label="Properties">
                  <PropertyList>
                    {RAIL.map(([label, width]) => (
                      <PropertyField key={label} label={label}>
                        <Skeleton shape="circle" width={width} height={24} />
                      </PropertyField>
                    ))}
                  </PropertyList>
                </PropertyGroup>
              </aside>
            )}
          </div>
        </div>
      </ScrollArea>
    </Page>
  );
}
