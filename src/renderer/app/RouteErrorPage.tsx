import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Warning } from '@renderer/components/ui/icons';
import { Button, EmptyState, PageContent, Page } from '@renderer/components';
import { errorCause } from '@renderer/shared/lib/mutation-errors';

/**
 * The safety net for a bug: a page whose render threw, in the shell, with what went wrong and
 * Retry. A read that fails is never sent here: each page shows that itself, where what failed would
 * have drawn (`LoadError`; docs/renderer/routing.md, "Errors"), and loaders never fail (`loadPage`).
 */
export function RouteErrorPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  // never the thrown error's own message: no one wrote it for the user
  const message = errorCause(error);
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
