import type { RecentEntityType, RecentId } from '@common/types';

export interface RecentsFilterOptions {
  /** restrict the list to one kind of entity (defaults to 'all') */
  entityType?: RecentEntityType | 'all';
}

// What recording a view changed, sent on the workspace's changes: the IPC layer tells the renderer.
// Sent after the write commits.
export type RecentChange = {
  type: 'viewed';
  entityType: RecentEntityType;
  id: RecentId;
  viewedAt: Date;
};
