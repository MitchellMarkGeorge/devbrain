import type { CalendarId } from '@common/ids';
import type { Calendar } from '@common/types';
import { calendars } from '@main/db/schema/calendars';
import { eq } from 'drizzle-orm';
import type { WorkspaceScope } from '../scope';
import { InvalidInputError, NotFoundError } from '../shared/errors';
import { getCalendar } from './queries';

// What the user changes on a calendar. These write the calendars table only: synced calendars'
// rows come from their provider through the sync engine (SyncWriter.applyCalendarList); here the
// user shows or hides any calendar and chooses which synced ones sync.

// what a calendar command works with
export type CalendarWrite = Pick<WorkspaceScope, 'db' | 'changes'>;

/**
 * Whether a synced calendar syncs. Flips the column only, and announces it; the workspace then
 * asks for a run of its source, which gives a selected calendar a full pass and removes a
 * deselected one's events by the removal rule (see EventSyncer). A local calendar always syncs,
 * so it is refused (InvalidInputError). Setting the value it already has changes and announces
 * nothing. Throws NotFoundError for an unknown calendar.
 */
export function setCalendarSelected(
  ws: CalendarWrite,
  id: CalendarId,
  selected: boolean,
): Calendar {
  const existing = getCalendar(ws.db, id);
  if (existing.sourceId === null) {
    throw new InvalidInputError(`${id} is a local calendar, which always syncs`);
  }
  if (existing.selected === selected) return existing;
  const calendar = ws.db
    .update(calendars)
    .set({ selected })
    .where(eq(calendars.id, id))
    .returning()
    .get();
  if (!calendar) throw new NotFoundError(id);
  ws.changes.emit({ area: 'calendar', type: 'selection_changed', calendar });
  return calendar;
}

/**
 * Shows or hides a calendar's events in the calendar view; nothing is synced or removed. Setting
 * the value it already has changes and announces nothing. Throws NotFoundError for an unknown
 * calendar.
 */
export function setCalendarVisible(ws: CalendarWrite, id: CalendarId, visible: boolean): Calendar {
  const existing = getCalendar(ws.db, id);
  if (existing.visible === visible) return existing;
  const calendar = ws.db
    .update(calendars)
    .set({ visible })
    .where(eq(calendars.id, id))
    .returning()
    .get();
  if (!calendar) throw new NotFoundError(id);
  ws.changes.emit({ area: 'calendar', type: 'visibility_changed', calendar });
  return calendar;
}
