import { type ArchivableEntityType } from '@common/types';
import { NoteId, ProjectId, TaskId } from '@common/ids';

export interface ArchiveFilterOptions {
  /** restrict the list to one kind of entity (defaults to 'all') */
  entityType?: ArchivableEntityType | 'all';
}

// The rows an archive or restore stamped: the entity itself and everything it cascaded to.
export interface ArchiveChangedIds {
  taskIds: TaskId[];
  projectIds: ProjectId[];
  noteIds: NoteId[];
}
