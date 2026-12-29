import type { Page, RecentEntity } from '@common/types';
import type { Db } from '../shared/db';
import type { PageOptions } from '../shared/pagination';
import { listByStamp } from '../shared/stamped';
import type { RecentsFilterOptions } from './types';

// Reads of the recently viewed tasks, projects, notes and events, for the sidebar's Recents. The
// list is ordered by each entity's `viewedAt` (see recordView), most recent first.

/**
 * Every viewed task, project, note and event as one list, most recently viewed first: the query
 * behind the sidebar's Recents. Paginated with an opaque cursor like the other list methods, and
 * optionally narrowed to one entity type; the sidebar asks for one short page.
 *
 * Left out: archived tasks, projects and notes, and events whose provider item was cancelled or
 * deleted (link state `removed`), which are kept only for the notes linked to them. An archived
 * entity keeps its `viewedAt`, so it is back in the list once restored; a deleted one leaves with
 * its row.
 */
export function listRecents(
  db: Db,
  filter: RecentsFilterOptions = {},
  page: PageOptions = {},
): Page<RecentEntity> {
  return listByStamp(db, 'viewedAt', filter.entityType ?? 'all', page);
}
