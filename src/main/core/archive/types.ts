import type { NoteId, ProjectId, TaskId } from '@common/ids';
import type { ArchivableEntityType } from '@common/types';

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

// What an archive command changed, sent on the workspace's changes once its rows are written: the
// IPC layer tells the renderer.
//
// `emptied` names every row deleted for good from the trash (all of it by emptyTrash, or a
// selection by deleteMany), and the rows left that lost a link to one of them: tasks and notes
// whose project went, notes whose task went, tasks whose note went (made from it, or the task it
// was the task note of).
export type ArchiveChange =
  | ({ type: 'archived' } & ArchiveChangedIds)
  | ({ type: 'restored' } & ArchiveChangedIds)
  | ({ type: 'emptied'; unlinkedTaskIds: TaskId[]; unlinkedNoteIds: NoteId[] } & ArchiveChangedIds);
