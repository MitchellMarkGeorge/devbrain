import type { FavoritableEntityType, FavoritableId } from '@common/types';

export interface FavoritesFilterOptions {
  /** restrict the list to one kind of entity (defaults to 'all') */
  entityType?: FavoritableEntityType | 'all';
}

// What a favorite or unfavorite changed, sent on the workspace's changes once it is written: the
// IPC layer tells the renderer. Sent only when the favorite changed.
export type FavoriteChange =
  | { type: 'favorited'; entityType: FavoritableEntityType; id: FavoritableId; favoritedAt: Date }
  | { type: 'unfavorited'; entityType: FavoritableEntityType; id: FavoritableId };
