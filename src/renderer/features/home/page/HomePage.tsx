import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { Failed, Reload } from '@renderer/components/ui/icons';
import { Provider } from '@common/types';
import {
  Button,
  EmptyState,
  Heading,
  HomeBackdrop,
  Kbd,
  Logomark,
  PageContent,
  Skeleton,
  HomeRowSkeleton,
  HomeSection,
  Text,
  useFormat,
  Page,
} from '@renderer/components';
import { usePlatform } from '@renderer/components/lib/platform';
import { trpc } from '@renderer/ipc';
import { keyLabels } from '@renderer/keyboard/keys';
import { HomeCapture } from '../components/HomeCapture';
import { HomeSectionView } from '../components/HomeSections';
import { useHomeData } from '../hooks/use-home-data';
import { pausedProviders, summarizeHome, type SummaryPart } from '../lib/summary';
import styles from './Home.module.css';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

const PROVIDER_NAMES: Record<Provider, string> = {
  [Provider.GOOGLE_CALENDAR]: 'Google Calendar',
  [Provider.LINEAR]: 'Linear',
};

/**
 * Home (Figma 7254:8102 and its states; README, "Home"): the logomark, the greeting, the summary,
 * the capture box, the one section and the footer, in one centred column, over the light of the
 * time of day (`HomeBackdrop`). The reads change only when main reports a change; the clock
 * re-renders it each minute (the countdowns, Join, finished meetings dropping off, the light
 * moving on), and at midnight the day's reads re-key.
 */
export function HomePage() {
  // the day keys the reads; the minute only re-renders
  const today = useFormat('day').now;
  const format = useFormat('minute');
  const workspace = useQuery(trpc.workspaces.current.queryOptions()).data;
  const home = useHomeData(today, format.now);
  const summary = useMemo(
    () => home.data && summarizeHome(home.data, format, workspace?.name ?? 'your workspace'),
    [home.data, format, workspace?.name],
  );

  return (
    <Page title="Home">
      <HomeBackdrop now={format.now}>
        <PageContent layout="home">
          <div className={styles.column}>
            <header className={styles.header}>
              <Logomark size="md" className={styles.logomark} />
              {summary ? (
                <>
                  <Heading level={1} variant="greeting">
                    {summary.greeting}
                  </Heading>
                  <Text tone="muted" align="center" className={styles.summary}>
                    <Summary parts={summary.summary} />
                  </Text>
                </>
              ) : (
                // each bar in a box of its line's height, so the words land where it was
                <div aria-busy data-testid="home-loading" className={styles.pendingHeader}>
                  <div className={styles.pendingGreeting}>
                    <Skeleton height={32} width={320} />
                  </div>
                  <div className={`${styles.summary} ${styles.pendingSummary}`}>
                    <Skeleton height={14} width={420} />
                  </div>
                </div>
              )}
            </header>
            <HomeCapture firstRun={summary?.isNew ?? false} />
            <div>
              {home.isError ? (
                <EmptyState
                  icon={Failed}
                  title="Home couldn't be loaded"
                  description="Something went wrong reading this workspace."
                  action={
                    <Button size="sm" onClick={home.retry}>
                      Retry
                    </Button>
                  }
                />
              ) : summary ? (
                summary.section && <HomeSectionView section={summary.section} />
              ) : (
                // the section as it will be: its heading, then three rows on HomeRow's frame
                <HomeSection aria-hidden title={<Skeleton width={72} height={12} />}>
                  {[200, 260, 180].map((width) => (
                    <HomeRowSkeleton key={width} titleWidth={width} />
                  ))}
                </HomeSection>
              )}
            </div>
            <HomeFooter />
          </div>
        </PageContent>
      </HomeBackdrop>
    </Page>
  );
}

/** The summary sentence, with its counts and names, overdue and good news set apart. */
function Summary({ parts }: { parts: readonly SummaryPart[] }) {
  return parts.map((part, index) =>
    typeof part === 'string' ? (
      part
    ) : part.tone === 'strong' ? (
      <Text key={index} tone="strong" weight="medium">
        {part.text}
      </Text>
    ) : (
      <Text key={index} tone={part.tone}>
        {part.text}
      </Text>
    ),
  );
}

/**
 * "Press ⌘K to search.", and, only while an account needs signing in again, "Google Calendar
 * paused" with a ghost Reconnect (Add task stays the page's one primary). Reconnect goes to that
 * integration's page, or to Integrations when more than one needs you.
 */
function HomeFooter() {
  const { trpc } = useWorkspaceApi();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const navigate = useNavigate();
  const integrations = useQuery(trpc.integrations.list.queryOptions()).data;
  const paused = integrations ? pausedProviders(integrations) : [];
  const search = keyLabels('mod+k', usePlatform())[0];
  return (
    <Text size="xs" tone="muted" render={<footer />} className={styles.footer}>
      <span>
        Press <Kbd>{search}</Kbd> to search.
      </span>
      {paused.length > 0 && (
        <span>
          {paused.map((provider) => PROVIDER_NAMES[provider]).join(' and ')} paused
          <Button
            variant="ghost"
            size="sm"
            icon={Reload}
            onClick={() =>
              paused.length === 1
                ? navigate({
                    to: '/app/$workspaceId/settings/integrations/$provider',
                    params: { workspaceId, provider: paused[0] },
                  })
                : navigate({
                    to: '/app/$workspaceId/settings/integrations',
                    params: { workspaceId },
                  })
            }
          >
            Reconnect
          </Button>
        </span>
      )}
    </Text>
  );
}
