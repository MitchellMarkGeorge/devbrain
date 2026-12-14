import {
  GroupHeadingSkeleton,
  Page,
  PageContent,
  PageToolbar,
  Skeleton,
  Stack,
  TaskRowSkeleton,
} from '@renderer/components';
import { projectRoute } from '../../api/route-api';
import { ProjectOverviewSkeleton } from './ProjectOverviewSkeleton';
import styles from './ProjectPage.module.css';

/**
 * A project's page while its loader is slow (the route's pending page), in the shape of what
 * loads, so nothing moves when it arrives: the tabs' row, then the tab in the URL: the Overview's
 * two columns, the Tasks tab's groups, or the Notes tab's rows.
 */
export function ProjectPending() {
  const tab = projectRoute.useSearch().tab ?? 'overview';
  return (
    <Page aria-busy title="Projects" data-testid="project-pending">
      <PageToolbar
        className={styles.tabsBar}
        aria-hidden
        start={
          <div className={styles.pendingTabs}>
            {[72, 64, 64].map((width, index) => (
              <Skeleton key={index} width={width} height={28} />
            ))}
          </div>
        }
      />
      {tab === 'overview' && <ProjectOverviewSkeleton />}
      {tab === 'tasks' && (
        <PageContent layout="list">
          <Stack gap="0">
            <GroupHeadingSkeleton labelWidth={80} />
            {Array.from({ length: 6 }, (_, i) => (
              <TaskRowSkeleton key={i} pill={false} />
            ))}
          </Stack>
        </PageContent>
      )}
      {tab === 'notes' && (
        <PageContent layout="list">
          <Stack gap="0">
            {Array.from({ length: 6 }, (_, i) => (
              <TaskRowSkeleton key={i} sourceKey={false} />
            ))}
          </Stack>
        </PageContent>
      )}
    </Page>
  );
}
