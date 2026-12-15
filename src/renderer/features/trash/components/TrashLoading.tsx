import { Stack, TrashRowSkeleton } from '@renderer/components';

// the rows' title widths and which have a pill, so the placeholders read as a list, not one row
// repeated
const SKELETON_ROWS = [
  [220, true],
  [300, false],
  [180, true],
  [260, true],
  [200, false],
  [240, true],
] as const;

/**
 * The trash's rows are loading: a few rows' skeleton under the page's header (the loader has waited
 * for it already, so at once), at the rows' height, so the rows arrive where their placeholders
 * were.
 */
export function TrashLoading() {
  return (
    <Stack gap="0" aria-busy data-testid="trash-loading">
      {SKELETON_ROWS.map(([width, pill], i) => (
        <TrashRowSkeleton key={i} titleWidth={width} pills={pill ? [88] : []} />
      ))}
    </Stack>
  );
}
