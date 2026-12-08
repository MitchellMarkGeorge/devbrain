import {
  AuthType,
  IntegrationStatus,
  Provider,
  SourceType,
  type ExternalSource,
  type Integration,
} from '@common/types';
import type { AccountState, IntegrationProvider } from '@renderer/components';

// The providers the Connect menu offers, and the words the page uses for an account and its
// sources. How each can sign in comes from main (`integrations.providers`), as it depends on the
// build.

export interface ProviderEntry {
  /** the tile and name the components draw */
  tile: IntegrationProvider;
  name: string;
  /** who signs the account in, as the page says it: "Google rejected the saved sign-in" */
  vendor: string;
  /** what it brings, in the Connect menu: "Tasks"; how it signs in is added (`menuLine`) */
  what: string;
  /** what it brings, longer, on the empty page; how it signs in is added (`providerDescription`) */
  brings: string;
  /** null for a provider coming later */
  provider: Provider | null;
}

export const PROVIDERS: readonly ProviderEntry[] = [
  {
    tile: 'linear',
    name: 'Linear',
    vendor: 'Linear',
    what: 'Tasks',
    brings: 'Issues assigned to you, with their projects.',
    provider: Provider.LINEAR,
  },
  {
    tile: 'google-calendar',
    name: 'Google Calendar',
    vendor: 'Google',
    what: 'Events',
    brings: 'Events from the calendars you choose.',
    provider: Provider.GOOGLE_CALENDAR,
  },
  {
    tile: 'github',
    name: 'GitHub',
    vendor: 'GitHub',
    what: 'Pull requests',
    brings: 'Pull requests and branches for linked tasks',
    provider: null,
  },
];

export function providerEntry(provider: Provider): ProviderEntry {
  return PROVIDERS.find((entry) => entry.provider === provider) ?? PROVIDERS[0];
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

/** The Connect menu's line: "Tasks, with Linear sign-in", "Tasks, with an API key". */
export function menuLine(entry: ProviderEntry, methods: AuthMethods): string {
  if (!entry.provider) return entry.what;
  const how = canSignIn(methods, entry.provider) ? signInName(entry.provider) : 'an API key';
  return `${entry.what}, with ${how}`;
}

/** The empty page's line: "Issues assigned to you, with their projects. Uses Linear sign-in." */
export function providerDescription(entry: ProviderEntry, methods: AuthMethods): string {
  if (!entry.provider) return entry.brings;
  const all = methods(entry.provider);
  const ways = [
    ...(all.includes(AuthType.OAUTH) ? [signInName(entry.provider)] : []),
    ...(all.includes(AuthType.API_KEY) ? ['an API key'] : []),
  ];
  return ways.length > 0 ? `${entry.brings} Uses ${ways.join(' or ')}.` : entry.brings;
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
