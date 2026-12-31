// The search area: what other areas and the IPC layer import.
export { isSearchBuilt, search, searchCounts, type SearchRead } from './queries';
export {
  indexCreatedNote,
  indexCreatedTask,
  indexEvent,
  indexEvents,
  indexNoteContent,
  indexProject,
  indexProjects,
  indexTask,
  indexTasks,
  removeFromIndex,
  updateIndexedTitle,
} from './index-writes';
export { indexNoteFiles, rebuildSearch, type SearchIndexing } from './rebuild';
export type { RebuildResult, SearchOptions } from './types';
