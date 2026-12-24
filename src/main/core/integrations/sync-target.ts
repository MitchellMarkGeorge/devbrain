import { ExternalSourceId, IntegrationId } from '@common/ids';
import { externalSources, integrations } from '@main/db/schema/integrations';
import { eq } from 'drizzle-orm';
import { IntegrationStatus, Provider, SourceType } from '@common/types';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';

// A source as a provider call sees it: its stored sync state and its integration's, and why it may
// not be called now. IntegrationService's gate (getSourceProvider) and the sync engine both read it.

// why a run, or any other call for a source, did nothing
export enum SyncSkipReason {
  SOURCE_DISABLED = 'source_disabled',
  INTEGRATION_DISABLED = 'integration_disabled',
  NEEDS_REAUTH = 'needs_reauth',
  // the provider's retry time from a rate-limited run has not passed
  RATE_LIMITED = 'rate_limited',
  ALREADY_RUNNING = 'already_running',
  // reconcile waits for the first full pass, which brings in everything the snapshot would
  INITIAL_SYNC_PENDING = 'initial_sync_pending',
  // the source's type has no sync yet, or its provider does not serve it
  UNSUPPORTED = 'unsupported',
}

// What the sync engine needs to start a run: the source's stored state and its integration's.
// The cursor is the raw JSON; the engine validates it with the syncer's schema.
export interface SyncTarget {
  integrationId: IntegrationId;
  provider: Provider;
  status: IntegrationStatus;
  sourceType: SourceType;
  enabled: boolean;
  cursor: unknown;
  initialSyncCompletedAt: Date | null;
  retryAt: Date | null;
  // failed runs in a row; the scheduler backs off by it
  consecutiveFailures: number;
}

// Why nothing may ask the provider for a source now, or null when it may: the source or its
// integration is off, the integration needs re-authentication, or the provider's retry time from a
// rate-limited run has not passed. A run is skipped for it, and so is any other call for the
// source, such as a reattach.
export function syncSkipReason(target: SyncTarget, now: Date): SyncSkipReason | null {
  if (target.status === IntegrationStatus.NEEDS_REAUTH) return SyncSkipReason.NEEDS_REAUTH;
  if (target.status === IntegrationStatus.DISABLED) return SyncSkipReason.INTEGRATION_DISABLED;
  if (!target.enabled) return SyncSkipReason.SOURCE_DISABLED;
  if (target.retryAt && target.retryAt.getTime() > now.getTime()) {
    return SyncSkipReason.RATE_LIMITED;
  }
  return null;
}

/**
 * A source's stored sync state and its integration's, read in one query. SyncStateManager and
 * IntegrationService's gate (getSourceProvider) both read it. Throws NotFoundError for an unknown source.
 */
export function readSyncTarget(db: Db, sourceId: ExternalSourceId): SyncTarget {
  const row = db
    .select({
      integrationId: externalSources.integrationId,
      provider: integrations.provider,
      status: integrations.status,
      sourceType: externalSources.sourceType,
      enabled: externalSources.enabled,
      cursor: externalSources.cursor,
      initialSyncCompletedAt: externalSources.initialSyncCompletedAt,
      retryAt: externalSources.retryAt,
      consecutiveFailures: externalSources.consecutiveFailures,
    })
    .from(externalSources)
    .innerJoin(integrations, eq(integrations.id, externalSources.integrationId))
    .where(eq(externalSources.id, sourceId))
    .get();
  if (!row) throw new NotFoundError(sourceId);
  return row;
}
