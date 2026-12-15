import { ListRowSkeleton, type ListRowSkeletonProps } from '../ListRow';

export type TrashRowSkeletonProps = Omit<
  ListRowSkeletonProps,
  'excerptWidth' | 'meta' | 'metaWidth' | 'iconSize'
>;

/**
 * A `TrashRow` while the trash loads: the item's 16px glyph, its title, its pills (`pills`) and
 * "Trashed …" in its 88px column, on `ListRow`'s grid.
 */
export function TrashRowSkeleton(props: TrashRowSkeletonProps) {
  return <ListRowSkeleton iconSize={16} metaWidth={88} {...props} />;
}
