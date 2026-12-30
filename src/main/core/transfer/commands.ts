import fs from 'node:fs/promises';
import path from 'node:path';
import { isId, type ProjectId, type TaskId } from '@common/ids';
import type {
  NoteImportIssue,
  NoteImportSummary,
  TaskFileFormat,
  TaskImportSummary,
} from '@common/types';
import { createNotes, getNotesByIds, type CreateNoteOptions, type NoteWrite } from '../notes';
import { listProjects } from '../projects';
import { getSetting } from '../settings';
import type { Db } from '../shared/db';
import { ImportFileError } from '../shared/errors';
import { collectPages } from '../shared/pagination';
import { createTaskTrees, getTasksByIds, resolveDefaultDueDate, type SubtaskWrite } from '../tasks';
import { extensionOf, formatBytes, readImportFile } from './files';
import {
  MAX_NOTE_FILE_BYTES,
  MAX_NOTE_FILES,
  MAX_NOTES_TOTAL_BYTES,
  MAX_TASK_FILE_BYTES,
} from './limits';
import { parseNoteMarkdown } from './note-format';
import { parseTasksCsv, parseTasksJson, type TaskRecord } from './task-format';
import { matchKey, planTaskImport } from './task-import';

// Imports of tasks and notes from files (docs/import-export.md). The main process picks the files
// with its dialogs and passes their paths; nothing in a file is ever taken as a path. Everything is
// created through createTaskTrees and createNotes, so the changes, the search index and mentions
// follow an import as they follow anything created by hand, and an import sends no change of its own.

export const NOTE_EXTENSIONS = ['md', 'markdown', 'txt'];

/**
 * Imports the tasks in a .csv or .json file. Throws ImportFileError when the file as a whole
 * can't be read (too large, not text, malformed, another extension); otherwise every valid row is
 * created in one transaction and the rest are reported in the summary.
 */
export async function importTasksFromFile(
  ws: SubtaskWrite,
  filePath: string,
  options: { now?: Date } = {},
): Promise<TaskImportSummary> {
  const format = taskFileFormat(filePath);
  const text = await readImportFile(filePath, MAX_TASK_FILE_BYTES);
  return importTasks(ws, text, format, { ...options, fileName: path.basename(filePath) });
}

/**
 * Imports tasks from a file's text. Bad rows are skipped and reported rather than failing the
 * import; the good ones are created together, all or none (createTaskTrees). The task settings fill
 * what a row leaves out, read at each import so a changed one applies to the next. `now` is when the
 * default due date counts from; tests pass a fixed one.
 */
export function importTasks(
  ws: SubtaskWrite,
  text: string,
  format: TaskFileFormat,
  options: { fileName?: string; now?: Date } = {},
): TaskImportSummary {
  const { fileName = `tasks.${format}`, now } = options;
  const { roots, warnings } =
    format === 'csv' ? parseTasksCsv(text, fileName) : parseTasksJson(text, fileName);

  const defaults = getSetting(ws.app, 'settings.tasks');
  const plan = planTaskImport(roots, {
    defaultDueDate:
      defaults.defaultDueDate === 'none'
        ? undefined
        : resolveDefaultDueDate(defaults.defaultDueDate, now),
    defaultPriority: defaults.defaultPriority,
    projectsByTitle: projectsByTitle(ws.db),
    existingTaskIds: existingTaskIds(ws.db, roots),
  });
  const created = createTaskTrees(ws, plan.trees);
  return {
    created: created.length,
    skipped: plan.skipped,
    errors: plan.errors,
    warnings: [...warnings, ...plan.warnings].sort((a, b) => a.row - b.row),
  };
}

/**
 * Imports Markdown files as notes, one note per file. Throws ImportFileError when there are too
 * many files or they are too large together. A file that can't be read or has bad front matter
 * is reported and the rest imported; the notes are created together, all or none (createNotes).
 */
export async function importNotesFromFiles(
  ws: NoteWrite,
  filePaths: string[],
): Promise<NoteImportSummary> {
  const summary: NoteImportSummary = { created: 0, skipped: [], errors: [], warnings: [] };
  if (filePaths.length === 0) return summary;
  const firstName = path.basename(filePaths[0]);
  if (filePaths.length > MAX_NOTE_FILES) {
    throw new ImportFileError(
      'too_large',
      firstName,
      `Import at most ${MAX_NOTE_FILES.toLocaleString('en-US')} notes at a time`,
    );
  }
  await checkTotalSize(filePaths, firstName);

  const records = [];
  for (const filePath of filePaths) {
    const file = path.basename(filePath);
    if (!NOTE_EXTENSIONS.includes(extensionOf(filePath))) {
      summary.errors.push({ file, title: null, message: 'Not a Markdown file' });
      continue;
    }
    try {
      const raw = await readImportFile(filePath, MAX_NOTE_FILE_BYTES);
      records.push({ file, ...parseNoteMarkdown(raw, filePath) });
    } catch (error) {
      if (!(error instanceof ImportFileError)) throw error;
      summary.errors.push({ file, title: null, message: error.message });
    }
  }

  const noteIds = records.flatMap(({ id }) => (isId('note', id) ? [id] : []));
  const existing = new Set<string>(getNotesByIds(ws.db, noteIds).map(({ id }) => id));
  const projects = projectsByTitle(ws.db);
  const batch: CreateNoteOptions[] = [];
  for (const { file, title, project, id, content } of records) {
    const issue = (message: string): NoteImportIssue => ({ file, title, message });
    if (id !== null && existing.has(id)) {
      summary.skipped.push(issue('Already in this workspace'));
      continue;
    }
    let projectId: ProjectId | undefined;
    if (project !== null) {
      const matches = projects.get(matchKey(project)) ?? [];
      if (matches.length === 1) [projectId] = matches;
      else {
        summary.warnings.push(
          issue(
            matches.length === 0
              ? `No project is named "${project}"; imported without a project`
              : `${matches.length} projects are named "${project}"; imported without a project`,
          ),
        );
      }
    }
    batch.push({ title, projectId, content });
  }

  summary.created = (await createNotes(ws, batch)).length;
  return summary;
}

// the active projects by matchKey(title); a title several projects share maps to all of them
function projectsByTitle(db: Db): Map<string, ProjectId[]> {
  const byTitle = new Map<string, ProjectId[]>();
  const active = collectPages((page) => listProjects(db, {}, undefined, page));
  for (const { id, title } of active) {
    const key = matchKey(title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), id]);
  }
  return byTitle;
}

// the ids in the file, at any depth, that are active tasks in this workspace
function existingTaskIds(db: Db, roots: TaskRecord[]): Set<string> {
  const ids: TaskId[] = [];
  const collect = (records: TaskRecord[]) => {
    for (const { id, subtasks } of records) {
      if (isId('task', id)) ids.push(id);
      collect(subtasks);
    }
  };
  collect(roots);
  const existing = new Set<string>();
  // in chunks, under SQLite's limit on bound values
  for (let i = 0; i < ids.length; i += 500) {
    for (const task of getTasksByIds(db, ids.slice(i, i + 500))) existing.add(task.id);
  }
  return existing;
}

async function checkTotalSize(filePaths: string[], firstName: string): Promise<void> {
  let total = 0;
  for (const filePath of filePaths) {
    const stat = await fs.stat(filePath).catch(() => null);
    // a missing file is reported by its own read
    if (stat?.isFile()) total += stat.size;
  }
  if (total > MAX_NOTES_TOTAL_BYTES) {
    throw new ImportFileError(
      'too_large',
      firstName,
      `These notes are larger than ${formatBytes(MAX_NOTES_TOTAL_BYTES)} together`,
    );
  }
}

// the format a task file's extension names; ImportFileError (unsupported_type) for another
function taskFileFormat(filePath: string): TaskFileFormat {
  const extension = extensionOf(filePath);
  if (extension === 'csv' || extension === 'json') return extension;
  const name = path.basename(filePath);
  throw new ImportFileError('unsupported_type', name, `${name} is not a CSV or JSON file`);
}
