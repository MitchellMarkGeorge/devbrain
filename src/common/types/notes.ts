import type { EventId, NoteId, ProjectId, TaskId } from '../ids';
import type { Archivable, EventSummary, Model, ProjectSummary, TaskSummary } from './shared';
import type { EventRef, OriginalStart } from './events';

export interface Note extends Model<NoteId>, Archivable {
  title: string; // think about untitled notes
  preview: string | null;
  projectId: ProjectId | null;
  linkedEventId: EventId | null;
  // with linkedEventId, the instance it is for (an EventRef): the instance's original start, in the
  // series or one-off linkedEventId. Set exactly when linkedEventId is
  linkedEventOriginalStart: OriginalStart | null;
  linkedTaskId: TaskId | null;
}

// What a note row shows beside the note's own fields, returned by listNotes.
export interface NoteListItem extends Note {
  project: ProjectSummary | null;
  // the event or task the note is linked to
  link: NoteLinkSummary | null;
}

// What a note is linked to, as a filter: any event, any task, or neither.
export const NOTE_LINK_KINDS = ['event', 'task', 'none'] as const;
export type NoteLinkKind = (typeof NOTE_LINK_KINDS)[number];

export type NoteLinkSummary = ({ type: 'event' } & EventSummary) | ({ type: 'task' } & TaskSummary);

/**
 * What already has a note of its own, which another note can't be linked to: the instances with an
 * event note and the tasks with a task note. A note in the trash doesn't count: linking another
 * takes its place.
 */
export interface NotedItems {
  events: EventRef[];
  taskIds: TaskId[];
}

/**
 * What deleting a note changed: the note is gone, and the tasks it was linked with, kept, lost the
 * link. `linkedTaskId` is the task the note was the task note of (null when it was not one): that
 * task now has no task note. `unlinkedTaskIds` are the tasks made from the note
 * (`tasks.linkedNoteId`), subtasks included. `fileRemoved` is false when the row was deleted but
 * its markdown file could not be removed; the file is left behind in the notes folder, where
 * nothing reads it.
 */
export interface NoteDeleteResult {
  noteId: NoteId;
  linkedTaskId: TaskId | null;
  unlinkedTaskIds: TaskId[];
  fileRemoved: boolean;
}
