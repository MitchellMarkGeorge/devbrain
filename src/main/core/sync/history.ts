import type { CalendarId, ExternalSourceId } from '@common/ids';
import { meetingRange } from '@common/occurrences';
import {
  type Calendar,
  type Event,
  type EventMeetings,
  type SearchExclude,
  SourceType,
} from '@common/types';
import { calendars } from '@main/db/schema/calendars';
import { and, eq, gt, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { type CalendarRangeOptions, listEventsForCalendar, listMeetings } from '../events';
import { forEachSource, type ProviderAccess } from '../integrations';
import type { Auth } from '../integrations/auth';
import type { CalendarSource, EventsQuery } from '../integrations/providers/provider';
import type { Db } from '../shared/db';
import { IntegrationAuthError, WorkspaceClosedError } from '../shared/errors';
import { errorClass } from '../shared/logger';
import { EVENT_HISTORY_WINDOW_MS, MAX_PAGES_PER_RUN } from './constants';
import { applyEventPage } from './write/apply';

// Synced calendars' events from before the window sync keeps, fetched straight from the provider's
// calendar source, and the calendar reads that need them. The events area's own reads are of the
// database alone: a read that may reach further back is a use case here, as sync builds on events
// and never the other way.
//
// Sync mirrors a calendar from EVENT_HISTORY_WINDOW_MS back. calendars.historyLoadedFrom records
// how far back this has fetched it; null means the window alone. For a read that starts earlier,
// each calendar's gap, from the read's start up to what it has, is listed with a bounded query
// (timeMin/timeMax, no change token) and saved page by page through applyEventPage, as a sync run
// saves a page: matched by external id, linked, read-only and indexed. Once the last page is saved,
// historyLoadedFrom is lowered to the read's start.
//
// It goes through no sync run and never touches the sync cursor, so a run cannot overwrite what it
// recorded, and the change token stays the calendar's. A full pass after a 410 sweeps only its own
// window, so it leaves what this saved alone. Deselecting a calendar clears historyLoadedFrom with
// its events (removeCalendar, write/calendars.ts), so selecting it again fetches afresh.

// a synced calendar whose history is fetched: what fetchOlderCalendarEvents reads of it
type CalendarRow = Pick<
  Calendar,
  'id' | 'sourceId' | 'externalId' | 'timeZone' | 'historyLoadedFrom'
>;

/**
 * The events of the visible calendars that may occur within [start, end] (listEventsForCalendar).
 * When the range starts before what a synced calendar of the read has, that calendar's older events
 * are fetched from its provider and saved first, and the read waits for that before reading the
 * database. A fetch that fails is logged and tried again by the next read; this one returns what
 * the database has. A read inside what is fetched waits on nothing.
 */
export async function readCalendarRange(
  ws: ProviderAccess,
  start: Date,
  end: Date,
  options: CalendarRangeOptions = {},
): Promise<Event[]> {
  await fetchEventHistory(ws, start, options.calendarIds);
  return listEventsForCalendar(ws.db, start, end, options);
}

/** The meetings around now (listMeetings), having fetched older history as readCalendarRange does. */
export async function readMeetings(
  ws: ProviderAccess,
  exclude: Pick<SearchExclude, 'linkedFrom'> = {},
): Promise<EventMeetings[]> {
  const now = ws.now();
  await fetchEventHistory(ws, meetingRange(now).start);
  return listMeetings(ws.db, now, exclude);
}

/**
 * Brings the events of the selected, visible synced calendars (only those of `calendarIds`, when
 * given) from `from` on into the database, fetching each calendar's gap, and returns the
 * calendars it saved events for, which it also announces (`events_fetched`) for other readers.
 * Calendars that already reach back to `from`, and reads inside the window, fetch nothing.
 *
 * It is a job, and so is each calendar's fetch: a second read of a gap still being fetched waits for
 * that fetch rather than asking the provider again, and leaves reporting it to the first. Closing
 * the workspace cancels the requests in flight, and nothing is saved after it.
 *
 * Never rejects: a calendar whose fetch fails is logged and left out, and keeps its
 * historyLoadedFrom, so the next read before it tries again.
 */
export async function fetchEventHistory(
  ws: ProviderAccess,
  from: Date,
  calendarIds?: CalendarId[],
): Promise<CalendarId[]> {
  const windowFrom = new Date(ws.now().getTime() - EVENT_HISTORY_WINDOW_MS);
  if (from >= windowFrom) return [];
  const behind = new Map<ExternalSourceId, CalendarRow[]>();
  for (const calendar of calendarsBehind(ws.db, from, calendarIds)) {
    behind.set(calendar.sourceId!, [...(behind.get(calendar.sourceId!) ?? []), calendar]);
  }
  if (behind.size === 0) return [];

  // every events source with a calendar behind, whatever its provider, at once and apart: one
  // that may not be asked now, or fails, does not hold up the others
  const fetching = ws.jobs.run('calendar history', (signal) =>
    forEachSource(
      ws,
      SourceType.EVENTS,
      ({ sourceId, source, auth }) =>
        fetchCalendars(ws, { sourceId, source, auth }, behind.get(sourceId)!, from, windowFrom),
      { sourceIds: [...behind.keys()], signal },
    ),
  );
  const outcomes = await fetching.catch((error: unknown) => {
    // the workspace is closing: the read goes on with what the database has
    if (error instanceof WorkspaceClosedError) return null;
    throw error;
  });
  if (outcomes === null) return [];

  const saved = [...outcomes].flatMap(([sourceId, outcome]) => {
    if (outcome.ok) return outcome.value;
    if ('error' in outcome) {
      ws.logger.error(
        `Fetching calendar history failed source=${sourceId} error=${errorClass(outcome.error)}`,
      );
    }
    return [];
  });
  if (saved.length > 0) {
    ws.changes.emit({ area: 'event', type: 'events_fetched', calendarIds: saved });
  }
  return saved;
}

// what the gate gives a call for one source
interface HistorySource {
  sourceId: ExternalSourceId;
  source: CalendarSource;
  auth: Auth;
}

/**
 * One source's calendars, each from its own gap, as a job per calendar and start: the calendars it
 * saved events for. A calendar whose fetch fails is logged and left out; rejected credentials fail
 * the source, as they hold for every calendar of the account.
 */
async function fetchCalendars(
  ws: ProviderAccess,
  from: HistorySource,
  rows: CalendarRow[],
  start: Date,
  windowFrom: Date,
): Promise<CalendarId[]> {
  const fetched = await Promise.all(
    rows.map(async (calendar) => {
      // the start is in the key, as a key stands for one piece of work: a read reaching further back
      // has a gap of its own
      const key = `history:${calendar.id}:${start.toISOString()}`;
      const joins = ws.jobs.isRunning(key);
      const until = calendar.historyLoadedFrom ?? windowFrom;
      // a failure is the job's result, not its rejection: it is logged once, here or for the source
      const result = await ws.jobs.shared(key, (signal) =>
        fetchOlderCalendarEvents(ws, from, calendar, start, until, signal).then(
          (saved) => ({ saved }),
          (error: unknown) => ({ saved: false, error }),
        ),
      );
      if (joins) return [];
      if ('error' in result) {
        if (result.error instanceof IntegrationAuthError) throw result.error;
        ws.logger.error(
          `Fetching calendar history failed calendar=${calendar.id} error=${errorClass(result.error)}`,
        );
      }
      return result.saved ? [calendar.id] : [];
    }),
  );
  return fetched.flat();
}

// the selected, visible synced calendars of the read that do not reach back to `from`
function calendarsBehind(db: Db, from: Date, calendarIds?: CalendarId[]): CalendarRow[] {
  return db
    .select({
      id: calendars.id,
      sourceId: calendars.sourceId,
      externalId: calendars.externalId,
      timeZone: calendars.timeZone,
      historyLoadedFrom: calendars.historyLoadedFrom,
    })
    .from(calendars)
    .where(
      and(
        isNotNull(calendars.sourceId),
        isNotNull(calendars.externalId),
        eq(calendars.selected, true),
        eq(calendars.visible, true),
        calendarIds ? inArray(calendars.id, calendarIds) : undefined,
        or(isNull(calendars.historyLoadedFrom), gt(calendars.historyLoadedFrom, from)),
      ),
    )
    .all();
}

/**
 * One calendar's events in [start, until), page by page, then historyLoadedFrom lowered to `start`.
 * Returns whether it saved anything. Stops, keeping the pages saved, when the workspace closes.
 */
async function fetchOlderCalendarEvents(
  ws: ProviderAccess,
  { sourceId, source, auth }: HistorySource,
  calendar: CalendarRow,
  start: Date,
  until: Date,
  signal: AbortSignal,
): Promise<boolean> {
  const range = { from: start.toISOString(), until: until.toISOString() };
  let wrote = false;
  let pageToken: string | null = null;
  for (let pages = 0; pages < MAX_PAGES_PER_RUN; pages++) {
    const query: EventsQuery = pageToken === null ? range : { ...range, pageToken };
    const page = await source.getEventPage(auth, calendar.externalId!, query, { signal });
    // nothing awaits from here to the write, so an abort can't come between them
    if (signal.aborted) return wrote;
    const summary = applyEventPage(ws, sourceId, calendar.externalId!, {
      // an event the provider gave no zone takes its calendar's, as in a sync run
      events: page.events.map((event) =>
        event.timeZone === null ? { ...event, timeZone: calendar.timeZone } : event,
      ),
      cancelledIds: page.cancelledIds,
      skippedIds: page.skippedIds,
      fullPass: null,
    });
    wrote ||= summary.inserted + summary.updated + summary.removed > 0;
    pageToken = page.nextPageToken;
    if (pageToken === null) {
      // only ever lowered: another read may have fetched further back meanwhile
      ws.db
        .update(calendars)
        .set({ historyLoadedFrom: start })
        .where(
          and(
            eq(calendars.id, calendar.id),
            or(isNull(calendars.historyLoadedFrom), gt(calendars.historyLoadedFrom, start)),
          ),
        )
        .run();
      return wrote;
    }
  }
  throw new Error(`Calendar history went past ${MAX_PAGES_PER_RUN} pages`);
}
