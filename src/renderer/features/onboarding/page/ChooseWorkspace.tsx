import { useEffect } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowLeft } from '@renderer/components/ui/icons';
import { Button, Logomark, AppShell, WorkspaceList } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { WorkspaceRow } from '../components/workspace-rows';
import styles from './Onboarding.module.css';
import { LoadError } from '@renderer/shared/components/LoadError';

const PAGE_SIZE = 20;

/** Every workspace, a page at a time, in the order they were created. */
export const workspacePagesOptions = () =>
  trpc.workspaces.list.infiniteQueryOptions(
    { limit: PAGE_SIZE },
    { getNextPageParam: (page) => page.nextCursor },
  );

/**
 * Choose workspace: all of them, paged, for when Welcome lists only the recent ones. Plain rows in
 * the narrow column, Show more, and Back (or Esc) to Welcome in the panel's corner.
 */
export function ChooseWorkspace() {
  const navigate = useNavigate();
  // read by the loader for a moment at most: until it arrives, an empty, busy column (or its error)
  const { data, isError, isFetching, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useInfiniteQuery(workspacePagesOptions());
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) navigate({ to: '/onboarding' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
  return (
    <AppShell
      surface="plain"
      logo={<Logomark size="md" />}
      title="Choose a workspace"
      description="Every workspace in your DevBrain folder."
      back={
        <Button
          variant="ghost"
          size="sm"
          icon={ArrowLeft}
          render={<Link to="/onboarding" />}
          nativeButton={false}
        >
          Back
        </Button>
      }
    >
      <div className={styles.column} aria-busy={(data === undefined && !isError) || undefined}>
        {data === undefined && isError && (
          <LoadError
            title="Your workspaces couldn’t be loaded"
            description="Something went wrong reading your DevBrain folder."
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        )}
        {data !== undefined && (
          <WorkspaceList label="Workspaces" aside="Created" variant="plain">
            {data.pages
              .flatMap((page) => page.items)
              .map((workspace) => (
                <WorkspaceRow key={workspace.id} workspace={workspace} />
              ))}
            {hasNextPage && (
              <Button
                variant="link"
                size="sm"
                className={styles.more}
                disabled={isFetchingNextPage}
                onClick={() => fetchNextPage()}
              >
                Show more
              </Button>
            )}
          </WorkspaceList>
        )}
      </div>
    </AppShell>
  );
}
