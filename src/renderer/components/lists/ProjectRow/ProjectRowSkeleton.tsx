import { ListRowSkeleton, type ListRowSkeletonProps } from '../ListRow';

export interface ProjectRowSkeletonProps extends Omit<
  ListRowSkeletonProps,
  'excerptWidth' | 'pills' | 'meta' | 'metaWidth'
> {
  /** the status's pill, as `ProjectRow`'s `showStatus` (default true) */
  showStatus?: boolean;
}

/**
 * A `ProjectRow` while the projects load: the folder, the name, then the status's pill, the
 * progress (its ring and percent in their 72px column) and the due date's column, on `ListRow`'s
 * grid.
 */
export function ProjectRowSkeleton({ showStatus = true, ...props }: ProjectRowSkeletonProps) {
  // the progress column is a ring and a percent: a 72px pill-shaped placeholder holds its room
  return <ListRowSkeleton pills={showStatus ? [64, 72] : [72]} {...props} />;
}
