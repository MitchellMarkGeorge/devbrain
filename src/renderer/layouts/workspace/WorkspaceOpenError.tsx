import {
  useNavigate,
  useParams,
  useRouter,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, LayoutList, ListX, RotateCw, ScrollText } from 'lucide-react';
import type { IpcErrorCode } from '@common/ipc/types';
import { Button, Logomark, AppShell } from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { useModals } from '@renderer/app/modals';
import { ipcErrorCode, openFailure } from '@renderer/shared/lib/workspace/errors';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import {
  RemoveWorkspaceDialog,
  type RemoveReason,
} from '@renderer/features/workspaces/components/RemoveWorkspaceDialog';
import styles from '@renderer/features/onboarding/page/Onboarding.module.css';

/**
 * Whether a workspace that failed to open with this code can be removed from the list, and why.
 * Not after a failed migration: the database was restored, and an update that fixes the migration
 * opens it again (Try Again). Not for one already off the list (`not_found`). `internal` is a
 * database DevBrain can't read (a damaged one).
 */
export function removeReasonOf(code: IpcErrorCode): RemoveReason | null {
  switch (code) {
    case 'workspace_data_missing':
      return 'folder_missing';
    case 'workspace_too_new':
      return 'too_new';
    case 'internal':
      return 'unreadable';
    default:
      return null;
  }
}

/**
 * The workspace the URL names couldn't be opened (the /app/$workspaceId route's error): why, by
 * core's error code, and the way back. When the open failed before anything closed (a missing
 * folder, an unknown workspace), the workspace open before still is, and Go Back returns to it;
 * when it failed after (a migration), none is open, and Choose a Workspace goes to onboarding. A
 * workspace whose folder is gone, that needs a newer DevBrain or that is damaged can be removed
 * from the list (Remove from List…), which leaves its folder as it is.
 */
export function WorkspaceOpenError({ error }: ErrorComponentProps) {
  const router = useRouter();
  const navigate = useNavigate();
  // Back to the workspace still open, which is another workspace than the one the URL names
  const { canGoBack } = useHistoryPosition({ acrossWorkspaces: true });
  const { workspaceId } = useParams({ strict: false });
  const list = useQuery(trpc.workspaces.list.queryOptions());
  const showLogFile = useMutation(trpc.app.showLogFile.mutationOptions());
  const modals = useModals();
  const showError = useMutationErrorToast('Couldn’t remove the workspace');
  const failed = list.data?.items.find((workspace) => workspace.id === workspaceId) ?? null;
  const name = failed?.name ?? null;
  const copy = openFailure(error, name);
  const code = ipcErrorCode(error);
  const removeReason = workspaceId ? removeReasonOf(code) : null;
  const openId = useQuery(trpc.workspaces.current.queryOptions()).data?.id ?? null;
  const openName = list.data?.items.find((workspace) => workspace.id === openId)?.name;

  const goBack = () => {
    if (canGoBack) router.history.back();
    else if (openId) navigate({ to: '/app/$workspaceId', params: { workspaceId: openId } });
  };

  // off the list, the URL names nothing: to the workspace still open, else to onboarding
  const remove = (reason: RemoveReason) =>
    modals.open((props) => (
      <RemoveWorkspaceDialog
        {...props}
        name={name}
        path={failed?.path ?? null}
        reason={reason}
        onConfirm={() => {
          ipc.workspaces.remove
            .mutate({ id: workspaceId! })
            .then(() =>
              openId && openId !== workspaceId
                ? navigate({
                    to: '/app/$workspaceId',
                    params: { workspaceId: openId },
                    replace: true,
                  })
                : navigate({ to: '/onboarding', replace: true }),
            )
            .catch((removeError: unknown) => showError(removeError));
        }}
      />
    ));

  return (
    <AppShell
      logo={<Logomark size="md" />}
      title={copy.title}
      description={copy.description}
      data-testid="workspace-open-error"
      data-error-code={code}
    >
      <div className={styles.actions}>
        {openId && openId !== workspaceId ? (
          <Button icon={ArrowLeft} onClick={goBack}>
            {openName ? `Back to ${openName}` : 'Go Back'}
          </Button>
        ) : (
          <Button icon={LayoutList} onClick={() => navigate({ to: '/onboarding' })}>
            Choose a Workspace
          </Button>
        )}
        {code === 'workspace_migration' || code === 'internal' ? (
          <Button icon={ScrollText} onClick={() => showLogFile.mutate()}>
            Show Log File
          </Button>
        ) : (
          code !== 'not_found' && (
            <Button icon={RotateCw} variant="ghost" onClick={() => router.invalidate()}>
              Try Again
            </Button>
          )
        )}
        {removeReason && (
          <Button icon={ListX} variant="ghost" onClick={() => remove(removeReason)}>
            Remove from List…
          </Button>
        )}
      </div>
    </AppShell>
  );
}
