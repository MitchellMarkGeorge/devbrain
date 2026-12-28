import { useCallback } from 'react';
import { DateTime } from 'luxon';
import { toast, useFormat, type Format } from '@renderer/components';
import type { IpcErrorCode } from '@common/ipc/types';
import { ipcErrorOf } from './workspace/errors';

/** What a failed write says, in a toast: a title, and what to do about it. */
export interface MutationErrorCopy {
  title: string;
  description?: string;
}

const GENERIC = 'Something went wrong. Try again.';
// in the table: core's own message is written for the user (it names their file, their account or
// the task's key), and is shown as it is
const AS_CORE_SAYS = null;

/**
 * Why a call failed, in words for the user, for every code main can answer with (the type makes a
 * new code a compile error here until it has its words). A code whose cause the user can't act
 * on, or whose message is written for the log (a validation's, an id, a path inside the app),
 * says "Something went wrong. Try again.": main logs the call and its code.
 */
const CAUSES: Record<IpcErrorCode, string | typeof AS_CORE_SAYS> = {
  already_archived: "It's already in the trash.",
  // by what has the note (`errorCause`)
  already_has_note: 'It already has a note.',
  cancelled: 'The sign-in was canceled.',
  change_token_expired: GENERIC,
  connect_in_progress: 'Another account is being connected. Finish or cancel that first.',
  detach_failed: AS_CORE_SAYS,
  devbrain_folder: "DevBrain couldn't use its data folder.",
  devbrain_unavailable: "DevBrain couldn't open its data folder. Quit and reopen DevBrain.",
  // a task, a project, an event or a calendar, from Linear or Google Calendar: core's error
  // doesn't say which, so neither do the words
  external_read_only: "It's synced from another app. Change it there.",
  file_exists: 'A file with that name is already there.',
  import_file: AS_CORE_SAYS,
  integration_account_mismatch: AS_CORE_SAYS,
  integration_already_connected: AS_CORE_SAYS,
  integration_auth: 'The account needs reconnecting in Integrations.',
  integration_busy: 'The account is being reconnected. Try again once its sign-in has finished.',
  integration_disabled: 'The account is turned off. Turn it on in Integrations first.',
  integration_scope_missing:
    "It wasn't given every permission it needs. Connect it again and allow them all.",
  internal: GENERIC,
  invalid_cursor: GENERIC,
  invalid_input: GENERIC,
  malformed_note_file:
    "The note's file couldn't be read. It may have been changed outside DevBrain.",
  no_workspace_open: 'The workspace was closed.',
  not_archived: "It's no longer in the trash.",
  not_found: 'It may have been deleted.',
  oauth_callback_timeout: "The sign-in wasn't finished in time. Try again.",
  oauth_error: "The sign-in didn't complete. Try again.",
  oauth_unavailable: "DevBrain couldn't open the sign-in page.",
  provider_api: "The service didn't answer. Try again later.",
  provider_unavailable: "The service didn't answer. Try again later.",
  // with the time to wait until, when core gives one (`errorCause`)
  rate_limited: 'Try again in a few minutes.',
  sync_page_limit: 'There was too much to sync at once. Try again later.',
  // or that it isn't a subtask, by core's reason (`errorCause`)
  task_hierarchy: "A task can't be a subtask of itself or of one of its own subtasks.",
  unsafe_url: 'Only http and https links can be opened.',
  unsupported_by_provider: "That can't be done for this account.",
  workspace_closed: 'The workspace was closed.',
  workspace_data_missing: "The workspace's folder can't be found.",
  workspace_import: "That folder couldn't be added.",
  workspace_migration: "The workspace's data couldn't be updated to this version of DevBrain.",
  workspace_not_open: 'The workspace was closed.',
  workspace_too_new: 'It was last opened with a newer DevBrain. Update DevBrain to open it.',
};

/**
 * Why a failed call failed, as one sentence for the user: `CAUSES`' words for its code, with
 * what the error itself adds (the time a rate limit ends, what already has a note). Anything else,
 * an error that didn't come from main included, is "Something went wrong. Try again.": a message
 * no one wrote for the user is never shown.
 */
export function errorCause(
  error: unknown,
  format: Pick<Format, 'formatTime'> | null = null,
): string {
  const serialized = ipcErrorOf(error);
  const code = serialized?.code ?? 'internal';
  if (!Object.hasOwn(CAUSES, code)) return GENERIC;
  if (code === 'rate_limited') {
    const raw = serialized?.data.retryAt;
    const at = raw instanceof Date || typeof raw === 'string' ? new Date(raw) : null;
    if (at && !Number.isNaN(at.getTime())) {
      const when =
        format?.formatTime(at) ?? DateTime.fromJSDate(at).toLocaleString(DateTime.TIME_SIMPLE);
      return `Try again after ${when}.`;
    }
  }
  if (code === 'task_hierarchy' && serialized?.data.reason === 'not_subtask') {
    return "It isn't a subtask.";
  }
  if (code === 'already_has_note') {
    return serialized?.data.entity === 'task'
      ? 'This task already has a note.'
      : 'This event already has a note.';
  }
  const cause = CAUSES[code];
  if (cause !== AS_CORE_SAYS) return cause;
  // core's sentence, ended as one
  const message = serialized?.message.trim() ?? '';
  if (message === '') return GENERIC;
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

/**
 * The words for a failed write, by core's error code (docs/ipc/design.md, "The envelope and
 * errors"). `action` names what failed ("Couldn't move the task") and `errorCause` says why. A
 * rate limit leads with itself, and an unknown failure with no action named is "Something went
 * wrong".
 */
export function mutationErrorCopy(
  error: unknown,
  action = "That didn't work",
  format: Pick<Format, 'formatTime'> | null = null,
): MutationErrorCopy {
  const code = ipcErrorOf(error)?.code ?? 'internal';
  const cause = errorCause(error, format);
  if (code === 'rate_limited') return { title: 'Too many requests', description: cause };
  // what failed leads; with nothing named, the generic cause is the title
  if (cause === GENERIC && action === "That didn't work") {
    return { title: 'Something went wrong', description: 'Try again.' };
  }
  return { title: action, description: cause };
}

/**
 * Shows a failed write as an error toast, in the words `mutationErrorCopy` chooses:
 * `useMutation({ ...options, onError: useMutationErrorToast('Couldn't move the task') })`, or call
 * it with the error and an action.
 */
export function useMutationErrorToast(defaultAction?: string) {
  const format = useFormat();
  return useCallback(
    // as a mutation's `onError` its second argument is the mutation's variables, not words: only a
    // string names the action, and anything else keeps the default
    (error: unknown, action?: unknown) => {
      const words = typeof action === 'string' ? action : defaultAction;
      const copy = mutationErrorCopy(error, words, format);
      toast({ tone: 'error', title: copy.title, description: copy.description });
    },
    [format, defaultAction],
  );
}
