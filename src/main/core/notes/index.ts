// The notes area: what other areas and the IPC layer import.
export {
  filePathOfNote,
  getNote,
  getNotesByIds,
  listNotes,
  noteToMarkdown,
  readNoteContent,
  type NoteRead,
} from './queries';
export {
  createNote,
  createNotes,
  deleteNote,
  duplicateNote,
  removeDeletedNoteFiles,
  updateNote,
  updateNoteContent,
  type NoteFileRemoval,
  type NoteWrite,
} from './commands';
export type {
  CreateNoteOptions,
  NoteChange,
  NoteFilterOptions,
  NoteSortOptions,
  UpdateNoteOptions,
} from './types';
