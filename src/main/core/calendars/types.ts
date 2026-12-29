import type { CalendarId } from '@common/ids';
import type { Calendar } from '@common/types';

// The calendar every local event goes in unless another is chosen. Seeded by the migration that
// added calendars, which also moved every existing event into it.
export const DEFAULT_CALENDAR_ID = 'cal_default' as CalendarId;

// What the user changed on a calendar, sent on the workspace's changes: the IPC layer tells the
// renderer, whose calendar view reads `visible`, and the workspace syncs a synced calendar's source
// when its selection changes. Sent only when the value changed. Sync's own writes to calendars are
// reported by its progress.
export type CalendarChange =
  | { type: 'visibility_changed'; calendar: Calendar }
  | { type: 'selection_changed'; calendar: Calendar };
