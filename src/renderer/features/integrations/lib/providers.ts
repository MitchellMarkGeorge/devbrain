import {
  AuthType,
  IntegrationStatus,
  PROVIDER_INFO,
  Provider,
  SourceType,
  type ExternalSource,
  type Integration,
  type SourceSyncStatus,
} from '@common/types';
import type { AccountState, IntegrationProvider } from '@renderer/components';

// The words the integrations pages use for a provider, an account and its sources. A provider's
// name, kind and what it brings are `PROVIDER_INFO` (src/common); how each can sign in comes from
// main (`integrations.providers`), as it depends on the build.

export interface ProviderEntry {
  /** the tile the components draw, and the provider's page in the URL (`PROVIDER_SLUGS`) */
  tile: IntegrationProvider;
  name: string;
  /** who signs the account in, as the page says it: "Google rejected the saved sign-in" */
  vendor: string;
  provider: Provider;
}

export function providerEntry(provider: Provider): ProviderEntry {
  const { name, vendor } = PROVIDER_INFO[provider];
  return { tile: PROVIDER_SLUGS[provider], name, vendor, provider };
}

/** "Linear sign-in", "Google sign-in" */
export function signInName(provider: Provider): string {
  return `${providerEntry(provider).vendor} sign-in`;
}

/**
 * How each provider can be connected in this build (`integrations.providers`), most recommended
 * first: Linear offers its sign-in only when the build has its OAuth client.
 */
export type AuthMethods = (provider: Provider) => readonly AuthType[];

export function canSignIn(methods: AuthMethods, provider: Provider): boolean {
  return methods(provider).includes(AuthType.OAUTH);
}

/** How a provider can be connected in this build: "Uses Linear sign-in or an API key." */
export function signInLine(provider: Provider, methods: AuthMethods): string {
  const all = methods(provider);
  const ways = [
    ...(all.includes(AuthType.OAUTH) ? [signInName(provider)] : []),
    ...(all.includes(AuthType.API_KEY) ? ['an API key'] : []),
  ];
  return ways.length > 0 ? `Uses ${ways.join(' or ')}.` : '';
}

/** An account's state pill. */
export function accountState(integration: Pick<Integration, 'status'>): AccountState {
  switch (integration.status) {
    case IntegrationStatus.CONNECTED:
      return 'connected';
    case IntegrationStatus.NEEDS_REAUTH:
      return 'needs-reconnect';
    case IntegrationStatus.DISABLED:
      return 'off';
  }
}

/**
 * Who and how: the account ("Mitchell George, Acme"), under the name, and how it signs in ("API
 * key"), which the card shows as a pill beside its state.
 */
export function accountMeta(
  integration: Pick<Integration, 'accountLabel' | 'authType' | 'provider'>,
): {
  account: string;
  how: string;
} {
  const how =
    integration.authType === AuthType.API_KEY ? 'API key' : signInName(integration.provider);
  return { account: integration.accountLabel, how };
}

export const SOURCE_TITLES: Record<SourceType, string> = {
  [SourceType.TASKS]: 'Tasks',
  [SourceType.EVENTS]: 'Events',
  [SourceType.VERSION_CONTROL]: 'Pull requests',
};

export const SOURCE_DESCRIPTIONS: Record<SourceType, string> = {
  [SourceType.TASKS]: 'Issues assigned to you, with their projects',
  [SourceType.EVENTS]: 'Events from the calendars you choose',
  [SourceType.VERSION_CONTROL]: 'Pull requests and branches for linked tasks',
};

/** What a source's status says, and in which tone. */
export interface SourceStatus {
  text: string;
  tone: 'subtle' | 'warning' | 'error';
}

export interface SourceStatusInput {
  integration: Pick<Integration, 'status' | 'authType'>;
  source: Pick<
    ExternalSource,
    'enabled' | 'initialSyncCompleted' | 'lastSyncedAt' | 'lastError' | 'retryAt'
  >;
  /** a run is in flight (sync.status) */
  running: boolean;
  /** items the run in flight has applied so far (sync.progress), if any arrived */
  applied?: number;
  now: Date;
  /** "3 min ago", from the page's format */
  relative: (date: Date) => string;
  /** "10:30 AM" */
  time: (date: Date) => string;
}

/**
 * A source's status text, worst first: the account off or needing a reconnect, the source off, a
 * run in flight, a provider's back-off, a failed run, then when it last synced.
 */
export function sourceStatus({
  integration,
  source,
  running,
  applied,
  now,
  relative,
  time,
}: SourceStatusInput): SourceStatus {
  if (integration.status === IntegrationStatus.DISABLED) {
    return { text: 'Off, mirrored items are kept', tone: 'subtle' };
  }
  if (integration.status === IntegrationStatus.NEEDS_REAUTH) {
    return {
      text:
        integration.authType === AuthType.API_KEY
          ? 'Paused until you update the key'
          : 'Paused until you reconnect',
      tone: 'warning',
    };
  }
  if (!source.enabled) return { text: 'Off', tone: 'subtle' };
  if (running) {
    return {
      text: applied ? `Syncing… ${applied} so far` : 'Syncing…',
      tone: 'subtle',
    };
  }
  if (source.retryAt && new Date(source.retryAt) > now) {
    return { text: `Paused until ${time(new Date(source.retryAt))}`, tone: 'warning' };
  }
  if (source.lastError) return { text: 'Last sync failed', tone: 'error' };
  if (!source.initialSyncCompleted || !source.lastSyncedAt) {
    return { text: 'Waiting for the first sync', tone: 'subtle' };
  }
  const ago = relative(new Date(source.lastSyncedAt));
  return { text: `Synced ${ago.charAt(0).toLowerCase()}${ago.slice(1)}`, tone: 'subtle' };
}

/* ---------- the index: a row per provider, and the URL of its page ---------- */

/** The providers DevBrain connects, in the URL of their page: `/settings/integrations/linear`. */
export const PROVIDER_SLUGS: Record<Provider, IntegrationProvider> = {
  [Provider.LINEAR]: 'linear',
  [Provider.GOOGLE_CALENDAR]: 'google-calendar',
};

/** The provider a page's URL names, or undefined for one DevBrain doesn't connect. */
export function providerOfSlug(slug: string): Provider | undefined {
  return (Object.keys(PROVIDER_SLUGS) as Provider[]).find((p) => PROVIDER_SLUGS[p] === slug);
}

/** How a provider's accounts are doing, at its row's end: a `Status`'s tone and words. */
export interface ProviderHealth {
  tone: 'ok' | 'attention' | 'off';
  text: string;
  /** the account that needs you, whose fix the row carries (Reconnect, Update key…) */
  needs?: Integration;
}

export interface ProviderHealthInput {
  /** the provider's connected accounts, at least one */
  accounts: readonly Integration[];
  /** every source's sync state (sync.status) */
  statuses: readonly SourceSyncStatus[];
  now: Date;
  /** "3 min ago", from the page's format */
  relative: (date: Date) => string;
  /** "10:30 AM" */
  time: (date: Date) => string;
}

/**
 * How a provider is doing, worst first: an account signed out or its key turned down (with that
 * account, whose fix the row carries), every account off, a sync running, a sync that failed or a
 * provider's back-off, then when it last synced. Only what needs you is `attention`.
 */
export function providerHealth({
  accounts,
  statuses,
  now,
  relative,
  time,
}: ProviderHealthInput): ProviderHealth {
  const needs = accounts.find((a) => a.status === IntegrationStatus.NEEDS_REAUTH);
  if (needs) {
    return {
      tone: 'attention',
      text: needs.authType === AuthType.API_KEY ? 'Key turned down' : 'Signed out',
      needs,
    };
  }
  const on = accounts.filter((a) => a.status !== IntegrationStatus.DISABLED);
  if (on.length === 0) return { tone: 'off', text: 'Off' };
  const sources = on.flatMap((a) => a.sources).filter((s) => s.enabled);
  if (sources.length === 0) return { tone: 'off', text: 'Off' };
  const ids = new Set<string>(sources.map((s) => s.id));
  if (statuses.some((s) => s.running && ids.has(s.sourceId))) {
    return { tone: 'ok', text: 'Syncing…' };
  }
  const retry = sources
    .map((s) => (s.retryAt ? new Date(s.retryAt) : null))
    .filter((d): d is Date => d !== null && d > now)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (retry) return { tone: 'attention', text: `Paused until ${time(retry)}` };
  if (sources.some((s) => s.lastError)) return { tone: 'attention', text: 'Couldn’t sync' };
  const last = sources
    .map((s) => (s.lastSyncedAt ? new Date(s.lastSyncedAt) : null))
    .filter((d): d is Date => d !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (!last) return { tone: 'ok', text: 'Waiting for the first sync' };
  const ago = relative(last);
  return { tone: 'ok', text: `Synced ${ago.charAt(0).toLowerCase()}${ago.slice(1)}` };
}

/** Whose it is, under the name: the account ("me@acme.com"), or "2 accounts · Acme, Personal". */
export function accountsLine(accounts: readonly Pick<Integration, 'accountLabel'>[]): string {
  if (accounts.length === 1) return accounts[0].accountLabel;
  return `${accounts.length} accounts · ${accounts.map((a) => a.accountLabel).join(', ')}`;
}
