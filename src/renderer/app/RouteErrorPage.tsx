import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Warning } from '@renderer/components/ui/icons';
import { Button, EmptyState, PageContent, Page } from '@renderer/components';
import { ipcErrorOf } from '@renderer/shared/lib/workspace/errors';

/**
 * The safety net for a bug: a page whose render threw, in the shell, with what went wrong and
 * Retry. A read that fails is never sent here: each page shows that itself, where what failed would
 * have drawn (`LoadError`; docs/renderer/routing.md, "Errors"), and loaders never fail (`loadPage`).
 */
export function RouteErrorPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const message = ipcErrorOf(error)?.message ?? 'Something went wrong.';
  return (
    <Page>
      <PageContent>
        <EmptyState
          icon={Warning}
          title="This page couldn't be loaded"
          description={message}
          action={
            <Button
              size="sm"
              onClick={() => {
                reset();
                router.invalidate();
              }}
            >
              Retry
            </Button>
          }
        />
      </PageContent>
    </Page>
  );
}
