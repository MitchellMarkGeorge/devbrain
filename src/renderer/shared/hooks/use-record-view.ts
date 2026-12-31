import { useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { RecentId } from '@common/types';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * Records a visit to an entity, on its page or in the sheet beside another, in Recents
 * (`recents.recordView`), once per visit: when its entity has `loaded`, and when its id changes.
 * Detail pages and sheets call it with their entity's id and whether it has loaded, so an id that
 * names nothing is never recorded.
 */
export function useRecordView(id: RecentId, loaded = true): void {
  const { trpc } = useWorkspaceApi();
  const { mutate } = useMutation(trpc.recents.recordView.mutationOptions());
  useEffect(() => {
    if (!loaded) return;
    // a failure is no reason to bother the user: Recents just misses this visit
    mutate({ id }, { onError: (error) => console.warn('Recording a view failed', error) });
  }, [id, loaded, mutate]);
}
