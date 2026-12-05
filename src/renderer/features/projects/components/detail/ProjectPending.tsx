import {
  NoteCardSkeleton,
  Page,
  PageContent,
  Skeleton,
  Stack,
  TaskRowSkeleton,
} from '@renderer/components';
import { projectRoute } from '../../api/route-api';
import { ProjectOverviewSkeleton } from './ProjectOverviewSkeleton';
import styles from './ProjectPage.module.css';

/**
 * A project's page while its loader is slow (the route's pending page), in the shape of what
 * loads, so nothing moves when it arrives: the three tabs, then the tab in the URL: the Overview's
 * two columns, the Tasks tab's rows, or the Notes tab's cards.
 */
export function ProjectPending() {
  const tab = projectRoute.useSearch().tab ?? 'overview';
  return (
    <Page aria-busy title="Projects" data-testid="project-pending">
      <div className={styles.tabsBar} aria-hidden>
        <div className={styles.pendingTabs}>
          {[96, 72, 72].map((width, index) => (
            <Skeleton key={index} width={width} height={28} />
          ))}
        </div>
      </div>
      {tab === 'overview' && <ProjectOverviewSkeleton />}
      {tab === 'tasks' && (
        <PageContent>
          <Stack gap="0">
            {Array.from({ length: 8 }, (_, i) => (
              <TaskRowSkeleton key={i} />
            ))}
          </Stack>
        </PageContent>
      )}
      {tab === 'notes' && (
        <PageContent>
          <div className={styles.pendingNotes}>
            {Array.from({ length: 3 }, (_, i) => (
              <NoteCardSkeleton key={i} />
            ))}
          </div>
        </PageContent>
      )}
    </Page>
  );
}
