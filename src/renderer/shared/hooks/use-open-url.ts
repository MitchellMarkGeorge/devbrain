import { useCallback } from 'react';
import { useMutation } from '@tanstack/react-query';
import { trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '../lib/mutation-errors';

const FAILED = {
  link: "Couldn't open the link",
  meeting: "Couldn't open the meeting link",
} as const;

/**
 * Opens a web address in the browser, through main, which checks it first
 * (docs/security/untrusted-content.md). One that can't be opened (main refuses an unsafe one, or
 * the system has nothing to open it with) says so in a toast, rather than the button doing
 * nothing. `kind` names what it is in that toast: a `meeting` link for Join, a `link` otherwise.
 */
export function useOpenUrl(kind: keyof typeof FAILED = 'link'): (url: string) => void {
  const { mutate } = useMutation({
    ...trpc.workspace.openUrl.mutationOptions(),
    onError: useMutationErrorToast(FAILED[kind]),
  });
  return useCallback((url: string) => mutate({ url }), [mutate]);
}
