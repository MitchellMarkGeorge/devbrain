import {
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
  ScrollArea,
  Skeleton,
  usePageSize,
} from '@renderer/components';

import styles from './ProjectPage.module.css';

// the rail's properties, as the Overview names them, with their values' widths
const PROPERTIES = [
  ['Status', 76],
  ['Dates', 124],
] as const;
// narrow, the progress is a pill among them
const PILLS = [...PROPERTIES, ['Progress', 104]] as const;
// the progress: its statuses' rows beside the ring
const STATUS_ROWS = [92, 96, 94] as const;

/**
 * The Overview while it loads, laid out as it will be so nothing moves when it arrives: the tile
 * and the name, then a description's lines in the document's column, and the rail's Properties
 * in its card (their names drawn, the values' pills placeholders); narrow, those as the pill row under the
 * name, as the Overview lays them out by `usePageSize()`.
 */
export function ProjectOverviewSkeleton() {
  const wide = usePageSize() === 'wide';
  return (
    <ScrollArea className={styles.overview} contentClassName={styles.overviewContent}>
      <div className={styles.layout} aria-hidden>
        <div className={styles.main}>
          <div className={styles.titleRow}>
            <Skeleton width={40} height={40} className={styles.pendingTile} />
            <Skeleton width={320} height={26} />
          </div>
          {!wide && (
            <div className={styles.pendingPills}>
              {PILLS.map(([label, width]) => (
                <Skeleton key={label} shape="circle" width={width} height={24} />
              ))}
            </div>
          )}
          <div className={styles.pendingLines}>
            <Skeleton width="100%" height={12} />
            <Skeleton width="94%" height={12} />
            <Skeleton width="68%" height={12} />
          </div>
        </div>
        {wide && (
          <div className={styles.rail}>
            <div className={styles.railCards}>
              <PropertyRail density="compact" surface="none">
                <PropertyGroup label="Properties">
                  <PropertyList values="plain" names="hidden">
                    {PROPERTIES.map(([label, width]) => (
                      <PropertyField key={label} label={label}>
                        <Skeleton shape="circle" width={width} height={16} />
                      </PropertyField>
                    ))}
                  </PropertyList>
                </PropertyGroup>
              </PropertyRail>
              <PropertyRail density="compact" surface="none">
                <PropertyGroup label="Progress">
                  <div className={styles.pendingProgress}>
                    <Skeleton shape="circle" width={64} height={64} />
                    <div className={styles.pendingStatuses}>
                      {STATUS_ROWS.map((width) => (
                        <Skeleton key={width} shape="circle" width={width} height={16} />
                      ))}
                    </div>
                  </div>
                </PropertyGroup>
              </PropertyRail>
            </div>
          </div>
        )}
      </div>
    </ScrollArea>
  );
}
