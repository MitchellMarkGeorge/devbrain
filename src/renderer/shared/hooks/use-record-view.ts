import { useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { RecentId } from '@common/types';
import { trpc } from '@renderer/ipc';

/**
 * Records a visit to an entity's page in Recents (`recents.recordView`), once per visit: when the
 * page has `loaded` its entity, and when its id changes. Detail pages call it with their entity's
 * id and whether it has loaded, so an id that names nothing is never recorded.
 */
export function useRecordView(id: RecentId, loaded = true): void {
  const { mutate } = useMutation(trpc.recents.recordView.mutationOptions());
  useEffect(() => {
    if (!loaded) return;
    // a failure is no reason to bother the user: Recents just misses this visit
    mutate({ id }, { onError: (error) => console.warn('Recording a view failed', error) });
  }, [id, loaded, mutate]);
}
