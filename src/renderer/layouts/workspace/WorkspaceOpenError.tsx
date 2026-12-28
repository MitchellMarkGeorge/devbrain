import {
  useNavigate,
  useParams,
  useRouter,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Workspaces, Reload, Log } from '@renderer/components/ui/icons';
import { Button, Logomark, AppShell } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { ipcErrorCode, openFailure } from '@renderer/shared/lib/workspace/errors';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import styles from '@renderer/features/onboarding/page/Onboarding.module.css';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';

/**
 * The workspace the URL names couldn't be opened (the /app/$workspaceId route's error): why, by
 * core's error code, and the way back. When the open failed before anything closed (a missing
 * folder, an unknown workspace), the workspace open before still is, and Go back returns to it;
 * when it failed after (a migration), none is open, and Choose a workspace goes to onboarding.
 */
export function WorkspaceOpenError({ error }: ErrorComponentProps) {
  const router = useRouter();
  const navigate = useNavigate();
  // Back to the workspace still open, which is another workspace than the one the URL names
  const { canGoBack } = useHistoryPosition({ acrossWorkspaces: true });
  const { workspaceId } = useParams({ strict: false });
  // one that can't be shown says so, rather than the button doing nothing
  const showLogFile = useMutation({
    ...trpc.app.showLogFile.mutationOptions(),
    onError: useMutationErrorToast("Couldn't show the log file"),
  });
  // the workspace the URL names, read as its open started; none when no such workspace is listed
  const name =
    useQuery({
      ...trpc.workspaces.get.queryOptions({ id: workspaceId! }),
      enabled: workspaceId !== undefined,
      retry: false,
    }).data?.name ?? null;
  const copy = openFailure(error, name);
  const code = ipcErrorCode(error);
  const open = useQuery(trpc.workspaces.current.queryOptions()).data ?? null;
  const openId = open?.id ?? null;
  const openName = open?.name;

  const goBack = () => {
    if (canGoBack) router.history.back();
    else if (openId) navigate({ to: '/app/$workspaceId', params: { workspaceId: openId } });
  };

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
            {openName ? `Back to ${openName}` : 'Go back'}
          </Button>
        ) : (
          <Button icon={Workspaces} onClick={() => navigate({ to: '/onboarding' })}>
            Choose a workspace
          </Button>
        )}
        {code === 'workspace_migration' || code === 'internal' ? (
          <Button icon={Log} onClick={() => showLogFile.mutate()}>
            Show log file
          </Button>
        ) : (
          code !== 'not_found' && (
            <Button icon={Reload} variant="ghost" onClick={() => router.invalidate()}>
              Retry
            </Button>
          )
        )}
      </div>
    </AppShell>
  );
}
