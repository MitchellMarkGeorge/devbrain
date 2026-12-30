import type { ExternalCalendar } from '../integrations/types';

// Which calendars an events source syncs: the rule alone, over a listing and the rows stored so far
// (readSelections, write/calendars.ts).

// whether a listed calendar syncs, as its stored row has it
export interface CalendarSelection {
  // the provider's calendar id
  externalId: string | null;
  selected: boolean;
}

/** The stored calendars a listing is checked against. */
export interface StoredSelections {
  // the source's own rows
  ofSource: CalendarSelection[];
  // rows a disconnect left without a source, for the listed calendars that have none of the source's
  kept: CalendarSelection[];
}

/** Whether a calendar is selected when its source's calendars are first listed: the account's own. */
export function selectedOnFirstListing(calendar: ExternalCalendar): boolean {
  return calendar.primary;
}

/**
 * The calendars a run syncs, as the provider listed them, in the order it visits them: primary
 * first, then by name. A listed calendar with a row syncs when the row is selected; one without
 * a row syncs when the source has no rows yet and its first listing, stored with the run's first
 * page, will select it (its primary calendar). A calendar a disconnect left without a source is
 * this source's again from that first page (applyCalendarList), selected or not as it was, so it
 * syncs by that: connecting an account again syncs every calendar it had selected, in its first
 * run. A selected calendar the account no longer lists keeps its row but is left out, so it cannot
 * fail the run.
 */
export function calendarsToSync(
  listed: ExternalCalendar[],
  stored: StoredSelections,
): ExternalCalendar[] {
  const rows = new Map(stored.ofSource.map((row) => [row.externalId, row.selected]));
  const kept = new Map(stored.kept.map((row) => [row.externalId, row.selected]));
  const firstListing = rows.size === 0;
  return listed
    .filter(
      (calendar) =>
        rows.get(calendar.id) ??
        kept.get(calendar.id) ??
        (firstListing && selectedOnFirstListing(calendar)),
    )
    .sort(
      (a, b) =>
        Number(b.primary) - Number(a.primary) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}
