import { ListRowSkeleton, type ListRowSkeletonProps } from '../ListRow';

export interface NoteRowSkeletonProps extends Omit<
  ListRowSkeletonProps,
  'excerptWidth' | 'pills' | 'meta' | 'metaWidth'
> {
  /** the first line's bar after the title (default 180px) */
  excerptWidth?: number;
  /** a project's pill on the right; leave it off some rows (default true) */
  pill?: boolean;
}

/**
 * A `NoteRow` while the notes load: the note's glyph, its title and the grey first line, a
 * project's pill, and the edited time in the meta's column, on `ListRow`'s grid.
 */
export function NoteRowSkeleton({
  excerptWidth = 180,
  pill = true,
  ...props
}: NoteRowSkeletonProps) {
  return <ListRowSkeleton excerptWidth={excerptWidth} pills={pill ? [88] : []} {...props} />;
}
