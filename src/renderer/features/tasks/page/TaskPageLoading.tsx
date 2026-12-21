import {
  Page,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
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
 * A task's page while its task loads (`TaskPage`'s loading state), laid out as `TaskPage` with
 * its own frame and pieces, so nothing moves when it arrives: the title in the centred column,
 * then the description's line; on a wide page the rail's Properties beside it (their names drawn,
 * the values' pills placeholders, in its card), on a narrow one their pills under the title.
 */
export function TaskPageLoading() {
  const wide = usePageSize() === 'wide';
  return (
    <Page title="Tasks" aria-busy data-testid="task-loading">
      <ScrollArea className={styles.scroll} contentClassName={styles.scrollContent}>
        <div className={styles.page} aria-hidden>
          <div className={styles.layout}>
            <div className={styles.content}>
              <div className={styles.titleBlock}>
                <div className={styles.pendingTitle}>
                  <Skeleton width="60%" height={28} />
                </div>
                {!wide && (
                  <div className={styles.pendingPills}>
                    {RAIL.map(([label, width]) => (
                      <Skeleton key={label} shape="circle" width={width} height={24} />
                    ))}
                  </div>
                )}
              </div>
              <Skeleton width="40%" height={14} />
            </div>
            {wide && (
              <aside className={styles.pendingRail}>
                <PropertyRail density="compact" surface="none">
                  <PropertyGroup label="Properties">
                    <PropertyList values="plain" names="hidden">
                      {RAIL.map(([label, width]) => (
                        <PropertyField key={label} label={label}>
                          <Skeleton shape="circle" width={width} height={16} />
                        </PropertyField>
                      ))}
                    </PropertyList>
                  </PropertyGroup>
                </PropertyRail>
              </aside>
            )}
          </div>
        </div>
      </ScrollArea>
    </Page>
  );
}
