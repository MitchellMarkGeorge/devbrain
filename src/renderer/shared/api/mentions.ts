import type { MentionTargetId, InstanceStart } from '@common/types';
import { trpc } from '@renderer/ipc';

/**
 * What mentions an item, most recently changed first: its pill's popover, its sheet's section. For
 * one occurrence of a series (its series and `originalStart`), what mentions it and its series.
 */
export function mentionsQuery(targetId: MentionTargetId, originalStart?: InstanceStart) {
  return trpc.mentions.list.queryOptions({ targetId, originalStart });
}
