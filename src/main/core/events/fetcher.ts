import { CalendarId, ExternalSourceId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { and, eq, gt, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { SourceType } from '@common/types';
import { consoleLogger, errorClass, Logger } from '../shared/logger';
import { EVENT_HISTORY_WINDOW_MS, MAX_PAGES_PER_RUN } from '../sync/constants';
import type { Auth } from '../integrations/auth';
import type { CalendarSource, EventsQuery } from '../integrations/providers/provider';
import type { IntegrationService } from '../integrations/service';
import { IntegrationAuthError } from '../shared/errors';
import type { SyncWriter } from '../sync/writer';
import type { MentionMove } from '../mentions/targets';
import { ChangeListener, ChangeListeners } from '../shared/changes';

// What a fetch changed beyond the events it saved: the mentions moved with instances a page gave
// to another event or start (an override adopted by its series), once that page has committed.
// The workspace rewrites the notes' links for them.
export type EventFetchChange = { type: 'mentions_moved'; mentionMoves: MentionMove[] };

type CalendarRow = typeof calendars.$inferSelect;

export interface EventFetcherOptions {
  db: BetterSQLite3Database;
  // whether the provider may be asked now, the provider and auth; rejected credentials stop the
  // integration until a reconnect, as in a run
  integrations: Pick<IntegrationService, 'forEachSource'>;
  // saves each page as a sync run does, so fetched events are linked, read-only and indexed
  writer: Pick<SyncWriter, 'applyEventPage'>;
  // the workspace closing: cancels a request in flight, and nothing is saved after it
  signal?: AbortSignal;
  logger?: Logger;
  now?: () => Date;
}

/**
 * Fetches synced calendars' events from before the window sync keeps, straight from the
 * provider's calendar source, for EventService.listForCalendar.
 *
 * Sync mirrors a calendar from EVENT_HISTORY_WINDOW_MS back. calendars.historyLoadedFrom records
 * how far back this has fetched it; null means the window alone. For a read that starts earlier,
 * each calendar's gap, from the read's start up to what it has, is listed with a bounded query
 * (timeMin/timeMax, no change token) and saved page by page through SyncWriter.applyEventPage, as
 * a sync run saves a page: matched by external id, linked, read-only and indexed. Once the last
 * page is saved, historyLoadedFrom is lowered to the read's start.
 *
 * It goes through no sync run and never touches the sync cursor, so a run cannot overwrite what it
 * recorded, and the change token stays the calendar's. A full pass after a 410 sweeps only its own
 * window, so it leaves what this saved alone. Deselecting a calendar clears historyLoadedFrom with
 * its events (SyncWriter's removeCalendar), so selecting it again fetches afresh.
 */
export class EventFetcher {
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly changes: ChangeListeners<EventFetchChange>;

  constructor(private readonly options: EventFetcherOptions) {
    this.logger = options.logger ?? consoleLogger;
    this.now = options.now ?? (() => new Date());
    this.changes = new ChangeListeners<EventFetchChange>('EventFetcher', { logger: this.logger });
  }

  // returns a function that unsubscribes the listener
  onChange(listener: ChangeListener<EventFetchChange>): () => void {
    return this.changes.add(listener);
  }

  /**
   * Brings the events of the selected, visible synced calendars (only those of `calendarIds`, when
   * given) from `from` on into the database, fetching each calendar's gap, and returns the
   * calendars it saved events for. Calendars that already reach back to `from`, and reads inside
   * the window, fetch nothing.
   *
   * Never rejects: a calendar whose fetch fails is logged and left out, and keeps its
   * historyLoadedFrom, so the next read before it tries again.
   */
  async fetchHistory(from: Date, calendarIds?: CalendarId[]): Promise<CalendarId[]> {
    const windowFrom = new Date(this.now().getTime() - EVENT_HISTORY_WINDOW_MS);
    if (from >= windowFrom) return [];
    const behind = new Map<ExternalSourceId, CalendarRow[]>();
    for (const calendar of this.calendarsBehind(from, calendarIds)) {
      behind.set(calendar.sourceId!, [...(behind.get(calendar.sourceId!) ?? []), calendar]);
    }
    if (behind.size === 0) return [];

    // every events source with a calendar behind, whatever its provider, at once and apart: one
    // that may not be asked now, or fails, does not hold up the others
    const outcomes = await this.options.integrations.forEachSource(
      SourceType.EVENTS,
      ({ sourceId, source, auth }) =>
        this.fetchCalendars(sourceId, source, auth, behind.get(sourceId)!, from, windowFrom),
      { sourceIds: [...behind.keys()], signal: this.options.signal },
    );
    return [...outcomes].flatMap(([sourceId, outcome]) => {
      if (outcome.ok) return outcome.value;
      if ('error' in outcome) {
        this.logger.error(
          `Fetching calendar history failed source=${sourceId} error=${errorClass(outcome.error)}`,
        );
      }
      return [];
    });
  }

  // One source's calendars, each from its own gap. A calendar whose fetch fails is logged and left
  // out; rejected credentials fail the source, as they hold for every calendar of the account
  private async fetchCalendars(
    sourceId: ExternalSourceId,
    source: CalendarSource,
    auth: Auth,
    rows: CalendarRow[],
    from: Date,
    windowFrom: Date,
  ): Promise<CalendarId[]> {
    const fetched = await Promise.all(
      rows.map(async (calendar) => {
        try {
          const until = calendar.historyLoadedFrom ?? windowFrom;
          const wrote = await this.fetchEvents(sourceId, source, auth, calendar, from, until);
          return wrote ? [calendar.id] : [];
        } catch (error) {
          if (error instanceof IntegrationAuthError) throw error;
          this.logger.error(
            `Fetching calendar history failed calendar=${calendar.id} error=${errorClass(error)}`,
          );
          return [];
        }
      }),
    );
    return fetched.flat();
  }

  // the selected, visible synced calendars of the read that do not reach back to `from`
  private calendarsBehind(from: Date, calendarIds?: CalendarId[]): CalendarRow[] {
    return this.options.db
      .select()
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
   * One calendar's events in [from, until), page by page, then historyLoadedFrom lowered to `from`.
   * Returns whether it saved anything. Stops, keeping the pages saved, when the workspace closes.
   */
  private async fetchEvents(
    sourceId: ExternalSourceId,
    source: CalendarSource,
    auth: Auth,
    calendar: CalendarRow,
    from: Date,
    until: Date,
  ): Promise<boolean> {
    const { db, writer, signal } = this.options;
    const range = { from: from.toISOString(), until: until.toISOString() };
    let wrote = false;
    let pageToken: string | null = null;
    for (let pages = 0; pages < MAX_PAGES_PER_RUN; pages++) {
      const query: EventsQuery = pageToken === null ? range : { ...range, pageToken };
      const page = await source.getEventPage(auth, calendar.externalId!, query, { signal });
      // nothing awaits from here to the write, so the database is still open for it
      if (signal?.aborted) return wrote;
      const summary = writer.applyEventPage(sourceId, calendar.id, {
        // an event the provider gave no zone takes its calendar's, as in a sync run
        events: page.events.map((event) =>
          event.timeZone === null ? { ...event, timeZone: calendar.timeZone } : event,
        ),
        cancelledIds: page.cancelledIds,
        skippedIds: page.skippedIds,
        fullPass: null,
      });
      wrote ||= summary.inserted + summary.updated + summary.removed > 0;
      if (summary.mentionMoves) {
        this.changes.emit({ type: 'mentions_moved', mentionMoves: summary.mentionMoves });
      }
      pageToken = page.nextPageToken;
      if (pageToken === null) {
        // only ever lowered: another read may have fetched further back meanwhile
        db.update(calendars)
          .set({ historyLoadedFrom: from })
          .where(
            and(
              eq(calendars.id, calendar.id),
              or(isNull(calendars.historyLoadedFrom), gt(calendars.historyLoadedFrom, from)),
            ),
          )
          .run();
        return wrote;
      }
    }
    throw new Error(`Calendar history went past ${MAX_PAGES_PER_RUN} pages`);
  }
}
