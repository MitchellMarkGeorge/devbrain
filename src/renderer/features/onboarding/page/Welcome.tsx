import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Help } from '@renderer/components/ui/icons';
import { Button, Logomark, AppShell, WorkspaceList } from '@renderer/components';
import type { Page, WorkspaceInfo } from '@common/types';
import { trpc } from '@renderer/ipc';
import { byRecentlyOpened, WorkspaceRow } from '../components/workspace-rows';
import { useOpenFolder } from '@renderer/features/workspaces/hooks/use-open-folder';
import styles from './Onboarding.module.css';
import { LoadError } from '@renderer/shared/components/LoadError';

// how many recent workspaces Welcome lists; Choose workspace lists them all
const RECENT_LIMIT = 5;

/**
 * Welcome (Figma 7175:19898; with workspaces, 7285:53770; Proposals/Quiet/Onboarding): one narrow
 * column with no card. With workspaces, "Welcome back" and the recent ones as plain rows, each
 * going to its workspace, then a hairline. Then Create workspace, the window's one primary, as wide
 * as the column, and Open existing folder… under it. "What's a workspace?" is drawn disabled:
 * there is no help yet.
 */
export function Welcome() {
  // seeded at startup, and read by the loader for a moment at most otherwise: until it arrives,
  // the mark over an empty, busy column (or its error)
  const list = useQuery(trpc.workspaces.list.queryOptions());
  if (list.data === undefined) {
    // the mark over the column: busy, or the error with Retry
    return (
      <AppShell surface="plain" logo={<Logomark size="md" />}>
        <div className={styles.column} aria-busy={!list.isError || undefined}>
          {list.isError && (
            <LoadError
              title="Your workspaces couldn’t be loaded"
              description="Something went wrong reading your DevBrain folder."
              onRetry={() => void list.refetch()}
              retrying={list.isFetching}
            />
          )}
        </div>
      </AppShell>
    );
  }
  return <WelcomeContent data={list.data} />;
}

function WelcomeContent({ data }: { data: Page<WorkspaceInfo> }) {
  const openFolder = useOpenFolder();
  const workspaces = byRecentlyOpened(data.items);
  const more = workspaces.length > RECENT_LIMIT || data.nextCursor !== null;
  return (
    <AppShell
      surface="plain"
      logo={<Logomark size="md" />}
      title={workspaces.length > 0 ? 'Welcome back' : 'Welcome to DevBrain'}
      description={
        workspaces.length > 0
          ? 'Pick up where you left off, or start a new workspace.'
          : 'Start a workspace for your tasks, notes and calendar, or open one you have.'
      }
      footer={
        <Button variant="ghost" size="sm" icon={Help} disabled>
          What’s a workspace?
        </Button>
      }
    >
      <div className={styles.column}>
        {workspaces.length > 0 && (
          <>
            <WorkspaceList label="Recent workspaces" aside="Created" variant="plain">
              {workspaces.slice(0, RECENT_LIMIT).map((workspace) => (
                <WorkspaceRow key={workspace.id} workspace={workspace} />
              ))}
              {more && (
                <Button
                  variant="link"
                  size="sm"
                  className={styles.more}
                  render={<Link to="/onboarding/choose_workspace" />}
                  nativeButton={false}
                >
                  All workspaces
                </Button>
              )}
            </WorkspaceList>
            <div className={styles.divider} />
          </>
        )}
        <Button
          variant="primary"
          size="lg"
          render={<Link to="/workspaces/new" />}
          nativeButton={false}
        >
          Create workspace
        </Button>
        <Button variant="ghost" size="lg" onClick={openFolder.run} disabled={openFolder.pending}>
          Open existing folder…
        </Button>
      </div>
    </AppShell>
  );
}
