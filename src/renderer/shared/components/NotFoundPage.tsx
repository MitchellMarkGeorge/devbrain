import { Link, useParams } from '@tanstack/react-router';
import { Button, EmptyIllustration, EmptyState, PageContent, Page } from '@renderer/components';

/** A URL in a workspace with no page behind it: a page that doesn't exist, or a deleted entity's. */
export function NotFoundPage() {
  const { workspaceId } = useParams({ strict: false });
  return (
    <Page>
      <PageContent>
        <EmptyState
          illustration={<EmptyIllustration name="broken-page" />}
          title="There’s nothing here"
          description="It may have been deleted, or the link is out of date."
          action={
            workspaceId ? (
              <Button
                size="sm"
                // Home itself, not the workspace's link: with "Reopen last page" on that goes to
                // the page the workspace was closed on, which can be this one
                render={<Link to="/app/$workspaceId/home" params={{ workspaceId }} />}
                nativeButton={false}
              >
                Go home
              </Button>
            ) : (
              <Button size="sm" render={<Link to="/" />} nativeButton={false}>
                Go to DevBrain
              </Button>
            )
          }
        />
      </PageContent>
    </Page>
  );
}
