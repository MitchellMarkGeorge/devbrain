import { useCallback, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import type { UpdateAction } from '../lib/update-status';

/**
 * What acts on an update: checks now, restarts to install the one that is ready, or opens the
 * website's download page. A failure shows the error toast; a failed check is a state, not an
 * error (`updates.check` never fails).
 */
export function useUpdateActions(): (action: UpdateAction) => void {
  const queryClient = useQueryClient();
  const showError = useMutationErrorToast();
  return useCallback(
    (action) => {
      if (action === 'check') {
        ipc.updates.check
          .mutate()
          .then((state) => queryClient.setQueryData(trpc.updates.state.queryKey(), state))
          .catch((error: unknown) => showError(error, "Couldn't check for updates"));
      } else if (action === 'install') {
        ipc.updates.install
          .mutate()
          .catch((error: unknown) => showError(error, "Couldn't restart to update"));
      } else {
        ipc.updates.openDownloadPage
          .mutate()
          .catch((error: unknown) => showError(error, "Couldn't open the download page"));
      }
    },
    [queryClient, showError],
  );
}

/**
 * Tells the user, once per version, that an update has downloaded and is ready to install, with
 * Restart. Called by the workspace layout; Settings › Preferences shows the same state at any
 * time, and the update installs on the next quit whether or not the toast was seen.
 */
export function useUpdateNotice(): void {
  const { data: state } = useQuery(trpc.updates.state.queryOptions());
  const act = useUpdateActions();
  const told = useRef<string | null>(null);
  const progress = state?.progress;
  const version = progress?.status === 'ready' ? progress.version : undefined;
  useEffect(() => {
    if (version === undefined || told.current === version) return;
    told.current = version;
    toast({
      title: 'Update downloaded',
      description: `DevBrain ${version} installs when you restart or quit.`,
      action: { label: 'Restart', onClick: () => act('install') },
    });
  }, [version, act]);
}
