import { isId, type EventId } from '@common/ids';
import { LinkState, type MentionSourceId, type MentionTargetId } from '@common/types';
import { mentions, occurrenceMentions } from '@main/db/schema/mentions';
import { eq, inArray, sql } from 'drizzle-orm';
import { hasLinkInState } from '../integrations/refs';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { changedTargets, noRows, rowsOf, type SourceRows } from './rows';

// Which items mention which, from the `devbrain://` links in notes and in task, project and event
// descriptions (src/common/entity-links.ts). Whoever saves a source's text indexes it again here,
// and whoever deletes an item removes its rows, as for search. Both are synchronous: the caller
// has the text. Only a rebuild reads note files (rebuild.ts).

// what a mention command works with
export type MentionWrite = Pick<WorkspaceScope, 'db' | 'changes'>;

/**
 * Replaces what `sourceId` mentions with the links in `markdown` (a note's content, a task's,
 * project's or event's description; null when it has none). A synced item (from Linear or Google)
 * mentions nothing: its text is the provider's. A source's links to itself are left out (an
 * event's own occurrences included). Each link is stored as `normalizeMention` names it: an
 * occurrence of a series in `occurrence_mentions`, by its series and original start (an override's
 * own id included), anything else in `mentions`.
 * Announces the targets it now mentions or no longer does, if any.
 */
export function indexMentions(
  ws: MentionWrite,
  sourceId: MentionSourceId,
  markdown: string | null,
): void {
  // a synced item's text is the provider's: it holds no links of the user's
  const text = markdown && !isSynced(ws.db, sourceId) ? markdown : null;

  const rows = text ? rowsOf(ws.db, sourceId, text) : noRows();
  const before: SourceRows = {
    items: ws.db.select().from(mentions).where(eq(mentions.mentionedInId, sourceId)).all(),
    occurrences: ws.db
      .select()
      .from(occurrenceMentions)
      .where(eq(occurrenceMentions.mentionedInId, sourceId))
      .all(),
  };
  // Most text mentions nothing, before or after: there is nothing to write then, and a transaction
  // (a savepoint, inside a caller's) for each task of an import adds up
  if ([rows, before].every(({ items, occurrences }) => items.length + occurrences.length === 0)) {
    return;
  }

  ws.db.transaction((tx) => {
    tx.delete(mentions).where(eq(mentions.mentionedInId, sourceId)).run();
    tx.delete(occurrenceMentions).where(eq(occurrenceMentions.mentionedInId, sourceId)).run();
    if (rows.items.length > 0) tx.insert(mentions).values(rows.items).run();
    if (rows.occurrences.length > 0) tx.insert(occurrenceMentions).values(rows.occurrences).run();
  });
  const changed = changedTargets(before, rows);
  if (changed.length > 0) ws.changes.emit({ area: 'mention', type: 'changed', targetIds: changed });
}

/**
 * Drops what deleted items mention and what mentions them. Deleted targets' lists go with them,
 * so only the targets of deleted sources are announced.
 */
export function removeMentionItems(ws: MentionWrite, ids: MentionTargetId[]): void {
  if (ids.length === 0) return;
  const changed = ws.db.transaction((tx) => {
    const sourced: MentionTargetId[] = [
      ...tx
        .select({ targetId: mentions.targetId })
        .from(mentions)
        .where(inArray(mentions.mentionedInId, ids))
        .all()
        .map((row) => row.targetId),
      ...tx
        .select({ eventId: occurrenceMentions.eventId })
        .from(occurrenceMentions)
        .where(inArray(occurrenceMentions.mentionedInId, ids))
        .all()
        .map((row) => row.eventId),
    ];
    tx.delete(mentions).where(inArray(mentions.mentionedInId, ids)).run();
    tx.delete(mentions).where(inArray(mentions.targetId, ids)).run();
    tx.delete(occurrenceMentions).where(inArray(occurrenceMentions.mentionedInId, ids)).run();
    const eventIds = ids.filter((id): id is EventId => isId('event', id));
    if (eventIds.length > 0) {
      tx.delete(occurrenceMentions).where(inArray(occurrenceMentions.eventId, eventIds)).run();
    }
    const deleted = new Set<string>(ids);
    return [...new Set(sourced)].filter((id) => !deleted.has(id));
  });
  if (changed.length > 0) ws.changes.emit({ area: 'mention', type: 'changed', targetIds: changed });
}

// whether the item is synced from a provider (a Linear task or project, a Google event); a note
// never is. Detached and removed items are the user's own.
function isSynced(db: Db, id: MentionSourceId): boolean {
  if (isId('note', id)) return false;
  const entity = isId('task', id) ? 'task' : isId('project', id) ? 'project' : 'event';
  const [[synced]] = db.values<[number]>(
    sql`select ${hasLinkInState(entity, sql`${id}`, LinkState.SYNCED)}`,
  );
  return synced === 1;
}
