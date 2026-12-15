import { PageContent, Skeleton, Stack, Page } from '@renderer/components';

/**
 * The router's fallback pending page: a page with no pending page of its own whose loaders are
 * slow. List pages never reach it (their loaders wait 100ms at most, then the page draws its own
 * loading state), and detail pages have their own (`TaskPagePending`, `NotePagePending`,
 * `ProjectPending`); docs/renderer/routing.md, "Loading".
 */
export function PagePending() {
  return (
    <Page>
      <PageContent aria-busy data-testid="page-pending">
        <Stack gap="3">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} height={20} width={row % 2 ? '60%' : '80%'} />
          ))}
        </Stack>
      </PageContent>
    </Page>
  );
}
