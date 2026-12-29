import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import type { SearchEntityType, SearchExclude } from '@common/types';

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
  exclude?: SearchExclude;
  // give each series found its meetings around now (`meetingRange`)
  withMeetings?: boolean;
  // the time meetings are offered around; defaults to the current time
  now?: Date;
}

export interface RebuildResult {
  // entries the index holds once rebuilt
  indexed: number;
  // active notes left out because their files couldn't be read
  unreadableNoteIds: NoteId[];
}
