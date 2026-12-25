import { useCallback } from 'react';
import { DateTime } from 'luxon';
import { toast, useFormat, type Format } from '@renderer/components';
import { ipcErrorOf } from './workspace/errors';

/** What a failed write says, in a toast: a title, and what to do about it. */
export interface MutationErrorCopy {
  title: string;
  description?: string;
}

/**
 * The words for a failed write, by core's error code (docs/ipc/design.md, "The envelope and
 * errors"). `action` names what failed ("Couldn't move the task"); codes with a cause of their own
 * say it instead. An unknown failure leads with the action, then "Something went wrong. Try
 * again.": an internal error's message is generic by design.
 */
export function mutationErrorCopy(
  error: unknown,
  action = "That didn't work",
  format: Pick<Format, 'formatTime'> | null = null,
): MutationErrorCopy {
  const serialized = ipcErrorOf(error);
  const code = serialized?.code ?? 'internal';
  switch (code) {
    case 'external_read_only':
      // a task, a project, an event or a calendar, from Linear or Google Calendar: core's error
      // doesn't say which, so neither do the words
      return { title: action, description: "It's synced from another app. Change it there." };
    case 'rate_limited': {
      const raw = serialized?.data.retryAt;
      const at = raw instanceof Date || typeof raw === 'string' ? new Date(raw) : null;
      const when =
        at && !Number.isNaN(at.getTime())
          ? (format?.formatTime(at) ?? DateTime.fromJSDate(at).toLocaleString(DateTime.TIME_SIMPLE))
          : null;
      return {
        title: 'Too many requests',
        description: when ? `Try again after ${when}.` : 'Try again in a few minutes.',
      };
    }
    case 'not_found':
      return { title: action, description: 'It may have been deleted.' };
    case 'already_has_note':
      return {
        title: action,
        description:
          serialized?.data.entity === 'task'
            ? 'This task already has a note.'
            : 'This event already has a note.',
      };
    case 'already_archived':
      return { title: action, description: "It's already in the trash." };
    case 'not_archived':
      return { title: action, description: "It's no longer in the trash." };
    case 'task_hierarchy':
      return { title: action, description: serialized?.message };
    case 'invalid_input':
    case 'unsafe_url':
      return { title: action, description: serialized?.message };
    case 'integration_auth':
      return { title: action, description: 'The account needs reconnecting in Integrations.' };
    case 'integration_busy':
      return {
        title: action,
        description: 'The account is being reconnected. Try again once its sign-in has finished.',
      };
    case 'provider_unavailable':
    case 'provider_api':
      return { title: action, description: "The service didn't answer. Try again later." };
    case 'no_workspace_open':
    case 'workspace_closed':
    case 'workspace_not_open':
      return { title: action, description: 'The workspace was closed.' };
    case 'internal':
      // what failed leads; the cause, generic by design, follows
      return action === "That didn't work"
        ? { title: 'Something went wrong', description: 'Try again.' }
        : { title: action, description: 'Something went wrong. Try again.' };
    default:
      return { title: action, description: serialized?.message };
  }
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
