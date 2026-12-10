import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { PROVIDER_INFO, Provider } from '@common/types';
import { Button, Heading, ProviderTile } from '@renderer/components';
import { Add, ChevronLeft } from '@renderer/components/ui/icons';
import { trpc } from '@renderer/ipc';
import { SettingsSectionPage } from '@renderer/features/settings/components/SettingsSectionPage';
import { IntegrationAccount } from '../components/IntegrationAccount';
import { useSyncProgress } from '../hooks/use-sync-progress';
import { useConnecting, useIntegrationFlows } from '../hooks/use-integration-flows';
import { useAuthMethods } from '../hooks/use-auth-methods';
import { PROVIDER_SLUGS, signInLine } from '../lib/providers';
import styles from '../components/IntegrationsPage.module.css';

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
 * An integration's page (`/app/$workspaceId/settings/integrations/$provider`): back to the index,
 * the provider, then its accounts, each with its sources, and connecting another. Statuses follow
 * `integrations.changed`, `sources.changed` and `sync.progress`; nothing polls.
 */
export function ProviderPage() {
  const { provider } = route.useParams();
  const integrations = useSuspenseQuery(trpc.integrations.list.queryOptions()).data;
  const accounts = integrations.filter((integration) => integration.provider === provider);
  const statuses = useQuery(trpc.sync.status.queryOptions()).data ?? [];
  const calendars = useQuery({
    ...trpc.calendars.list.queryOptions(),
    enabled: provider === Provider.GOOGLE_CALENDAR && accounts.length > 0,
  }).data;
  const progress = useSyncProgress(statuses);
  const flows = useIntegrationFlows();
  const connecting = useConnecting();
  const methods = useAuthMethods();
  const { name } = PROVIDER_INFO[provider];

  return (
    <SettingsSectionPage title={name} header={<ProviderHeader provider={provider} />}>
      {accounts.map((integration) => (
        <IntegrationAccount
          key={integration.id}
          integration={integration}
          statuses={statuses}
          progress={progress}
          calendars={calendars ?? []}
          flows={flows}
          locked={connecting}
        />
      ))}
      <div className={styles.connectRow}>
        <Button
          aria-label={accounts.length === 0 ? `Connect ${name}` : undefined}
          variant={accounts.length === 0 ? 'primary' : 'default'}
          icon={Add}
          disabled={connecting}
          onClick={() => flows.connect(provider)}
        >
          {accounts.length === 0 ? `Connect ${name}` : 'Add another account'}
        </Button>
        {accounts.length === 0 && (
          <span className={styles.footnote}>{signInLine(provider, methods)}</span>
        )}
      </div>
      {accounts.length > 0 && (
        <p className={styles.footnote}>
          Turning an account off pauses all of its sources; turning it back on picks up where it
          left off. Mirrored items stay as they are until you disconnect.
        </p>
      )}
    </SettingsSectionPage>
  );
}
