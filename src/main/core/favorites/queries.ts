import type { FavoritedEntity, Page } from '@common/types';
import type { Db } from '../shared/db';
import type { PageOptions } from '../shared/pagination';
import { listByStamp } from '../shared/stamped';
import type { FavoritesFilterOptions } from './types';

/**
 * Every favorited task, project, note and event as one list, most recently favorited first: the
 * query behind the favorites view. Paginated with an opaque cursor like the other lists, and
 * optionally narrowed to one entity type.
 *
 * Left out: archived tasks, projects and notes, and events whose provider item was cancelled or
 * deleted (link state `removed`), which are kept only for the notes linked to them.
 */
export function listFavorites(
  db: Db,
  filter: FavoritesFilterOptions = {},
  page: PageOptions = {},
): Page<FavoritedEntity> {
  return listByStamp(db, 'favoritedAt', filter.entityType ?? 'all', page);
}
