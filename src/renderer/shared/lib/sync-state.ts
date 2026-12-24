import { IntegrationStatus, type Provider, type SourceSyncStatus } from '@common/types';
import type { SyncState } from '@renderer/components';

/**
 * What the sidebar's sync line shows, from `sync.status`: the worst of the sources' states, and
 * while all is well, how fresh what they brought in is. Each account's own last sync is on its
 * integration's page, which the line opens.
 */
export interface SyncSummary {
  state: SyncState;
  /**
   * `synced`: when the source synced longest ago last did, so everything is at least that fresh;
   * null until every source has synced once
   */
  syncedAt: Date | null;
  /** when a rate-limited provider can be asked again */
  retryAt: Date | null;
  /** `signed-out`: the one provider whose account needs signing in again; its page is opened */
  provider?: Provider;
}

/**
 * Whether an integration is set up: an account the user connected, whatever its state (every
 * integration has a source for each thing it can sync, on or off). With none, the sidebar invites
 * to "Set up sync"; with one that syncs nothing, turned off itself or with every source off, it
 * says "Sync off": what is already set up is never offered as something to set up.
 */
export function hasIntegration(sources: readonly SourceSyncStatus[]): boolean {
  return sources.length > 0;
}

/**
 * The sidebar's one sync line for every source that syncs (enabled, on a connected account or one
 * that needs reconnecting), or null when none does (the sidebar then says "Sync off" or "Set up
 * sync", from `hasIntegration`). Worst first: offline, a run in flight, a failure, an
 * account signed out (amber, as Integrations draws it: Reconnect, not Retry, is the way out), a
 * provider's back-off, then synced, with when (`syncedAt`).
 */
export function summarizeSync(
  sources: readonly SourceSyncStatus[],
  online: boolean,
  now: Date,
): SyncSummary | null {
  const syncing = sources.filter(
    (source) => source.enabled && source.status === IntegrationStatus.CONNECTED,
  );
  // an account that needs reconnecting syncs nothing until it is
  const attention = sources.filter(
    (source) => source.enabled && source.status === IntegrationStatus.NEEDS_REAUTH,
  );
  if (syncing.length === 0 && attention.length === 0) return null;
  const waits = syncing.flatMap((source) =>
    source.retryAt && new Date(source.retryAt) > now ? [new Date(source.retryAt)] : [],
  );
  const retryAt = waits.length > 0 ? new Date(Math.max(...waits.map((t) => t.getTime()))) : null;
  const summary = (state: SyncState): SyncSummary => ({ state, retryAt, syncedAt: null });
  if (!online) return summary('offline');
  if (syncing.some((source) => source.running)) return summary('syncing');
  if (syncing.some((source) => source.lastError && !source.retryAt)) return summary('error');
  if (attention.length > 0) {
    // one provider's page when only one is signed out, as Home's Reconnect does; else the index
    const providers = new Set(attention.map((source) => source.provider));
    const [provider] = providers;
    return providers.size === 1 ? { ...summary('signed-out'), provider } : summary('signed-out');
  }
  if (retryAt) return summary('rate-limited');
  // the least fresh source: the line never claims more than is true of all of them
  const synced = syncing.flatMap((source) =>
    source.lastSyncedAt ? [new Date(source.lastSyncedAt).getTime()] : [],
  );
  const syncedAt = synced.length === syncing.length ? new Date(Math.min(...synced)) : null;
  return { ...summary('synced'), syncedAt };
}
