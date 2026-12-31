import type { MentionTargetId, OriginalStart } from '@common/types';
import type { WorkspaceApi } from '@renderer/ipc';

/**
 * What mentions an item, most recently changed first: its pill's popover, its sheet's section. For
 * one occurrence of a series (its series and `originalStart`), what mentions it and its series.
 */
export function mentionsQuery(
  { trpc }: WorkspaceApi,
  targetId: MentionTargetId,
  originalStart?: OriginalStart,
) {
  return trpc.mentions.list.queryOptions({ targetId, originalStart });
}
