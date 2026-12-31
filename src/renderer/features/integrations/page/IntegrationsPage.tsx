import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import {
  INTEGRATION_KIND_LABELS,
  INTEGRATION_KINDS,
  AuthType,
  PLANNED_INTEGRATIONS,
  PROVIDER_INFO,
  Provider,
  type Integration,
  type IntegrationKind,
} from '@common/types';
import {
  Button,
  Inert,
  Input,
  IntegrationRow,
  SettingsGroup,
  SettingsSection,
  Skeleton,
  Status,
  Text,
  ToggleGroup,
  useFormat,
} from '@renderer/components';
import { Restore, Search } from '@renderer/components/ui/icons';
import { SettingsSectionPage } from '@renderer/features/settings/components/SettingsSectionPage';
import { useConnecting, useIntegrationFlows } from '../hooks/use-integration-flows';
import { accountsLine, PROVIDER_SLUGS, providerHealth } from '../lib/providers';
import styles from '../components/IntegrationsPage.module.css';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

type View = 'all' | 'connected';

/** A row of the index: a provider DevBrain connects, or one still to come. */
type Entry =
  | { type: 'provider'; provider: Provider; name: string; kind: IntegrationKind; blurb: string }
  | { type: 'planned'; id: string; name: string; kind: IntegrationKind; blurb: string };

/** The providers DevBrain has a tile for, among those still to come. */
const PLANNED_TILES: readonly string[] = ['github'];

const ENTRIES: readonly Entry[] = [
  ...(Object.values(Provider) as Provider[]).map((provider) => ({
    type: 'provider' as const,
    provider,
    ...PROVIDER_INFO[provider],
  })),
  ...PLANNED_INTEGRATIONS.map((planned) => ({ type: 'planned' as const, ...planned })),
];

/**
 * Integrations (`/app/$workspaceId/settings/integrations`, a section of the settings under Current
 * workspace; pages.md "Settings", Integrations): each integration once, connected or not, in
 * groups by what it brings in. A row says whose it is and how it's doing, or what it brings and
 * Connect, and opens the integration's page, where its accounts are; one that needs you carries
 * its fix (Reconnect). All / Connected and the search narrow it, on the client: there are
 * few rows. Statuses follow `integrations.changed` and `sources.changed`; nothing polls.
 */
// the section's lead, under its title
const INTEGRATIONS_LEAD =
  "Your events and issues, brought into this workspace and kept in sync. They're read-only here.";

export function IntegrationsPage() {
  const { trpc } = useWorkspaceApi();
  // read by the loader for a moment at most: until the accounts and how each provider connects
  // have arrived, the page with its rows held
  const list = useQuery(trpc.integrations.list.queryOptions());
  const providers = useQuery(trpc.integrations.providers.queryOptions());
  // a failed first read: the section's header over its error, Retry reading what failed again
  const failed = [list, providers].filter((query) => query.data === undefined && query.isError);
  if (failed.length > 0) {
    return (
      <SettingsSectionPage title="Integrations" description={INTEGRATIONS_LEAD}>
        <LoadError
          title="Your integrations couldn't be loaded"
          onRetry={() => failed.forEach((query) => void query.refetch())}
          retrying={failed.some((query) => query.isFetching)}
        />
      </SettingsSectionPage>
    );
  }
  if (list.data === undefined || providers.data === undefined) return <IntegrationsLoading />;
  return <IntegrationsIndex integrations={list.data} />;
}

function IntegrationsIndex({ integrations }: { integrations: Integration[] }) {
  const { trpc } = useWorkspaceApi();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const statuses = useQuery(trpc.sync.status.queryOptions()).data ?? [];
  const format = useFormat('minute');
  const flows = useIntegrationFlows();
  const connecting = useConnecting();
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');

  const accountsOf = (provider: Provider): Integration[] =>
    integrations.filter((integration) => integration.provider === provider);
  const connected = ENTRIES.filter(
    (entry) => entry.type === 'provider' && accountsOf(entry.provider).length > 0,
  );
  const needle = query.trim().toLowerCase();
  const shown = ENTRIES.filter(
    (entry) =>
      (view === 'all' || connected.includes(entry)) && entry.name.toLowerCase().includes(needle),
  );

  // one primary on the page: the first row that needs you (in the order drawn) has it, the rest
  // are default buttons
  let primaryTaken = false;
  const row = (entry: Entry) => {
    if (entry.type === 'planned') {
      return (
        <IntegrationRow
          key={entry.name}
          data-integration={entry.name}
          name={entry.name}
          provider={PLANNED_TILES.includes(entry.id) ? (entry.id as 'github') : undefined}
          description={entry.blurb}
          state="later"
        />
      );
    }
    const { provider } = entry;
    const accounts = accountsOf(provider);
    const link = (
      <Link
        to="/app/$workspaceId/settings/integrations/$provider"
        params={{ workspaceId, provider }}
      />
    );
    if (accounts.length === 0) {
      return (
        <IntegrationRow
          key={provider}
          data-integration={entry.name}
          name={entry.name}
          provider={PROVIDER_SLUGS[provider]}
          description={entry.blurb}
          state="available"
          action={
            <Button
              size="sm"
              // which one: the page lists several "Connect"s
              aria-label={`Connect ${entry.name}`}
              disabled={connecting}
              onClick={() => flows.connect(provider)}
            >
              Connect
            </Button>
          }
          render={link}
        />
      );
    }
    const health = providerHealth({
      accounts,
      statuses,
      now: format.now,
      relative: format.formatRelative,
      time: format.formatTime,
    });
    const needs = health.needs;
    const primary = needs != null && !primaryTaken;
    if (needs) primaryTaken = true;
    return (
      <IntegrationRow
        key={provider}
        data-integration={entry.name}
        name={entry.name}
        provider={PROVIDER_SLUGS[provider]}
        description={accountsLine(accounts)}
        status={<Status tone={health.tone}>{health.text}</Status>}
        action={
          needs && (
            <Button
              variant={primary ? 'primary' : 'default'}
              size="sm"
              icon={needs.authType === AuthType.API_KEY ? undefined : Restore}
              disabled={connecting}
              onClick={() => flows.reconnect(needs)}
            >
              {needs.authType === AuthType.API_KEY ? 'Update key…' : 'Reconnect'}
            </Button>
          )
        }
        render={link}
      />
    );
  };

  return (
    <SettingsSectionPage title="Integrations" description={INTEGRATIONS_LEAD}>
      <div className={styles.indexBar}>
        <ToggleGroup
          variant="views"
          aria-label="Show"
          value={view}
          onValueChange={(next) => setView(next as View)}
          items={[
            { value: 'all', label: 'All' },
            {
              value: 'connected',
              label: 'Connected',
              count: connected.length > 0 ? connected.length : undefined,
            },
          ]}
        />
        <div className={styles.search}>
          <Input
            icon={Search}
            aria-label="Search integrations"
            placeholder="Search integrations…"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
      </div>
      {shown.length === 0 ? (
        <Text tone="muted" render={<p className={styles.none} />}>
          {view === 'connected' && needle === ''
            ? 'Nothing connected yet. Pick an integration under All to connect it.'
            : `No integrations match "${query.trim()}".`}
        </Text>
      ) : (
        INTEGRATION_KINDS.map((kind) => {
          const rows = shown.filter((entry) => entry.kind === kind);
          if (rows.length === 0) return null;
          return (
            <SettingsSection key={kind} title={INTEGRATION_KIND_LABELS[kind]}>
              <SettingsGroup>{rows.map(row)}</SettingsGroup>
            </SettingsSection>
          );
        })
      )}
    </SettingsSectionPage>
  );
}

/**
 * The index while its accounts are read (`IntegrationsPage`'s loading state): the page itself, with what needs
 * nothing read drawn for real (the title, All and Connected, the search, each integration's group,
 * tile, name and line), and only each row's status and action held as a placeholder, so nothing
 * moves when they arrive.
 */
export function IntegrationsLoading() {
  return (
    <SettingsSectionPage title="Integrations" description={INTEGRATIONS_LEAD}>
      {/* drawn as on the page and held until it arrives: inert, not disabled, so they keep their look */}
      <Inert render={<div className={styles.indexBar} />}>
        <ToggleGroup
          variant="views"
          aria-label="Show"
          value="all"
          items={[
            { value: 'all', label: 'All' },
            { value: 'connected', label: 'Connected' },
          ]}
        />
        <div className={styles.search}>
          <Input
            icon={Search}
            aria-label="Search integrations"
            placeholder="Search integrations…"
          />
        </div>
      </Inert>
      <div aria-busy data-testid="integrations-loading" className={styles.pending}>
        {INTEGRATION_KINDS.map((kind) => {
          const rows = ENTRIES.filter((entry) => entry.kind === kind);
          if (rows.length === 0) return null;
          return (
            <SettingsSection key={kind} title={INTEGRATION_KIND_LABELS[kind]}>
              <SettingsGroup>
                {rows.map((entry) =>
                  entry.type === 'planned' ? (
                    <IntegrationRow
                      key={entry.name}
                      name={entry.name}
                      provider={
                        PLANNED_TILES.includes(entry.id) ? (entry.id as 'github') : undefined
                      }
                      description={entry.blurb}
                      state="later"
                    />
                  ) : (
                    <IntegrationRow
                      key={entry.provider}
                      name={entry.name}
                      provider={PROVIDER_SLUGS[entry.provider]}
                      description={entry.blurb}
                      state="available"
                      action={<Skeleton shape="circle" width={72} height={24} />}
                    />
                  ),
                )}
              </SettingsGroup>
            </SettingsSection>
          );
        })}
      </div>
    </SettingsSectionPage>
  );
}
