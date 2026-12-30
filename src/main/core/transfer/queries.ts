import fs from 'node:fs/promises';
import type { NoteExportResult, TaskExportResult, TaskFileFormat } from '@common/types';
import { listNotes, readNoteContent, type NoteRead } from '../notes';
import { toDateString } from '../shared/dates';
import type { Db } from '../shared/db';
import { InvalidInputError } from '../shared/errors';
import { errorClass } from '../shared/logger';
import { collectPages } from '../shared/pagination';
import { listTasks } from '../tasks';
import { childPath, createUniqueDirectory, safeFileName, uniqueName } from './files';
import { formatNoteMarkdown } from './note-format';
import { formatTasksCsv, formatTasksJson, toExportedTasks } from './task-format';

// Exports of the workspace's tasks and notes (docs/import-export.md): they read the workspace, and
// write only the file or folder the user chose in the main process's dialog.

/**
 * Writes every active task made in DevBrain (never synced or detached) to `filePath` as CSV or JSON,
 * replacing what is there (the save dialog has asked). `now` as in exportTasks.
 */
export async function exportTasksToFile(
  db: Db,
  filePath: string,
  format: TaskFileFormat,
  options: { now?: Date } = {},
): Promise<TaskExportResult> {
  const { content, count } = exportTasks(db, format, options);
  await fs.writeFile(filePath, content, 'utf8');
  return { path: filePath, format, count };
}

// The same tasks as text. `now` is when a JSON export says it was made; tests pass a fixed one.
export function exportTasks(
  db: Db,
  format: TaskFileFormat,
  options: { now?: Date } = {},
): { content: string; count: number } {
  // Only tasks made in DevBrain, which are wholly the user's: `external` is null for a task with
  // no link to an integration in any state. Synced tasks belong to their integration, which
  // brings them back, and detached ones came from one too. Subtasks included, oldest first; each
  // names its project.
  const tasks = collectPages((page) =>
    listTasks(db, { origin: 'local' }, { sortBy: 'createdAt', direction: 'asc' }, page),
  ).filter((task) => task.external === null);
  const roots = toExportedTasks(tasks);
  const content =
    format === 'csv' ? formatTasksCsv(roots) : formatTasksJson(roots, options.now ?? new Date());
  return { content, count: tasks.length };
}

/**
 * Writes every active note as a Markdown file with front matter (title, project, id) into a new
 * folder inside `parentDir`, named "DevBrain notes YYYY-MM-DD" (with " (2)" and so on when that
 * exists). File names come from titles, made safe and unique; nothing outside the new folder is
 * written. A note whose file can't be read is left out and reported. `now` gives the folder's day;
 * tests pass a fixed one.
 */
export async function exportNotesToFolder(
  ws: NoteRead,
  parentDir: string,
  options: { now?: Date } = {},
): Promise<NoteExportResult> {
  const stat = await fs.stat(parentDir).catch(() => null);
  if (!stat?.isDirectory()) throw new InvalidInputError('Choose a folder to export notes into');

  // active notes, oldest first, so clashing names number in the order the notes were made
  const notes = collectPages((page) =>
    listNotes(ws.db, {}, { sortBy: 'createdAt', direction: 'asc' }, page),
  );
  const dir = await createUniqueDirectory(
    parentDir,
    `DevBrain notes ${toDateString(options.now ?? new Date())}`,
  );
  const taken = new Set<string>();
  const errors: NoteExportResult['errors'] = [];
  let count = 0;
  for (const note of notes) {
    let content: string;
    try {
      content = await readNoteContent(ws, note.id);
    } catch (error) {
      errors.push({
        noteId: note.id,
        title: note.title,
        message: `Its file could not be read (${errorClass(error)})`,
      });
      continue;
    }
    const name = uniqueName(safeFileName(note.title || 'Untitled'), taken);
    const project = note.project?.title ?? null;
    try {
      await fs.writeFile(
        childPath(dir, `${name}.md`),
        formatNoteMarkdown({ id: note.id, title: note.title, project }, content),
        { encoding: 'utf8', flag: 'wx' },
      );
    } catch (error) {
      // one note the folder refuses never stops the others being exported
      errors.push({
        noteId: note.id,
        title: note.title,
        message: `Its file could not be written (${errorClass(error)})`,
      });
      continue;
    }
    count += 1;
  }
  return { path: dir, count, errors };
}
