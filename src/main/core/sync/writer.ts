import { CalendarId, ExternalSourceId } from '@common/ids';
import { externalLinks } from '@main/db/schema/integrations';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { SearchService } from '../search/service';
import { LinkState } from '@common/types';
import { ExternalCalendar } from '../integrations/types';
import {
  EventPageItems,
  ReattachSummary,
  ReconcileItems,
  SyncSummary,
  TaskPageItems,
} from './types';
import { keepsTask } from './presence';

import { PageWrite, resynced } from './write/page-write';
import { upsertProjects, retireGoneProjects, retireEmptyProjects } from './write/projects';
import { upsertTasks, removeTasks, settle } from './write/tasks';
import {
  upsertEvents,
  discardOverrides,
  excludeOccurrences,
  removeEvents,
  touchEvents,
  sweepCalendar,
} from './write/events';
import { storeCalendars, deselectedCalendarsInUse, removeCalendar } from './write/calendars';

/**
 * The only code that writes provider-owned fields of external rows, and the link transitions sync
 * decides (upsert, remove, restore, settle, reattach, the project lifecycle). It writes the tables
 * directly, past the service guards that reject edits to synced rows. `linkedNoteId`,
 * `linkedEventId` and `favoritedAt` belong to DevBrain and are never set or cleared. A note's or
 * task's event link is moved, never dropped, when sync gives the instance it names to another
 * event or start (docs/calendar/occurrence-links.md, "Keeping refs on their occurrence"): a one-off that
 * became a series (its first occurrence), a series whose time moved (followSeriesChange), an
 * override moved to another series (followMovedOverride), a split (followSplits), and an override
 * adopted by its series (adoptSeries). The notes and tasks moved
 * are reported in `changed` (NOTE, TASK). User actions such as detach, archive and disconnect
 * write their own part (see "Who writes mirrored rows" in docs/integrations/tech-design.md).
 *
 * Each call is one SQLite transaction, search index writes included. better-sqlite3 nests
 * transactions as savepoints, so the engine can wrap a call in its own transaction to save the
 * cursor alongside the page.
 */
export class SyncWriter {
  constructor(
    private readonly db: BetterSQLite3Database,
    private readonly search: SearchService,
    // the time written to links; injected in tests, so it can match the syncers' clock
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Applies one page: projects first, then tasks parents first, then removals. A task sync does not
   * keep (`keepsTask`: no longer assigned to the viewer, or hidden while open) is removed like one
   * in `removedIds`. The `last` page of a run's walk, once every page is applied, then retires the
   * projects left with no synced tasks (`retireEmptyProjects`), so a project whose issues all left
   * goes in the same run as they do, not at the next reconcile pass.
   */
  applyTaskPage(
    sourceId: ExternalSourceId,
    page: TaskPageItems,
    { last = false }: { last?: boolean } = {},
  ): SyncSummary {
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      const kept = page.tasks.filter(keepsTask);
      upsertProjects(write, page.projects, kept);
      upsertTasks(write, kept);
      removeTasks(write, [
        ...page.removedIds,
        ...page.tasks.filter((task) => !keepsTask(task)).map((task) => task.externalId),
      ]);
      if (last) retireEmptyProjects(write);
      return write.finish();
    });
  }

  /**
   * Applies a reconcile pass, in one transaction, in this order:
   *
   * 1. What the pass resolved, as a page: found and kept (`keepsTask`) is upserted (a completion,
   *    or a restore of a removed link); reassigned, hidden while open, or gone is removed.
   * 2. Settle: synced task links closed before `settleBefore` stop being watched.
   * 3. Project lifecycle, on the state after 1: a synced project that is gone
   *    (`retireGoneProjects`), or has no synced tasks left (`retireEmptyProjects`), is detached
   *    when it still holds local or detached tasks, and archived with its link `removed` otherwise.
   */
  applyReconcile(
    sourceId: ExternalSourceId,
    items: ReconcileItems,
    { settleBefore }: { settleBefore: Date },
  ): SyncSummary {
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      // 1.
      const kept = items.tasks.filter(keepsTask);
      upsertProjects(write, items.projects, kept);
      upsertTasks(write, kept);
      removeTasks(write, [
        ...items.gone,
        ...items.tasks.filter((task) => !keepsTask(task)).map((task) => task.externalId),
      ]);
      // 2.
      settle(write, settleBefore);
      // 3. gone first: their synced tasks move out, so the empty check doesn't find them again
      retireGoneProjects(write, items.goneProjects);
      retireEmptyProjects(write);
      return write.finish();
    });
  }

  /**
   * Hands detached tasks back to sync and overwrites them with the provider's copy. Returns null,
   * having written nothing, when `rootExternalId` is no longer detached.
   *
   * 1. Move the detached links of `items.tasks` to `synced`. Their externalUpdatedAt is cleared,
   *    since the local copy may differ from the provider's at any updatedAt and the unchanged
   *    check would otherwise skip it.
   * 2. A synced task has no local children, so the `leftDetached` tasks under one of them become
   *    top-level.
   * 3. Upsert the projects and tasks as a page does: provider-owned fields are overwritten, and
   *    links, the task note and favoritedAt are kept.
   */
  reattachTasks(
    sourceId: ExternalSourceId,
    rootExternalId: string,
    items: Pick<TaskPageItems, 'tasks' | 'projects'>,
    leftDetached: string[],
  ): ReattachSummary | null {
    return this.db.transaction((tx) => {
      const detached = and(
        eq(externalLinks.sourceId, sourceId),
        eq(externalLinks.state, LinkState.DETACHED),
      );
      const root = tx
        .select({ id: externalLinks.id })
        .from(externalLinks)
        .where(and(detached, eq(externalLinks.externalId, rootExternalId)))
        .get();
      if (!root) return null;

      // 1.
      const reattached = tx
        .update(externalLinks)
        .set({ ...resynced(), externalUpdatedAt: new Date(0) })
        .where(
          and(
            detached,
            inArray(
              externalLinks.externalId,
              items.tasks.map((task) => task.externalId),
            ),
          ),
        )
        .returning({ taskId: externalLinks.taskId })
        .all()
        .map((link) => link.taskId!);

      // 2.
      const stayed = tx
        .select({ taskId: externalLinks.taskId })
        .from(externalLinks)
        .where(and(detached, inArray(externalLinks.externalId, leftDetached)));
      const promoted = tx
        .update(tasks)
        .set({ parentTaskId: null })
        .where(and(inArray(tasks.id, stayed), inArray(tasks.parentTaskId, reattached)))
        .returning({ id: tasks.id })
        .all()
        .map((task) => task.id);

      // 3.
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      upsertProjects(write, items.projects, items.tasks);
      upsertTasks(write, items.tasks);
      return { ...write.finish(), reattached, promoted };
    });
  }

  /**
   * Applies one page of events, all from the calendar whose row is `calendarId`. The calendar's
   * row itself is kept current by applyCalendarList, at the start of each run.
   *
   * 1. Upsert the live events, series before their overrides. An override (a moved or edited
   *    occurrence of a series) is its own row, pointed at its series. A series that is new here
   *    adopts what came before it: overrides, and cancelled occurrences parked for it.
   * 2. Record the cancelled occurrences against their series, or park them until it arrives.
   * 3. Remove what was cancelled or deleted, by the removal rule.
   * 4. On a page of a full pass, also move lastSyncedAt on the links of the events it listed but
   *    could not read (`skippedIds`), and on the pass's last page remove what no page of it listed
   *    (see sweepCalendar).
   *
   * A page of a full pass writes no lastSyncedAt earlier than the pass's start, even when the
   * clock has been set back since the pass started, so what it lists can never look unlisted.
   *
   * No rule text is edited: a series' rule stays as the provider wrote it, and what it no longer
   * has is in event_exceptions and its overrides (EventService reads it as exdates).
   */
  applyEventPage(
    sourceId: ExternalSourceId,
    calendarId: CalendarId,
    page: EventPageItems,
  ): SyncSummary {
    const now = this.now();
    const pass = page.fullPass;
    const time = pass && now < pass.startedAt ? pass.startedAt : now;
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, time);
      // 1.
      upsertEvents(
        write,
        calendarId,
        page.events.filter((event) => !event.cancelled),
      );
      // 2.
      const cancelled = page.events.filter((event) => event.cancelled);
      excludeOccurrences(write, cancelled);
      // 3. an override the provider dropped with its series' change goes; a cancelled occurrence that had been moved or edited
      // has a row of its own, which goes as any cancelled event
      const rest = discardOverrides(write, page.cancelledIds);
      removeEvents(write, [...rest, ...cancelled.map((event) => event.externalId)]);
      // 4.
      if (pass) {
        touchEvents(write, page.skippedIds);
        if (pass.last) sweepCalendar(write, calendarId, pass);
      }
      return write.finish();
    });
  }

  /**
   * Stores the calendars a provider listed for an events source as rows of the calendars table.
   * New ones are inserted; existing ones get their name, colour, zone and primary flag, with their
   * selection and visibility left alone. A source's first listing selects its primary calendar, so
   * a new source syncs it without being asked; a calendar that appears later starts unselected. A
   * row the provider no longer lists is kept. `'calendar'` is in `changed` when a row was inserted
   * or changed.
   */
  applyCalendarList(sourceId: ExternalSourceId, listed: ExternalCalendar[]): SyncSummary {
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      storeCalendars(write, listed);
      return write.finish();
    });
  }

  /**
   * Removes the events of the source's deselected calendars (CalendarService.setSelected) by the
   * removal rule, with what is parked for them: every unselected calendar that still has synced
   * events or parked cancellations. Their cursor progress must go in the same transaction, so
   * selecting one again is a full pass that brings its events back (EventSyncer saves a cursor
   * without it alongside).
   */
  removeDeselectedCalendars(sourceId: ExternalSourceId): SyncSummary {
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      for (const calendar of deselectedCalendarsInUse(write)) removeCalendar(write, calendar.id);
      return write.finish();
    });
  }

  /**
   * Takes a deselected calendar's events out of scope by the removal rule, and forgets the
   * cancelled occurrences parked for it and how far back its history was fetched, so selecting it
   * again starts clean.
   */
  removeCalendarEvents(sourceId: ExternalSourceId, calendarId: CalendarId): SyncSummary {
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      removeCalendar(write, calendarId);
      return write.finish();
    });
  }

  /** archives the synced tasks behind these ids and marks their links `removed` */
  removeTasks(sourceId: ExternalSourceId, externalIds: string[]): SyncSummary {
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      removeTasks(write, externalIds);
      return write.finish();
    });
  }
}
