import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import type { SearchEntityType } from '@common/types';

// what the index holds for an entity, as text; search returns SearchResult (@common/types)
export interface IndexEntity {
  title: string;
  body: string;
  // a synced task's provider key, such as ENG-123; empty for every other entry
  key: string;
  entityId: NoteId | TaskId | ProjectId | EventId;
  entityType: SearchEntityType;
}

export interface SearchOptions {
  query: string;
  entityType: SearchEntityType[];
  limit?: number;
  // leaves out the tasks and single events (one-offs, and overrides found on their own) that have a
  // note already, before `limit` cuts the matches. A series stays: it is found once for all its
  // occurrences, and some may have none (NoteService.listLinkedMeetings says which do)
  withoutNote?: boolean;
  // leaves out the notes and tasks that link to something, before `limit` cuts the matches
  unlinked?: boolean;
}

export interface RebuildResult {
  // entries the index holds once rebuilt
  indexed: number;
  // active notes left out because their files couldn't be read
  unreadableNoteIds: NoteId[];
}
