import { z } from 'zod';
import type { FavoritableEntityType, FavoritedEntity, Page } from '@common/types';
import { listFavorites } from '@main/core/favorites';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zPageFields } from '../zod';

// The favorites view. Favoriting itself is each entity router's setFavorite.

const ENTITY_TYPES = [
  'tasks',
  'projects',
  'notes',
  'events',
] as const satisfies readonly FavoritableEntityType[];

export const favoritesRouter = t.router({
  // the favorited entities, most recently favorited first, of one entity type or all of them
  list: wsProcedure
    .input(z.object({ entityType: z.enum([...ENTITY_TYPES, 'all']).optional(), ...zPageFields }))
    .query(
      ({ ctx, input: { entityType, ...page } }): Page<FavoritedEntity> =>
        listFavorites(ctx.ws.db, { entityType }, page),
    ),
});
