// The sync area: what other areas and the IPC layer import. The gate (integrations/gate.ts) reads a
// source's state from state.ts and types.ts themselves, as runs are built on the gate: importing
// them from here would make a circle.
export { reattachGroups, reattachTasks, type ReattachGroup } from './reconcile';
export { SyncScheduler } from './scheduler';
export {
  ReattachRefusal,
  SyncSkipReason,
  type ReattachSummary,
  type SyncChange,
  type SyncMode,
  type SyncProgress,
  type SyncStatusChange,
} from './types';
export { applyEventPage } from './write/apply';
