// The favorites area: what other areas and the IPC layer import.
export { listFavorites } from './queries';
export {
  setEventFavorite,
  setNoteFavorite,
  setProjectFavorite,
  setTaskFavorite,
  type FavoriteWrite,
} from './commands';
export type { FavoriteChange, FavoritesFilterOptions } from './types';
