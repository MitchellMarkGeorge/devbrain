import type { ArchivableEntityType } from '@common/types';

export interface ArchiveFilterOptions {
  /** restrict the list to one kind of entity (defaults to 'all') */
  entityType?: ArchivableEntityType | 'all';
}
