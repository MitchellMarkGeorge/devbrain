import { useQueries, useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { PROVIDER_INFO, Provider, SourceType, type Integration } from '@common/types';
import {
  Button,
  Heading,
  ProviderTile,
  SettingsGroup,
  SettingsSection,
  Skeleton,
} from '@renderer/components';
import { ChevronLeft } from '@renderer/components/ui/icons';
import { SettingsSectionPage } from '@renderer/features/settings/components/SettingsSectionPage';
import {
  AccountsSection,
  CalendarInDevBrainSection,
  CalendarsSection,
  ProviderNotices,
  SourcesSection,
} from '../components/ProviderSections';
import { useSyncProgress } from '../hooks/use-sync-progress';
import { useConnecting, useIntegrationFlows } from '../hooks/use-integration-flows';
import { PROVIDER_SLUGS } from '../lib/providers';
import styles from '../components/IntegrationsPage.module.css';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

const route = getRouteApi('/app/$workspaceId/settings/integrations/$provider');

/** "‹ Integrations" back to the index, then the provider's tile, its name and what it brings. */
function ProviderHeader({ provider }: { provider: Provider }) {
  const { workspaceId } = route.useParams();
  const { name, blurb } = PROVIDER_INFO[provider];
  return (
    <header className={styles.providerHeader}>
      <Button
        variant="ghost"
        size="sm"
        icon={ChevronLeft}
        nativeButton={false}
        className={styles.back}
        render={<Link to="/app/$workspaceId/settings/integrations" params={{ workspaceId }} />}
      >
        Integrations
      </Button>
      <div className={styles.hero}>
        <ProviderTile provider={PROVIDER_SLUGS[provider]} size={44} />
        <div className={styles.heroText}>
          <Heading level={1} variant="document">
            {name}
          </Heading>
          <p className={styles.lead}>{blurb}</p>
        </div>
      </div>
    </header>
  );
}

/**
 * An integration's page (`/app/$workspaceId/settings/integrations/$provider`; pages.md "Settings",
 * › Google Calendar and › Linear): back to the index and the provider, a notice when an account
 * needs you, its accounts with their menus, then what they bring in: Google's calendars and whether
 * the calendar shows tasks; each account's sources. Several accounts of a provider (work and
 * personal) are rows here. Statuses follow `integrations.changed`, `sources.changed` and
 * `sync.progress`; nothing polls.
 */
export function ProviderPage() {
  const { trpc } = useWorkspaceApi();
  // read by the loader for a moment at most: until the accounts and how each provider connects
  // have arrived, the page with its rows held
  const list = useQuery(trpc.integrations.list.queryOptions());
  const providers = useQuery(trpc.integrations.providers.queryOptions());
  // a failed first read: the provider's header over its error, Retry reading what failed again
  const failed = [list, providers].filter((query) => query.data === undefined && query.isError);
  if (failed.length > 0) return <ProviderLoadError failed={failed} />;
  if (list.data === undefined || providers.data === undefined) return <ProviderLoading />;
  return <ProviderAccounts integrations={list.data} />;
}

function ProviderAccounts({ integrations }: { integrations: Integration[] }) {
  const { trpc } = useWorkspaceApi();
  const { provider } = route.useParams();
  const accounts = integrations.filter((integration) => integration.provider === provider);
  const statuses = useQuery(trpc.sync.status.queryOptions()).data ?? [];
  const google = provider === Provider.GOOGLE_CALENDAR;
  const calendars =
    useQuery({ ...trpc.calendars.list.queryOptions(), enabled: google && accounts.length > 0 })
      .data ?? [];
  // the tasks a disconnect kept, for each account with tasks, which it offers to reattach
  const withTasks = accounts.filter((a) =>
    a.sources.some((s) => s.sourceType === SourceType.TASKS),
  );
  const keptCounts = useQueries({
    queries: withTasks.map((a) => trpc.integrations.keptCopies.queryOptions({ id: a.id })),
  });
  const kept = new Map(withTasks.map((a, i) => [a.id as string, keptCounts[i].data?.tasks ?? 0]));
  const progress = useSyncProgress(statuses);
  const flows = useIntegrationFlows();
  const locked = useConnecting();

  return (
    <SettingsSectionPage
      title={PROVIDER_INFO[provider].name}
      header={<ProviderHeader provider={provider} />}
    >
      <ProviderNotices accounts={accounts} kept={kept} flows={flows} locked={locked} />
      <AccountsSection
        provider={provider}
        accounts={accounts}
        statuses={statuses}
        progress={progress}
        flows={flows}
        locked={locked}
      />
      {google && <CalendarsSection accounts={accounts} calendars={calendars} />}
      <SourcesSection accounts={accounts} locked={locked} />
      {google && accounts.length > 0 && <CalendarInDevBrainSection />}
    </SettingsSectionPage>
  );
}

/**
 * A provider's page while its accounts are read (`ProviderPage`'s loading state): its header (back to the
 * index, the tile, the name and what it brings, which need nothing read), then its Accounts
 * section with an account's row held as a placeholder.
 */
export function ProviderLoading() {
  const { provider } = route.useParams();
  return (
    <SettingsSectionPage
      title={PROVIDER_INFO[provider].name}
      header={<ProviderHeader provider={provider} />}
    >
      <SettingsSection title="Accounts">
        <SettingsGroup aria-busy data-testid="provider-loading">
          <div className={styles.pendingAccount} aria-hidden>
            <Skeleton shape="circle" width={28} height={28} />
            <div className={styles.pendingAccountText}>
              <Skeleton width={160} height={12} />
              <Skeleton width={220} height={10} />
            </div>
            <Skeleton shape="circle" width={72} height={24} />
          </div>
        </SettingsGroup>
      </SettingsSection>
    </SettingsSectionPage>
  );
}

/** A provider's page whose accounts couldn't be read: its header, then the error with Retry. */
function ProviderLoadError({
  failed,
}: {
  failed: { isFetching: boolean; refetch: () => Promise<unknown> }[];
}) {
  const { provider } = route.useParams();
  return (
    <SettingsSectionPage
      title={PROVIDER_INFO[provider].name}
      header={<ProviderHeader provider={provider} />}
    >
      <LoadError
        title="Your accounts couldn't be loaded"
        onRetry={() => failed.forEach((query) => void query.refetch())}
        retrying={failed.some((query) => query.isFetching)}
      />
    </SettingsSectionPage>
  );
}
