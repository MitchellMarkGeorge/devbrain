import { useEffect, useState } from 'react';
import { Stack, TaskRowSkeleton } from '@renderer/components';

// how long a load runs before its skeleton shows: a local read is usually done well within it,
// and a skeleton drawn for a frame or two only flickers
const SKELETON_DELAY_MS = 150;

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
 * The trash's rows are loading: a few rows' skeleton under the page's header, once the load has
 * run for a moment, at the rows' height, so the rows arrive where their placeholders were.
 */
export function TrashLoading() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Stack gap="0" aria-busy data-testid="trash-loading">
      {shown &&
        SKELETON_ROWS.map(([width, pill], i) => (
          <TaskRowSkeleton key={i} titleWidth={width} pill={pill} sourceKey={false} />
        ))}
    </Stack>
  );
}
