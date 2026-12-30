import type { ExternalSourceId, IntegrationId } from '@common/ids';
import {
  type DisconnectResult,
  type ExternalSource,
  type Integration,
  IntegrationStatus,
} from '@common/types';
import { externalSources, integrations } from '@main/db/schema/integrations';
import { and, eq, inArray } from 'drizzle-orm';
import { removeMentionItems } from '../mentions';
import type { WorkspaceScope } from '../scope';
import { removeFromIndex } from '../search';
import {
  IntegrationBusyError,
  IntegrationDisabledError,
  NotFoundError,
  UnsupportedByProviderError,
} from '../shared/errors';
import { isReconnecting } from './connect';
import { canDecrypt, clearCredentials, prepareRevoke, sendRevoke } from './credentials';
import { applyDisconnect, countPlan, planDisconnect } from './disconnect';
import { getProvider } from './providers/registry';
import { getIntegration, toSource } from './queries';
import type { DisconnectOptions, EnableOptions } from './types';

// Switching integrations and their sources on and off, and disconnecting. Connecting and
// reconnecting are in connect.ts.

// what changing an integration's status works with
type StatusWrite = Pick<WorkspaceScope, 'db' | 'changes'>;

// what a switch works with: `jobs` says whether the integration is being reconnected
type SwitchWrite = Pick<WorkspaceScope, 'db' | 'changes' | 'jobs'>;

/**
 * Disabling switches the integration and all of its sources off, so a disabled integration never
 * has a source that looks on. Enabling a disabled one reconnects it and switches its sources back
 * on: those in `options.enableSources`, or all of them by default. Sources resume from their cursors.
 *
 * One in needs_reauth can be disabled. Enabling it while it needs re-authentication changes
 * nothing: only a reconnect clears that.
 *
 * Throws IntegrationBusyError while the integration is being reconnected, as the reconnect writes
 * the status when it ends.
 */
export function setIntegrationEnabled(
  ws: SwitchWrite,
  id: IntegrationId,
  enabled: boolean,
  options: EnableOptions = {},
): Integration {
  const row = ws.db
    .select({ status: integrations.status, provider: integrations.provider })
    .from(integrations)
    .where(eq(integrations.id, id))
    .get();
  if (!row) throw new NotFoundError(id);
  if (isReconnecting(ws, id)) throw new IntegrationBusyError(id);

  const sources = ws.db
    .select({ id: externalSources.id, sourceType: externalSources.sourceType })
    .from(externalSources)
    .where(eq(externalSources.integrationId, id))
    .all();
  const enable = options.enableSources ?? sources.map((source) => source.sourceType);
  const unknown = enable.filter((type) => !sources.some((source) => source.sourceType === type));
  if (unknown.length > 0) {
    throw new UnsupportedByProviderError(row.provider, `${id} has no ${unknown.join(', ')} source`);
  }

  if (enabled && row.status !== IntegrationStatus.DISABLED) return getIntegration(ws.db, id);
  if (!enabled && row.status === IntegrationStatus.DISABLED) return getIntegration(ws.db, id);

  const status = enabled ? IntegrationStatus.CONNECTED : IntegrationStatus.DISABLED;
  const toggled = ws.db.transaction((tx) => {
    tx.update(integrations).set({ status }).where(eq(integrations.id, id)).run();
    const ids = enabled
      ? sources.filter((source) => enable.includes(source.sourceType)).map((source) => source.id)
      : sources.map((source) => source.id);
    if (ids.length === 0) return [];
    return tx
      .update(externalSources)
      .set({ enabled })
      .where(and(inArray(externalSources.id, ids), eq(externalSources.enabled, !enabled)))
      .returning({ id: externalSources.id })
      .all();
  });

  ws.changes.emit({
    area: 'integration',
    type: 'status_changed',
    integrationId: id,
    status,
    previous: row.status,
  });
  for (const source of toggled) {
    ws.changes.emit({
      area: 'integration',
      type: 'source_changed',
      integrationId: id,
      sourceId: source.id,
      enabled,
    });
  }
  return getIntegration(ws.db, id);
}

/**
 * Switches one source on or off. A source of a disabled integration can't be switched on: enable
 * the integration, which can switch on just this source through its `enableSources` option.
 * Throws IntegrationBusyError while the integration is being reconnected.
 */
export function setSourceEnabled(
  ws: SwitchWrite,
  sourceId: ExternalSourceId,
  enabled: boolean,
): ExternalSource {
  const row = ws.db.select().from(externalSources).where(eq(externalSources.id, sourceId)).get();
  if (!row) throw new NotFoundError(sourceId);
  if (isReconnecting(ws, row.integrationId)) throw new IntegrationBusyError(row.integrationId);

  if (row.enabled === enabled) return toSource(row);
  if (enabled) {
    const integration = ws.db
      .select({ status: integrations.status })
      .from(integrations)
      .where(eq(integrations.id, row.integrationId))
      .get();
    if (integration?.status === IntegrationStatus.DISABLED) {
      throw new IntegrationDisabledError(row.integrationId);
    }
  }

  const [updated] = ws.db
    .update(externalSources)
    .set({ enabled })
    .where(eq(externalSources.id, sourceId))
    .returning()
    .all();
  ws.changes.emit({
    area: 'integration',
    type: 'source_changed',
    integrationId: row.integrationId,
    sourceId,
    enabled,
  });
  return toSource(updated);
}

/**
 * Moves a connected integration to needs_reauth after its credentials were rejected. Its sources
 * keep their flags and cursors; they stop syncing until a reconnect. A disabled integration stays
 * disabled.
 */
export function markNeedsReauth(ws: StatusWrite, id: IntegrationId): void {
  const result = ws.db
    .update(integrations)
    .set({ status: IntegrationStatus.NEEDS_REAUTH })
    .where(and(eq(integrations.id, id), eq(integrations.status, IntegrationStatus.CONNECTED)))
    .run();
  if (result.changes === 0) return;
  ws.changes.emit({
    area: 'integration',
    type: 'status_changed',
    integrationId: id,
    status: IntegrationStatus.NEEDS_REAUTH,
    previous: IntegrationStatus.CONNECTED,
  });
}

/**
 * Moves every connected integration whose credentials can't be decrypted here to needs_reauth,
 * as a sync run would on its first try. Run when a workspace arrives from another computer
 * (WorkspaceService.import): safeStorage's key stays in the other computer's keychain, so its
 * integrations show as needing sign-in from the start rather than after a failed sync. Returns
 * the ids it moved.
 */
export async function markUnreadableNeedsReauth(
  ws: StatusWrite & Pick<WorkspaceScope, 'integrations'>,
): Promise<IntegrationId[]> {
  const connected = ws.db
    .select({ id: integrations.id })
    .from(integrations)
    .where(eq(integrations.status, IntegrationStatus.CONNECTED))
    .all();
  const moved: IntegrationId[] = [];
  for (const { id } of connected) {
    if (await canDecrypt(ws, id)) continue;
    markNeedsReauth(ws, id);
    moved.push(id);
  }
  return moved;
}

/**
 * Disconnects an integration and deletes it.
 *
 * 1. Read the credentials for revoking (see prepareRevoke), before the transaction deletes them.
 * 2. In one transaction: delete or detach the mirrored items (see planDisconnect and
 *    applyDisconnect), clear the credentials and delete the integration. The cascade deletes the
 *    sources and nulls `sourceId` on the surviving links and calendars, which keep their
 *    provider, key and URL for the badge. The deleted items leave search and mentions with their
 *    rows.
 * 3. Emit `disconnected` as the transaction's last step: the scheduler aborts the sources' runs. A
 *    run still going writes nothing after: its source is gone.
 * 4. Revoke the grant at the provider (see sendRevoke). Syncing has stopped by now, so no run
 *    can meet the revoked token. Best effort: a failure never undoes the disconnect.
 */
export async function disconnect(
  ws: Pick<WorkspaceScope, 'db' | 'changes' | 'integrations' | 'logger'>,
  id: IntegrationId,
  options: DisconnectOptions,
): Promise<DisconnectResult> {
  const { provider, sources } = getIntegration(ws.db, id);
  const sourceIds = sources.map((source) => source.id);

  // 1.
  // only a provider that connects through OAuth has a grant to revoke
  const config = getProvider(ws.integrations.providers, provider).oauth;
  const revoke = config ? await prepareRevoke(ws, id, config) : null;

  // 2. the plan is made inside the transaction, on the rows as they are when it commits
  const { plan, changed } = ws.db.transaction((tx) => {
    const plan = planDisconnect(tx, id, options);
    const changed = applyDisconnect(tx, plan);
    clearCredentials(tx, id);
    tx.delete(integrations).where(eq(integrations.id, id)).run();
    const deletedIds = [
      ...plan.deleted.taskIds,
      ...plan.deleted.projectIds,
      ...plan.deleted.eventIds,
    ];
    removeFromIndex(tx, deletedIds);
    removeMentionItems({ ...ws, db: tx }, deletedIds);
    // 3.
    ws.changes.emit({
      area: 'integration',
      type: 'disconnected',
      integrationId: id,
      sourceIds,
      deleted: plan.deleted,
      changed,
    });
    return { plan, changed };
  });

  // 4.
  const revoked = revoke ? await sendRevoke(revoke, ws.logger) : false;
  return { ...countPlan(plan), changed, revoked };
}
