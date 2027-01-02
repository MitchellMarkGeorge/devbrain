import type { UpdateState } from '@common/types';
import type { UpdateScope } from './types';

export type UpdateRead = Pick<UpdateScope, 'currentVersion' | 'mode' | 'current'>;

/** The version running, how this copy updates, and where the last check or download has got to. */
export function getUpdateState(updates: UpdateRead): UpdateState {
  return {
    currentVersion: updates.currentVersion,
    mode: updates.mode,
    progress: updates.current.progress,
    checkedAt: updates.current.checkedAt,
  };
}
