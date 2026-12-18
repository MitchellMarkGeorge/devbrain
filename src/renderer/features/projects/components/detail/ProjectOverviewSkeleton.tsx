import {
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
  ScrollArea,
  Skeleton,
  usePageSize,
} from '@renderer/components';

// the rail's sections and their properties, as the Overview names them, with their pills' widths
const RAIL: readonly (readonly [string, readonly (readonly [string, number])[]])[] = [
  [
    'Properties',
    [
      ['Status', 76],
      ['Dates', 124],
    ],
  ],
  ['Progress', [['Progress', 104]]],
];
const PILLS = RAIL.flatMap(([, fields]) => fields);
import styles from './ProjectPage.module.css';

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
              {RAIL.map(([group, fields]) => (
                <PropertyRail key={group} density="compact" surface="none">
                  <PropertyGroup label={group}>
                    <PropertyList values="plain" names="hidden">
                      {fields.map(([label, width]) => (
                        <PropertyField key={label} label={label}>
                          <Skeleton shape="circle" width={width} height={16} />
                        </PropertyField>
                      ))}
                    </PropertyList>
                  </PropertyGroup>
                </PropertyRail>
              ))}
            </div>
          </div>
        )}
      </div>
    </ScrollArea>
  );
}
