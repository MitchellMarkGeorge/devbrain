import { ExternalSourceId, IntegrationId } from '@common/ids';
import { externalSources, integrations } from '@main/db/schema/integrations';
import { eq, sql } from 'drizzle-orm';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { IntegrationStatus, Provider, SourceType } from '@common/types';
import { NotFoundError } from '../shared/errors';
import { SyncSkipReason } from './types';

// The sync state kept on external_sources: each source's cursor and how its runs went. Only a run
// (run.ts) writes it; the integrations area owns the rest of the table (which sources exist and
// whether they are on).

// What a run needs to start: the source's stored state and its integration's. The cursor is the raw
// JSON; the run validates it with the syncer's schema.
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
 * A source's stored sync state and its integration's, read in one query. The gate (sourceProvider,
 * core/integrations/gate.ts) and the scheduler both read it. Throws NotFoundError for an unknown
 * source.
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

// how a sync run ended, as recorded on its source
export type SyncOutcome =
  | { ok: true; at: Date }
  | {
      ok: false;
      error: string;
      // false for a rate limit: retryAt is the wait, so it does not also count toward backoff
      countsAsFailure: boolean;
      retryAt?: Date;
    };

/**
 * Stores a source's cursor, and when a full pass just ended, when it did. Emits nothing: a run calls
 * it in the transaction that applies the page, so the cursor commits or rolls back with it, and
 * announces the page once it has committed.
 */
export function saveCursor(
  ws: Pick<WorkspaceScope, 'db'>,
  sourceId: ExternalSourceId,
  cursor: unknown,
  options: { initialSyncCompletedAt?: Date } = {},
): void {
  const result = ws.db
    .update(externalSources)
    .set({
      cursor,
      ...(options.initialSyncCompletedAt && {
        initialSyncCompletedAt: options.initialSyncCompletedAt,
      }),
    })
    .where(eq(externalSources.id, sourceId))
    .run();
  if (result.changes === 0) throw new NotFoundError(sourceId);
}

/**
 * Records how a sync run ended, and sends `status_changed`. Success sets lastSyncedAt and clears the
 * error, the failure count and any retry time. Failure stores the error and retryAt, and counts
 * toward backoff unless `countsAsFailure` is false. A source deleted while its run was in flight is
 * ignored.
 */
export function recordSyncOutcome(
  ws: Pick<WorkspaceScope, 'db' | 'changes'>,
  sourceId: ExternalSourceId,
  outcome: SyncOutcome,
): void {
  const [row] = ws.db
    .update(externalSources)
    .set(
      outcome.ok
        ? { lastSyncedAt: outcome.at, lastError: null, consecutiveFailures: 0, retryAt: null }
        : {
            lastError: outcome.error,
            retryAt: outcome.retryAt ?? null,
            ...(outcome.countsAsFailure && {
              consecutiveFailures: sql`${externalSources.consecutiveFailures} + 1`,
            }),
          },
    )
    .where(eq(externalSources.id, sourceId))
    .returning({
      integrationId: externalSources.integrationId,
      lastSyncedAt: externalSources.lastSyncedAt,
      retryAt: externalSources.retryAt,
    })
    .all();
  if (!row) return;
  ws.changes.emit({ area: 'sync', type: 'status_changed', sourceId, ok: outcome.ok, ...row });
}

/**
 * Records that a reconcile pass finished. Called after recordSyncOutcome for the same run, which
 * already said the run ended, so this emits nothing. A source deleted while its run was in flight is
 * ignored.
 */
export function markReconciled(
  ws: Pick<WorkspaceScope, 'db'>,
  sourceId: ExternalSourceId,
  at: Date,
): void {
  ws.db
    .update(externalSources)
    .set({ lastReconciledAt: at })
    .where(eq(externalSources.id, sourceId))
    .run();
}
