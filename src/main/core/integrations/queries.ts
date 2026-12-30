import type { IntegrationId } from '@common/ids';
import type { DisconnectCounts, ExternalSource, Integration, ProviderAuth } from '@common/types';
import { externalSources, integrations } from '@main/db/schema/integrations';
import { asc, eq, inArray } from 'drizzle-orm';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';
import { countPlan, planDisconnect } from './disconnect';

// Reads of the integrations and their sources. Credentials never appear on what these return.

// an integration as withSources reads it: its columns, before its sources are added
type IntegrationRow = Omit<Integration, 'sources'>;

// the columns of an integration that IntegrationRow names: never its credentials
const integrationColumns = {
  id: integrations.id,
  provider: integrations.provider,
  authType: integrations.authType,
  accountLabel: integrations.accountLabel,
  status: integrations.status,
  createdAt: integrations.createdAt,
  updatedAt: integrations.updatedAt,
};

// a source as stored, read by toSource: ExternalSource with the time its first sync finished
interface StoredSource extends Omit<ExternalSource, 'initialSyncCompleted'> {
  initialSyncCompletedAt: Date | null;
}

// the columns of a source that withSources reads: a StoredSource and its integration
const sourceColumns = {
  id: externalSources.id,
  integrationId: externalSources.integrationId,
  sourceType: externalSources.sourceType,
  enabled: externalSources.enabled,
  initialSyncCompletedAt: externalSources.initialSyncCompletedAt,
  lastSyncedAt: externalSources.lastSyncedAt,
  lastError: externalSources.lastError,
  retryAt: externalSources.retryAt,
};

/** Every integration in the workspace, oldest first, each with its sources. */
export function listIntegrations(db: Db): Integration[] {
  const rows = db
    .select(integrationColumns)
    .from(integrations)
    .orderBy(asc(integrations.createdAt), asc(integrations.id))
    .all();
  return withSources(db, rows);
}

/** Throws NotFoundError for an unknown id. */
export function getIntegration(db: Db, id: IntegrationId): Integration {
  const row = db.select(integrationColumns).from(integrations).where(eq(integrations.id, id)).get();
  if (!row) throw new NotFoundError(id);
  const [integration] = withSources(db, [row]);
  return integration;
}

/**
 * How each registered provider can be connected, in the registry's order: what the Connect menu
 * offers, which depends on the build (a provider's OAuth client id).
 */
export function listProviders(ws: Pick<WorkspaceScope, 'integrations'>): ProviderAuth[] {
  return [...ws.integrations.providers.values()].map((provider) => ({
    provider: provider.id,
    authMethods: [...provider.authMethods],
  }));
}

/**
 * What disconnecting with "remove synced items" would do: how many mirrored tasks, projects and
 * events would be deleted, and how many kept as local copies. Keeping everything keeps the sum.
 * Uses the same plan as disconnect, so the two agree. Throws NotFoundError for an unknown id.
 */
export function previewDisconnect(db: Db, id: IntegrationId): DisconnectCounts {
  getIntegration(db, id);
  return countPlan(planDisconnect(db, id, { keepLocalCopies: false }));
}

function withSources(db: Db, rows: IntegrationRow[]): Integration[] {
  if (rows.length === 0) return [];
  const sources = db
    .select(sourceColumns)
    .from(externalSources)
    .where(
      inArray(
        externalSources.integrationId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(externalSources.sourceType))
    .all();

  return rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    authType: row.authType,
    accountLabel: row.accountLabel,
    status: row.status,
    sources: sources.filter((source) => source.integrationId === row.id).map(toSource),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

// a source row as the API returns it
export function toSource(row: StoredSource): ExternalSource {
  return {
    id: row.id,
    sourceType: row.sourceType,
    enabled: row.enabled,
    initialSyncCompleted: row.initialSyncCompletedAt !== null,
    lastSyncedAt: row.lastSyncedAt,
    lastError: row.lastError,
    retryAt: row.retryAt,
  };
}
