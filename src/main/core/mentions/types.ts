import type { MentionTargetId } from '@common/types';

// What indexing changed, sent on the workspace's changes: the items whose Mentioned in now reads
// differently. The IPC layer tells the renderer. Sent only when there are any.
export type MentionChange = { type: 'changed'; targetIds: MentionTargetId[] };
