import { addDaysToDateString, toDateString } from '@common/dates';
import type { AppSettings, DateString } from '@common/types';

type DueDay = Exclude<AppSettings['tasks']['defaultDueDate'], 'none'>;

const DAYS_AHEAD: Record<DueDay, number> = {
  today: 0,
  tomorrow: 1,
  nextWeek: 7,
};

// The day the defaultDueDate setting names, counted from `now`'s local day, as YYYY-MM-DD as a
// task's due date is stored. "nextWeek" is a week from today.
export function resolveDefaultDueDate(setting: DueDay, now: Date = new Date()): DateString {
  return addDaysToDateString(toDateString(now), DAYS_AHEAD[setting]);
}
