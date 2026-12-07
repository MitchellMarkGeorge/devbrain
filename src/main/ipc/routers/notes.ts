import { z } from 'zod';
import { originalStartSchema } from '@common/original-starts';
import {
  NOTE_LINK_KINDS,
  type Note,
  type NoteDeleteResult,
  type NoteListItem,
  type Page,
} from '@common/types';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId, zOneOrMany, zPageFields } from '../zod';

// The workspace's active notes. A note's markdown lives in its file: `updateContent` writes it, and
// the rows returned carry its preview only.

const byId = z.object({ id: zId('note') });

// null clears a link, or lists the notes without one. An event link is an EventRef: an event and
// `linkedEventOriginalStart`, its instance's original start, which a one-off or an override may leave out
const links = {
  projectId: zId('project').nullable().optional(),
  linkedEventId: zId('event').nullable().optional(),
  linkedEventOriginalStart: originalStartSchema.optional(),
  linkedTaskId: zId('task').nullable().optional(),
};

const createNoteInput = z.object({
  title: z.string().optional(),
  content: z.string().optional(),
  ...links,
});

export const notesRouter = t.router({
  list: wsProcedure
    .input(
      z.object({
        // `projectId` and `linkedTo` take a list too: the notes in any of the projects; the
        // notes linked to any event, to any task or to neither, or any of those
        filter: z
          .object({
            ...links,
            projectId: zOneOrMany(zId('project').nullable()).optional(),
            linkedTo: zOneOrMany(z.enum(NOTE_LINK_KINDS)).optional(),
            // last edited from this instant on, and before this one
            editedFrom: z.date().optional(),
            editedBefore: z.date().optional(),
            // made into tasks, or not
            hasTasks: z.boolean().optional(),
          })
          .optional(),
        sort: z
          .object({
            sortBy: z.enum(['createdAt', 'updatedAt', 'title']),
            direction: z.enum(['asc', 'desc']).optional(),
          })
          .optional(),
        ...zPageFields,
      }),
    )
    .query(
      ({ ctx, input: { filter, sort, ...page } }): Page<NoteListItem> =>
        ctx.workspace.notes.listNotes(filter, sort, page),
    ),

  // a note as the notes list shows it (its project and link), in the trash too (its `archivedAt`
  // set): Trash opens it, and its page shows it read-only until it is restored
  get: wsProcedure
    .input(byId)
    .query(
      ({ ctx, input }): NoteListItem =>
        ctx.workspace.notes.getById(input.id, { includeArchived: true }),
    ),

  // writes the note's file, with `content` or empty, then its row
  create: wsProcedure
    .input(createNoteInput)
    .mutation(({ ctx, input }): Promise<Note> => ctx.workspace.notes.createNote(input)),

  // the title and links; the content goes through updateContent. A new title is written to the
  // row, then to the file's front matter
  update: wsProcedure
    .input(byId.extend({ title: z.string().optional(), ...links }))
    .mutation(
      ({ ctx, input: { id, ...updates } }): Promise<Note> =>
        ctx.workspace.notes.updateNote(id, updates),
    ),

  // the note's markdown, read from its file, in the trash too (its page shows it read-only); fails
  // with not_found, note_file_missing when the file isn't there, or malformed_note_file when its
  // front matter isn't valid YAML
  readContent: wsProcedure
    .input(byId)
    .query(
      ({ ctx, input }): Promise<string> =>
        ctx.workspace.notes.readContent(input.id, { includeArchived: true }),
    ),

  // replaces the note's markdown; core runs one note's saves one at a time, so the last call wins
  updateContent: wsProcedure
    .input(byId.extend({ content: z.string() }))
    .mutation(
      ({ ctx, input }): Promise<Note> =>
        ctx.workspace.notes.updateNoteContent(input.id, input.content),
    ),

  // writes an empty file for a note whose file is missing (the missing file's Recreate); a file put
  // back meanwhile is kept. Returns the note
  recreateFile: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }): Promise<Note> => ctx.workspace.notes.recreateFile(input.id)),

  // copies the note and its markdown file ("Copy of …"), keeping its project; the copy links to no
  // event or task, which each have one note. Returns the copy
  duplicate: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }): Promise<Note> => ctx.workspace.notes.duplicateNote(input.id)),

  // the note's title and content as Markdown, for the clipboard
  toMarkdown: wsProcedure
    .input(byId)
    .query(({ ctx, input }): Promise<string> => ctx.workspace.notes.toMarkdown(input.id)),

  // Shows the note's markdown file in the file manager, selected in the notes folder (Finder's
  // "Show in Finder"), or opens the folder when the file is missing. The path comes from core,
  // never from the input; an unknown or trashed note fails with not_found.
  showInFolder: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }) => ctx.desktop.showItem(ctx.workspace.notes.filePathOf(input.id))),

  // Deletes an archived (trashed) note for good; an active one fails with not_archived. Its row
  // goes, then its file, after any save already in flight. Tasks linked to it are kept: the task
  // it was the task note of (`linkedTaskId`) has none now, and tasks made from it lose the link
  // (`unlinkedTaskIds`). If the file can't be removed the note is still deleted and `fileRemoved`
  // is false.
  delete: wsProcedure
    .input(byId)
    .mutation(
      ({ ctx, input }): Promise<NoteDeleteResult> => ctx.workspace.notes.deleteNote(input.id),
    ),

  // the state wanted, not a toggle: a repeat changes nothing
  setFavorite: wsProcedure
    .input(byId.extend({ favorite: z.boolean() }))
    .mutation(
      ({ ctx, input }): Note =>
        input.favorite
          ? ctx.workspace.favorites.favoriteNote(input.id)
          : ctx.workspace.favorites.unfavoriteNote(input.id),
    ),
});
