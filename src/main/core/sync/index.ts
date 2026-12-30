// The sync area: what other areas and the IPC layer import. The gate (integrations/gate.ts) reads a
// source's state from state.ts and types.ts themselves, and a reattach (integrations/detach.ts) calls
// reconcile.ts, as sync is built on the integrations area: importing them from here would make a
// circle.
export { readCalendarRange, readMeetings } from './history';
export { SyncScheduler } from './scheduler';
export {
  SyncSkipReason,
  type SyncChange,
  type SyncMode,
  type SyncProgress,
  type SyncStatusChange,
} from './types';
