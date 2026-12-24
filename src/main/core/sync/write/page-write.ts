import { ExternalLinkId, ExternalSourceId } from '@common/ids';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { SearchService } from '../../search/service';
import { LinkState, Provider, SyncEntityType } from '@common/types';
import { ExternalEvent, ExternalProject, ExternalTask } from '../../integrations/types';
import type { Db } from '../../shared/db';
import { NotFoundError } from '../../shared/errors';
import { StoredLink, SyncSummary } from '../types';

// One SyncWriter call: its transaction, source and tally, and the link reads every part shares.
// The parts are functions taking it, one file per kind of row (tasks.ts, projects.ts, events.ts,
// event-links.ts, calendars.ts).

export type Link = StoredLink;
// what an update writes to a link: the provider's fields, and synced again
export type LinkSet = Partial<Link>;

/**
 * One writer call's work, inside its transaction. The upsert and remove methods write rows and
 * keep count as they go; `finish` does the deferred writes and returns the summary. Every query
 * is scoped to `sourceId`.
 */
export class PageWrite {
  readonly provider: Provider;
  inserted = 0;
  updated = 0;
  removed = 0;
  readonly changed = new Set<SyncEntityType>();
  // links whose remote item is unchanged: only lastSyncedAt moves, in one update before the call
  // ends. A full pass's sweep reads lastSyncedAt to tell what the pass listed, so an unchanged item
  // must be recorded here, never skipped
  readonly touched: ExternalLinkId[] = [];

  constructor(
    readonly tx: Db,
    readonly search: SearchService,
    readonly sourceId: ExternalSourceId,
    // written to every link the call writes or touches, as lastSyncedAt
    readonly now: Date,
  ) {
    // the provider is stamped on new links, so it is read once; an unknown source fails the call
    const source = tx
      .select({ provider: integrations.provider })
      .from(externalSources)
      .innerJoin(integrations, eq(integrations.id, externalSources.integrationId))
      .where(eq(externalSources.id, sourceId))
      .get();
    if (!source) throw new NotFoundError(sourceId);
    this.provider = source.provider;
  }

  /** Ends the call: records that the unchanged items were seen, and returns the summary. */
  finish(): SyncSummary {
    this.recordTouched();
    return {
      inserted: this.inserted,
      updated: this.updated,
      removed: this.removed,
      changed: [...this.changed],
    };
  }

  // records that the unchanged items so far were seen, in one update for all of them
  recordTouched(): void {
    if (this.touched.length === 0) return;
    this.tx
      .update(externalLinks)
      .set({ lastSyncedAt: this.now })
      .where(inArray(externalLinks.id, this.touched.splice(0)))
      .run();
  }

  /**
   * This source's links for these ids, in any state, by external id. An id with none may have a
   * link a disconnect left without a source: same provider and external id, `sourceId` null. That
   * link is moved to this source and returned, so reconnecting the same account matches the copies
   * it left instead of duplicating them; its state rules as for any link (a detached task stays
   * detached until the user reattaches it, a removed item is restored, a detached project is
   * reattached).
   */
  findLinks(externalIds: string[]): Map<string, Link> {
    if (externalIds.length === 0) return new Map();
    const ids = [...new Set(externalIds)];
    const links = this.tx
      .select()
      .from(externalLinks)
      .where(and(eq(externalLinks.sourceId, this.sourceId), inArray(externalLinks.externalId, ids)))
      .all();
    const found = new Map(links.map((link) => [link.externalId, link]));

    const missing = ids.filter((id) => !found.has(id));
    if (missing.length === 0) return found;
    const orphans = this.tx
      .select()
      .from(externalLinks)
      .where(
        and(
          isNull(externalLinks.sourceId),
          eq(externalLinks.provider, this.provider),
          inArray(externalLinks.externalId, missing),
        ),
      )
      // the newest copy when more than one was left, e.g. by two accounts sharing a calendar
      .orderBy(desc(externalLinks.lastSyncedAt), asc(externalLinks.id))
      .all();
    for (const orphan of orphans) {
      if (found.has(orphan.externalId)) continue;
      const adopted = this.tx
        .update(externalLinks)
        .set({ sourceId: this.sourceId })
        .where(eq(externalLinks.id, orphan.id))
        .returning()
        .get();
      found.set(adopted.externalId, adopted);
    }
    return found;
  }

  /** the link columns taken from the provider item, written on insert and on update */
  linkFields(item: ExternalTask | ExternalProject | ExternalEvent, externalKey: string | null) {
    return {
      externalId: item.externalId,
      externalKey,
      externalUrl: item.url,
      externalUpdatedAt: item.updatedAt,
      lastSyncedAt: this.now,
    };
  }

  /** the link columns set only on insert: which source it belongs to, and synced from the start */
  newLink() {
    return { sourceId: this.sourceId, provider: this.provider, state: LinkState.SYNCED };
  }
}

/** what an update writes to a link besides its fields: synced again, and watched again */
export function resynced() {
  return { state: LinkState.SYNCED, removedAt: null, settledAt: null };
}

// "unchanged" is decided by the provider's updatedAt; an older copy (from the cursor overlap)
// never overwrites a newer one
export function isNewer(item: ExternalTask | ExternalProject | ExternalEvent, link: Link): boolean {
  return item.updatedAt.getTime() > link.externalUpdatedAt.getTime();
}

// the entity a link points at; an id shared between a task and a project would be a provider bug
export function entityId<K extends 'taskId' | 'projectId' | 'eventId'>(
  link: Link,
  key: K,
): NonNullable<Link[K]> {
  const id = link[key];
  if (!id) throw new Error(`External link ${link.id} does not point at a ${key.slice(0, -2)}`);
  return id as NonNullable<Link[K]>;
}

// keeps a statement's rows or ids under SQLite's bound-parameter limit
export const CHUNK_SIZE = 500;

export function chunks<T>(rows: T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < rows.length; start += CHUNK_SIZE) {
    result.push(rows.slice(start, start + CHUNK_SIZE));
  }
  return result;
}
