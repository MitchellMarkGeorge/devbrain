import {
  EventId,
  ExternalLinkId,
  ExternalSourceId,
  IntegrationId,
  ProjectId,
  TaskId,
  generateId,
} from '@common/ids';
import {
  sqliteTable,
  text,
  integer,
  blob,
  index,
  unique,
  check,
  uniqueIndex,
  AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import { isNotNull, sql } from 'drizzle-orm';
import { AuthType, IntegrationStatus, LinkState, Provider, SourceType } from '@common/types';
import { timesamps, date, day, boolean } from './utils';
import { tasks } from './tasks';
import { projects } from './projects';
import { events } from './events';

// an authenticated connection between this workspace and one account on a provider
export const integrations = sqliteTable(
  'integrations',
  {
    id: text()
      .primaryKey()
      .$type<IntegrationId>()
      .$default(() => generateId('integration')),
    provider: text().notNull().$type<Provider>(),
    authType: text().notNull().$type<AuthType>(),
    accountId: text().notNull(), // provider's user id
    accountLabel: text().notNull(), // email or display name, shown in settings
    status: text().notNull().$type<IntegrationStatus>().default(IntegrationStatus.CONNECTED),
    // safeStorage ciphertext; never leaves the main process
    credentials: blob({ mode: 'buffer' }).notNull(),
    scopes: text(), // granted scopes, space-separated; null for API keys
    // no favoritedAt: integrations are not favouritable
    updatedAt: timesamps.updatedAt,
    createdAt: timesamps.createdAt,
  },
  (table) => [unique('uq_integrations_provider_account').on(table.provider, table.accountId)],
);

// a role (tasks, events, version control) an integration is switched on for
export const externalSources = sqliteTable(
  'external_sources',
  {
    id: text()
      .primaryKey()
      .$type<ExternalSourceId>()
      .$default(() => generateId('externalSource')),
    integrationId: text()
      .notNull()
      .$type<IntegrationId>()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    sourceType: text().notNull().$type<SourceType>(),
    enabled: boolean().notNull().default(true),
    // JSON, validated with core/integrations/schema on read
    config: text({ mode: 'json' }).notNull().$type<unknown>().default({}),
    // JSON, opaque to the engine; null until the first page is committed
    cursor: text({ mode: 'json' }).$type<unknown>(),
    initialSyncCompletedAt: date(), // null until the first full pass finishes
    lastSyncedAt: date(),
    lastReconciledAt: date(),
    lastError: text(), // null when the last run succeeded
    consecutiveFailures: integer().notNull().default(0), // drives backoff
    // set after a rate-limited run: the provider's stated retry time, before which nothing is sent
    retryAt: date(),
  },
  (table) => [
    unique('uq_external_sources_integration_type').on(table.integrationId, table.sourceType),
  ],
);

// maps a local task, project or event to the remote item it mirrors
export const externalLinks = sqliteTable(
  'external_links',
  {
    id: text()
      .primaryKey()
      .$type<ExternalLinkId>()
      .$default(() => generateId('externalLink')),
    // set null so detached copies survive a disconnect
    sourceId: text()
      .$type<ExternalSourceId>()
      .references(() => externalSources.id, { onDelete: 'set null' }),
    provider: text().notNull().$type<Provider>(), // kept on the row so the badge survives a disconnect
    // exactly one is set (see the check below); the link goes with its entity
    taskId: text()
      .unique()
      .$type<TaskId>()
      .references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    projectId: text()
      .unique()
      .$type<ProjectId>()
      .references((): AnySQLiteColumn => projects.id, { onDelete: 'cascade' }),
    eventId: text()
      .unique()
      .$type<EventId>()
      .references((): AnySQLiteColumn => events.id, { onDelete: 'cascade' }),
    externalId: text().notNull(), // provider's stable id
    externalKey: text(), // human identifier, such as ENG-123
    externalUrl: text().notNull(),
    externalUpdatedAt: date().notNull(), // used to skip unchanged items
    state: text().notNull().$type<LinkState>().default(LinkState.SYNCED),
    // JSON, validated with core/integrations/schema on read. A task link may also hold
    // keptByDisconnect, outside its schema (KEPT_BY_DISCONNECT there says where it is cleared)
    metadata: text({ mode: 'json' }).notNull().$type<unknown>().default({}),
    // when sync last wrote or saw the item, whether or not it changed. A calendar's full pass
    // removes the synced events it leaves older than its start (SyncWriter.sweepCalendar), so every
    // write of an item a provider listed must move it
    lastSyncedAt: date().notNull(),
    removedAt: date(),
    // a closed issue past the settle age: still mirrored, no longer checked by reconcile
    settledAt: date(),
  },
  (table) => [
    // a null sourceId (after a disconnect) never collides, so detached copies can pile up freely
    unique('uq_external_links_source_external_id').on(table.sourceId, table.externalId),
    // the reconcile pass: watched links of one source
    index('idx_external_links_source_id_state').on(table.sourceId, table.state),

    // a link points at exactly one entity
    check(
      'one_entity',
      sql`(${table.taskId} IS NOT NULL) + (${table.projectId} IS NOT NULL) + (${table.eventId} IS NOT NULL) = 1`,
    ),
  ],
);

// Cancelled occurrences of a synced series that is not mirrored yet, e.g. one that came a
// page before it, by the series' provider id and each occurrence's original start. They move to
// event_exceptions when the series arrives.
export const externalEventExceptions = sqliteTable(
  'external_event_exceptions',
  {
    sourceId: text()
      .notNull()
      .$type<ExternalSourceId>()
      .references(() => externalSources.id, { onDelete: 'cascade' }),
    calendarId: text().notNull(), // so deselecting a calendar can drop its rows
    // the series' id at the provider (Google's recurringEventId)
    seriesExternalId: text().notNull(),
    // an InstanceStart in two columns, exactly one set, keyed as event_exceptions is
    originalStartInstant: date('original_start_at'),
    originalStartDate: day(),
  },
  (table) => [
    uniqueIndex('uq_external_event_exceptions_instant')
      .on(table.sourceId, table.seriesExternalId, table.originalStartInstant)
      .where(isNotNull(table.originalStartInstant)),
    uniqueIndex('uq_external_event_exceptions_day')
      .on(table.sourceId, table.seriesExternalId, table.originalStartDate)
      .where(isNotNull(table.originalStartDate)),
    check(
      'one_original_start',
      sql`(${table.originalStartInstant} IS NOT NULL) + (${table.originalStartDate} IS NOT NULL) = 1`,
    ),
  ],
);
