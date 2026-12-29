import { useState } from 'react';
import { useParams } from '@tanstack/react-router';
import { forWorkspace } from '@renderer/ipc/link';

/**
 * The options that name this page's workspace on a call, for a save that can be made as the page
 * goes: `ipc.tasks.update.mutate(input, pageCall)`. Every other call is named by the URL as it is
 * made, but the URL moves before a page goes, so an editor's last save, or a title saved on blur
 * as the splash hides it, would name the workspace being switched to (or none) and be refused.
 * Kept from when the component mounts: a page stays mounted, hidden, while its route's params are
 * already the next workspace's.
 */
export function usePageCall() {
  const { workspaceId } = useParams({ strict: false });
  const [pageCall] = useState(() => forWorkspace(workspaceId ?? null));
  return pageCall;
}
