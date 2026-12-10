import { describe, expect, it } from 'vitest';
import type { ExternalSourceId, IntegrationId } from '@common/ids';
import {
  AuthType,
  IntegrationStatus,
  Provider,
  SourceType,
  type Integration,
  type SourceSyncStatus,
} from '@common/types';
import {
  countsText,
  disconnectChoices,
} from '@renderer/features/integrations/components/DisconnectDialog';
import {
  accountMeta,
  accountState,
  accountsLine,
  providerHealth,
  providerOfSlug,
  signInLine,
  sourceStatus,
} from '@renderer/features/integrations/lib/providers';

// What the Integrations page says of an account and its sources, and the disconnect choices.

const NOW = new Date(2026, 10, 10, 12);
const source = {
  enabled: true,
  initialSyncCompleted: true,
  lastSyncedAt: new Date(2026, 10, 10, 11, 57),
  lastError: null,
  retryAt: null,
};
const connected = { status: IntegrationStatus.CONNECTED, authType: AuthType.API_KEY };
const status = (overrides: Partial<Parameters<typeof sourceStatus>[0]> = {}) =>
  sourceStatus({
    integration: connected,
    source,
    running: false,
    now: NOW,
    relative: () => '3m ago',
    time: () => '1:00 PM',
    ...overrides,
  });

describe('accountState and accountMeta', () => {
  it('maps core’s status to the pill', () => {
    expect(accountState({ status: IntegrationStatus.CONNECTED })).toBe('connected');
    expect(accountState({ status: IntegrationStatus.NEEDS_REAUTH })).toBe('needs-reconnect');
    expect(accountState({ status: IntegrationStatus.DISABLED })).toBe('off');
  });

  it('says how the account signs in', () => {
    const linear = { accountLabel: 'Me, Acme', provider: Provider.LINEAR };
    expect(accountMeta({ ...linear, authType: AuthType.API_KEY })).toEqual({
      account: 'Me, Acme',
      how: 'API key',
    });
    expect(accountMeta({ ...linear, authType: AuthType.OAUTH }).how).toBe('Linear sign-in');
    expect(
      accountMeta({
        accountLabel: 'me@x.com',
        provider: Provider.GOOGLE_CALENDAR,
        authType: AuthType.OAUTH,
      }),
    ).toEqual({ account: 'me@x.com', how: 'Google sign-in' });
  });
});

describe('how a provider signs in, on its page before it is connected', () => {
  it('names the sign-in when the build has one, then the API key', () => {
    expect(signInLine(Provider.LINEAR, () => [AuthType.OAUTH, AuthType.API_KEY])).toBe(
      'Uses Linear sign-in or an API key.',
    );
    expect(signInLine(Provider.LINEAR, () => [AuthType.API_KEY])).toBe('Uses an API key.');
    expect(signInLine(Provider.GOOGLE_CALENDAR, () => [AuthType.OAUTH])).toBe(
      'Uses Google sign-in.',
    );
  });
});

describe('a provider on the index', () => {
  const at = (minutesAgo: number) => new Date(NOW.getTime() - minutesAgo * 60_000);
  const account = (extra: Partial<Integration> = {}): Integration => ({
    id: 'int_a' as IntegrationId,
    provider: Provider.LINEAR,
    authType: AuthType.API_KEY,
    accountLabel: 'Acme',
    status: IntegrationStatus.CONNECTED,
    sources: [{ id: 'src_a' as ExternalSourceId, sourceType: SourceType.TASKS, ...source }],
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  });
  const health = (accounts: Integration[], statuses: SourceSyncStatus[] = []) =>
    providerHealth({
      accounts,
      statuses,
      now: NOW,
      relative: (date) => `${Math.round((NOW.getTime() - date.getTime()) / 60_000)}m ago`,
      time: () => '1:00 PM',
    });

  it('says when it last synced, the newest of its accounts', () => {
    const older = account({
      id: 'int_b' as IntegrationId,
      sources: [{ ...account().sources[0], id: 'src_b' as ExternalSourceId, lastSyncedAt: at(30) }],
    });
    expect(health([account(), older])).toEqual({ tone: 'ok', text: 'Synced 3m ago' });
  });

  it('puts what needs you first, with the account to fix', () => {
    const signedOut = account({ authType: AuthType.OAUTH, status: IntegrationStatus.NEEDS_REAUTH });
    expect(health([account(), signedOut])).toEqual({
      tone: 'attention',
      text: 'Signed out',
      needs: signedOut,
    });
    const key = account({ status: IntegrationStatus.NEEDS_REAUTH });
    expect(health([key]).text).toBe('Key turned down');
  });

  it('is off when every account is, and says a failed sync or a pause', () => {
    expect(health([account({ status: IntegrationStatus.DISABLED })])).toEqual({
      tone: 'off',
      text: 'Off',
    });
    const failed = account({ sources: [{ ...account().sources[0], lastError: 'boom' }] });
    expect(health([failed])).toEqual({ tone: 'attention', text: 'Couldn’t sync' });
    const paused = account({
      sources: [{ ...account().sources[0], retryAt: new Date(NOW.getTime() + 60_000) }],
    });
    expect(health([paused]).text).toBe('Paused until 1:00 PM');
  });

  it('says a sync in flight, and a first sync to come', () => {
    const running = {
      sourceId: 'src_a' as ExternalSourceId,
      integrationId: 'int_a' as IntegrationId,
      provider: Provider.LINEAR,
      sourceType: SourceType.TASKS,
      status: IntegrationStatus.CONNECTED,
      enabled: true,
      running: true,
      lastSyncedAt: null,
      lastError: null,
      retryAt: null,
    };
    expect(health([account()], [running]).text).toBe('Syncing…');
    const fresh = account({
      sources: [{ ...account().sources[0], initialSyncCompleted: false, lastSyncedAt: null }],
    });
    expect(health([fresh]).text).toBe('Waiting for the first sync');
  });

  it('says whose it is, one account or several', () => {
    expect(accountsLine([{ accountLabel: 'Acme' }])).toBe('Acme');
    expect(accountsLine([{ accountLabel: 'Acme' }, { accountLabel: 'Personal' }])).toBe(
      '2 accounts · Acme, Personal',
    );
  });

  it('names its page in the URL', () => {
    expect(providerOfSlug('google-calendar')).toBe(Provider.GOOGLE_CALENDAR);
    expect(providerOfSlug('linear')).toBe(Provider.LINEAR);
    expect(providerOfSlug('github')).toBeUndefined();
  });
});

describe('sourceStatus', () => {
  it('says when it last synced', () => {
    expect(status()).toEqual({ text: 'Synced 3m ago', tone: 'subtle' });
  });

  it('puts the account’s state first', () => {
    expect(status({ integration: { ...connected, status: IntegrationStatus.DISABLED } }).text).toBe(
      'Off, mirrored items are kept',
    );
    expect(
      status({ integration: { ...connected, status: IntegrationStatus.NEEDS_REAUTH } }),
    ).toEqual({ text: 'Paused until you update the key', tone: 'warning' });
    expect(
      status({
        integration: { status: IntegrationStatus.NEEDS_REAUTH, authType: AuthType.OAUTH },
      }).text,
    ).toBe('Paused until you reconnect');
  });

  it('then the source being off, a run, a back-off and a failure', () => {
    expect(status({ source: { ...source, enabled: false } }).text).toBe('Off');
    expect(status({ running: true }).text).toBe('Syncing…');
    expect(status({ running: true, applied: 24 }).text).toBe('Syncing… 24 so far');
    expect(status({ source: { ...source, retryAt: new Date(2026, 10, 10, 13) } })).toEqual({
      text: 'Paused until 1:00 PM',
      tone: 'warning',
    });
    expect(status({ source: { ...source, lastError: 'boom' } })).toEqual({
      text: 'Last sync failed',
      tone: 'error',
    });
    expect(status({ source: { ...source, initialSyncCompleted: false } }).text).toBe(
      'Waiting for the first sync',
    );
  });
});

describe('the disconnect choices', () => {
  it('counts in words, leaving out what is none', () => {
    expect(countsText({ tasks: 8, projects: 2, events: 0 })).toBe('8 tasks and 2 projects');
    expect(countsText({ tasks: 1, projects: 1, events: 3 })).toBe('1 task, 1 project and 3 events');
    expect(countsText({ tasks: 0, projects: 0, events: 0 })).toBeNull();
  });

  it('says what each choice does with the preview’s counts', () => {
    const choices = disconnectChoices({
      deleted: { tasks: 6, projects: 1, events: 0 },
      kept: { tasks: 2, projects: 1, events: 0 },
    });
    expect(choices.keep).toBe(
      '8 tasks and 2 projects stay in DevBrain as your own. They stop syncing and become editable.',
    );
    expect(choices.remove).toBe(
      'Deletes 6 tasks and 1 project. 2 tasks and 1 project stay as local copies because a note or task links to them.',
    );
  });
});
