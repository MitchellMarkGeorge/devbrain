import { useEffect } from 'react';
import type { SourceSyncStatus } from '@common/types';
import { events } from '@renderer/ipc';
import { useMap } from '@renderer/shared/hooks/use-map';

/**
 * How far each running source's sync has got, from `sync.progress`: items applied, by source id.
 * A source's count is dropped once it is no longer running.
 */
export function useSyncProgress(
  statuses: readonly SourceSyncStatus[],
): ReadonlyMap<string, number> {
  const { map: itemsAppliedBySource, set: setItemsApplied, retain } = useMap<string, number>();
  useEffect(
    () =>
      events.on('sync.progress', ({ sourceId, itemsApplied }) =>
        setItemsApplied(sourceId, itemsApplied),
      ),
    [setItemsApplied],
  );
  const running = new Set(statuses.filter((s) => s.running).map((s) => s.sourceId as string));
  // adjusted while rendering, behind the check, as `useMap` says
  if ([...itemsAppliedBySource.keys()].some((id) => !running.has(id))) {
    retain((id) => running.has(id));
  }
  return itemsAppliedBySource;
}
