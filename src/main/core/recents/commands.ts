import type { RecentEntity, RecentId } from '@common/types';
import { eq, sql } from 'drizzle-orm';
import type { WorkspaceScope } from '../scope';
import { NotFoundError } from '../shared/errors';
import { STAMPED_TABLES, stampedEntityTypeOf, withEntities } from '../shared/stamped';

// Recording what the user views. Like `favoritedAt`, `viewedAt` belongs to DevBrain, never to a
// provider (sync's writes leave it alone), and stamping it leaves `updatedAt` as it was: a view is
// not an edit, and must not move the entity in the lists sorted by last update.

// what a recents command works with
export type RecentWrite = Pick<WorkspaceScope, 'db' | 'changes' | 'now'>;

/**
 * Stamps the entity's `viewedAt` with now, whichever of the four types its id names, and returns
 * it as listRecents shows it. Every call stamps, so viewing an entity again moves it back to the
 * top. Throws NotFoundError for an unknown entity.
 */
export function recordView(ws: RecentWrite, id: RecentId): RecentEntity {
  const entityType = stampedEntityTypeOf(id);
  const table = STAMPED_TABLES[entityType];
  const row = ws.db
    .update(table)
    // updatedAt is set to what it was, or its $onUpdate would stamp it with now
    .set({ viewedAt: ws.now(), updatedAt: sql`${table.updatedAt}` })
    .where(eq(table.id, id))
    .returning({ viewedAt: table.viewedAt })
    .get();
  if (!row) throw new NotFoundError(id);

  const viewedAt = row.viewedAt!;
  ws.changes.emit({ area: 'recent', type: 'viewed', entityType, id, viewedAt });
  const [recent] = withEntities(ws.db, 'viewedAt', [{ id, entityType, viewedAt }]);
  return recent;
}
