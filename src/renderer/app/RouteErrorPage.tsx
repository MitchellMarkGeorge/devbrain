import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Warning } from '@renderer/components/ui/Icon/icons';
import { Button, EmptyState, PageContent, Page } from '@renderer/components';
import { ipcErrorOf } from '@renderer/shared/lib/workspace/errors';

/** A page whose loader or render failed, in the shell: what went wrong, and Retry. */
export function RouteErrorPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const message = ipcErrorOf(error)?.message ?? 'Something went wrong.';
  return (
    <Page>
      <PageContent>
        <EmptyState
          icon={Warning}
          title="This page couldn’t be loaded"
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
