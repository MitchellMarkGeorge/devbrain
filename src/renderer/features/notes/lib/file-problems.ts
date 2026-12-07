import type { IpcErrorCode } from '@common/ipc/types';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';

/**
 * Why a note's markdown couldn't be read, when it is about its file rather than DevBrain: the file
 * is missing, or its front matter isn't valid YAML. The note shows it in place of its editor
 * (NoteFileProblem) rather than failing its page.
 */
export type NoteFileProblemCode = Extract<
  IpcErrorCode,
  'note_file_missing' | 'malformed_note_file'
>;

export function noteFileProblemOf(error: unknown): NoteFileProblemCode | null {
  const code = ipcErrorCode(error);
  return code === 'note_file_missing' || code === 'malformed_note_file' ? code : null;
}
