import {
  CalendarId,
  EventId,
  ExternalLinkId,
  ExternalSourceId,
  ProjectId,
  TaskId,
  generateId,
} from '@common/ids';
import {
  externalEventExceptions,
  externalLinks,
  externalSources,
  integrations,
} from '@main/db/schema/integrations';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
  SQL,
} from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { alias } from 'drizzle-orm/sqlite-core';
import { SearchService } from '../search/service';
import {
  AllDayDates,
  EventResponse,
  OriginalStart,
  LinkState,
  Project,
  ProjectStatus,
  Provider,
  SyncEntityType,
  Task,
  TaskStatus,
} from '@common/types';
import {
  ExternalCalendar,
  ExternalEvent,
  ExternalProject,
  ExternalTask,
} from '../integrations/types';
import {
  eventLinkMetadataSchema,
  projectLinkMetadataSchema,
  taskLinkMetadataSchema,
} from '../integrations/schema';
import { hasLinkInState } from '../integrations/refs';
import { datesSpanning, toDateString } from '../shared/dates';
import { jsonList, type Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';
import {
  EventPageItems,
  FullPass,
  ReattachSummary,
  ReconcileItems,
  StoredLink,
  SyncSummary,
  TaskPageItems,
} from './types';
import { keepsTask } from './presence';
import {
  addLinkChanges,
  firstOccurrenceStart,
  isLinked,
  linkedStarts,
  LinkChanges,
  moveRefs,
  noLinkChanges,
  shiftRefs,
} from '../events/refs';
import { withAllDayDates, type EventRow } from '../events/model';
import { movedStarts, slotOf } from '../events/service';
import { originalStartToDate, originalStartOf } from '@common/original-starts';
import { onlyEndChanged, seriesHasStart, startsAfterEnd } from '../events/recurrence';

const DAY_MS = 24 * 60 * 60 * 1000;
// how far apart the old and new series' last changes may be for a split (followSplits): Google
// writes both at once, and an app making the two requests itself a few seconds apart
const SPLIT_WINDOW_MS = 10 * 60 * 1000;
type Link = StoredLink;
// what an update writes to a link: the provider's fields, and synced again
type LinkSet = Partial<Link>;
type TaskFields = ReturnType<typeof taskFields>;
type EventFields = ReturnType<typeof eventFields>;
// what upsertEvents reads of an event already stored, before it writes the provider's fields over it
type StoredEvent = AllDayDates & {
  // the calendar's answer to the invitation, for the unchanged check
  response: EventResponse | null;
  // whether it repeats, and the original start it is named by (instanceStart, and a one-off that
  // became a series)
  recurrenceRule: string | null;
  originalStartAt: OriginalStart | null;
  // the series an override was in, to tell one moved to another series
  seriesId: EventId | null;
  // a series' timing and zone, to tell when its time changed (followSeriesChange): as withAllDayDates reads
  // it, an all-day one's instants worked out from its dates
  startAt: Date;
  endAt: Date;
  // and allDay, startDate and endDate (AllDayDates)
  timeZone: string | null;
};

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
      write.upsertProjects(page.projects, kept);
      write.upsertTasks(kept);
      write.removeTasks([
        ...page.removedIds,
        ...page.tasks.filter((task) => !keepsTask(task)).map((task) => task.externalId),
      ]);
      if (last) write.retireEmptyProjects();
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
      write.upsertProjects(items.projects, kept);
      write.upsertTasks(kept);
      write.removeTasks([
        ...items.gone,
        ...items.tasks.filter((task) => !keepsTask(task)).map((task) => task.externalId),
      ]);
      // 2.
      write.settle(settleBefore);
      // 3. gone first: their synced tasks move out, so the empty check doesn't find them again
      write.retireGoneProjects(items.goneProjects);
      write.retireEmptyProjects();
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
      write.upsertProjects(items.projects, items.tasks);
      write.upsertTasks(items.tasks);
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
      write.upsertEvents(
        calendarId,
        page.events.filter((event) => !event.cancelled),
      );
      // 2.
      const cancelled = page.events.filter((event) => event.cancelled);
      write.excludeOccurrences(cancelled);
      // 3. an override the provider dropped with its series' change goes; a cancelled occurrence that had been moved or edited
      // has a row of its own, which goes as any cancelled event
      const rest = write.discardOverrides(page.cancelledIds);
      write.removeEvents([...rest, ...cancelled.map((event) => event.externalId)]);
      // 4.
      if (pass) {
        write.touchEvents(page.skippedIds);
        if (pass.last) write.sweepCalendar(calendarId, pass);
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
      write.storeCalendars(listed);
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
      for (const calendar of write.deselectedCalendarsInUse()) write.removeCalendar(calendar.id);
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
      write.removeCalendar(calendarId);
      return write.finish();
    });
  }

  /** archives the synced tasks behind these ids and marks their links `removed` */
  removeTasks(sourceId: ExternalSourceId, externalIds: string[]): SyncSummary {
    return this.db.transaction((tx) => {
      const write = new PageWrite(tx, this.search, sourceId, this.now());
      write.removeTasks(externalIds);
      return write.finish();
    });
  }
}

// whether a calendar is selected when its source's calendars are first listed: the account's own
export function selectedOnFirstListing(calendar: ExternalCalendar): boolean {
  return calendar.primary;
}

/**
 * One writer call's work, inside its transaction. The upsert and remove methods write rows and
 * keep count as they go; `finish` does the deferred writes and returns the summary. Every query
 * is scoped to `sourceId`.
 */
class PageWrite {
  private readonly provider: Provider;
  private inserted = 0;
  private updated = 0;
  private removed = 0;
  private readonly changed = new Set<SyncEntityType>();
  // links whose remote item is unchanged: only lastSyncedAt moves, in one update before the call
  // ends. A full pass's sweep reads lastSyncedAt to tell what the pass listed, so an unchanged item
  // must be recorded here, never skipped
  private readonly touched: ExternalLinkId[] = [];

  constructor(
    private readonly tx: Db,
    private readonly search: SearchService,
    private readonly sourceId: ExternalSourceId,
    // written to every link the call writes or touches, as lastSyncedAt
    private readonly now: Date,
  ) {
    // the provider is stamped on new links, so it is read once; an unknown source fails the call
    const source = tx
      .select({ provider: integrations.provider })
      .from(externalSources)
      .innerJoin(integrations, eq(integrations.id, externalSources.integrationId))
      .where(eq(externalSources.id, sourceId))
      .get();
    if (!source) throw new NotFoundError(sourceId);
    this.provider = source.provider;
  }

  /**
   * Upserts the page's projects by the link-state table. Runs before `upsertTasks`, so the tasks
   * in the same page can find their project.
   *
   * A project is mirrored for the tasks sync keeps (`tasks`, those being written alongside): one
   * that none of them is in is not brought in, nor back. A provider reports the project of every
   * task it lists, including tasks sync then takes out (hidden while open, reassigned): Linear's
   * archived issues of a deleted project still name it. Mirroring it then would only add an empty
   * project, or revive a removed or detached one, for the lifecycle to retire again. A project
   * already synced is still refreshed, whatever brought it.
   *
   * 1. Look up the existing links for every project in one query.
   * 2. Per project: no link → insert, if a kept task is in it; synced and unchanged → touch only;
   *    synced and changed → update; removed or detached → update and restore, if a kept task is in
   *    it. A project is only ever detached by sync, when it left scope still holding the user's
   *    tasks, so it is reattached the moment one of its tasks returns.
   * 3. Index everything inserted or updated in one batch.
   */
  upsertProjects(items: ExternalProject[], tasks: readonly ExternalTask[]): void {
    // the projects the kept tasks are in: the only ones brought in or back
    const projectsWithKeptTasks = new Set(
      tasks.map((task) => task.projectExternalId).filter((id) => id != null),
    );
    // 1. existing links, by external id
    const links = this.findLinks(items.map((item) => item.externalId));
    const written: Project[] = [];

    for (const item of items) {
      const link = links.get(item.externalId);
      if (!projectsWithKeptTasks.has(item.externalId) && link?.state !== LinkState.SYNCED) continue;
      // what both the insert and the update write to the link
      const linkFields = {
        ...this.linkFields(item, null),
        metadata: projectLinkMetadataSchema.parse({ statusLabel: item.statusLabel }),
      };

      // 2a. never seen: insert the project, then its link
      if (!link) {
        const project = this.tx
          .insert(projects)
          .values({ ...projectFields(item), createdAt: item.createdAt })
          .returning()
          .get();
        this.tx
          .insert(externalLinks)
          .values({ ...linkFields, ...this.newLink(), projectId: project.id })
          .run();
        this.inserted += 1;
        written.push(project);
        continue;
      }

      const projectId = entityId(link, 'projectId');
      // 2b. unchanged: the row is not written, so updatedAt stays put; lastSyncedAt moves in finish
      if (link.state === LinkState.SYNCED && !isNewer(item, link)) {
        this.touched.push(link.id);
        continue;
      }

      // 2c. remote changed, or a removed or detached project came back: write the provider-owned
      // fields and unarchive (a synced row is never archived), then mark the link synced again.
      // A detached project's local and detached tasks stay in it; its link is reused, so there is
      // no duplicate
      const project = this.tx
        .update(projects)
        .set({ ...projectFields(item), archivedAt: null })
        .where(eq(projects.id, projectId))
        .returning()
        .get();
      this.tx
        .update(externalLinks)
        .set({ ...linkFields, ...resynced() })
        .where(eq(externalLinks.id, link.id))
        .run();
      this.updated += 1;
      written.push(project);
    }

    // 3. re-index what was written, and tell the renderer to refetch projects
    this.search.indexProjects(written);
    if (written.length > 0) this.changed.add(SyncEntityType.PROJECT);
  }

  /**
   * Upserts the page's tasks by the link-state table, after `upsertProjects`.
   *
   * 1. Look up the links of the page's tasks and of their parents, and the local ids of their
   *    projects, in one query each.
   * 2. Walk the tasks parents first, resolving each one's parent and project, then: no link →
   *    insert; detached → skip; synced and unchanged → touch only; otherwise → update and restore.
   *    A new task's id is made here, so a child later in the walk can point at it.
   * 3. Insert the new tasks, then their links, a statement each (per chunk), before the updates:
   *    an updated task may now point at a parent that is new in this page.
   * 4. Update the changed and restored tasks and their links, one row at a time.
   * 5. Re-parent children from earlier pages whose parent was inserted or restored here.
   * 6. Index everything inserted or updated in one batch.
   */
  upsertTasks(items: ExternalTask[]): void {
    // 1. parents' links too, so a child can find a parent mirrored in an earlier page
    const links = this.findLinks([
      ...items.map((item) => item.externalId),
      ...items.flatMap((item) => item.parentExternalId ?? []),
    ]);
    const projectIds = this.syncedProjectIds(items.flatMap((item) => item.projectExternalId ?? []));
    // external ids of the parents that became synced in this call, whose children in earlier
    // pages may be waiting
    const arrived = new Set<string>();
    const newTasks: (TaskFields & { id: TaskId; createdAt: Date })[] = [];
    const newLinks: Link[] = [];
    const changes: { taskId: TaskId; linkId: ExternalLinkId; fields: TaskFields; link: LinkSet }[] =
      [];

    // 2. parents first, so a parent in this page is already resolved when its children come up
    for (const item of parentsFirst(items)) {
      const link = links.get(item.externalId);
      // a parent that is not mirrored (or not synced) leaves the child top-level; its key and
      // title stay in the link metadata for display, and its id lets it adopt the child later
      const parent = item.parentExternalId ? links.get(item.parentExternalId) : undefined;
      const fields = taskFields(item, {
        parentTaskId: parent?.state === LinkState.SYNCED ? parent.taskId : null,
        projectId: item.projectExternalId ? (projectIds.get(item.projectExternalId) ?? null) : null,
      });
      const linkFields = {
        ...this.linkFields(item, item.key),
        metadata: taskLinkMetadataSchema.parse({
          statusLabel: item.statusLabel,
          priorityLabel: item.priorityLabel,
          parentExternalId: item.parentExternalId,
          parentKey: item.parentKey,
          parentTitle: item.parentTitle,
        }),
      };

      // 2a. never seen: a new task and link; it may be the parent children are waiting for
      if (!link) {
        const taskId = generateId('task');
        const newLink: Link = {
          ...linkFields,
          ...this.newLink(),
          id: generateId('externalLink'),
          taskId,
          projectId: null,
          eventId: null,
          removedAt: null,
          settledAt: null,
        };
        newTasks.push({ ...fields, id: taskId, createdAt: item.createdAt });
        newLinks.push(newLink);
        // later children in this page resolve their parent from the map
        links.set(item.externalId, newLink);
        arrived.add(item.externalId);
        continue;
      }

      const taskId = entityId(link, 'taskId');
      // 2b. detached: the user's own now, so sync leaves it alone
      if (link.state === LinkState.DETACHED) continue;
      // 2c. unchanged: the row is not written, so updatedAt stays put; lastSyncedAt moves in finish
      if (link.state === LinkState.SYNCED && !isNewer(item, link)) {
        this.touched.push(link.id);
        continue;
      }

      // 2d. remote changed, or a removed task came back: written in 4. A restored task can adopt
      // children too, and later children here see it as synced
      const linkSet = { ...linkFields, ...resynced() };
      changes.push({ taskId, linkId: link.id, fields, link: linkSet });
      if (link.state === LinkState.REMOVED) arrived.add(item.externalId);
      links.set(item.externalId, { ...link, ...linkSet });
    }

    // 3. a multi-row insert checks its foreign keys at the end, so a child may come in the same
    // statement as its parent
    const inserted: Task[] = [];
    for (const chunk of chunks(newTasks)) {
      inserted.push(...this.tx.insert(tasks).values(chunk).returning().all());
    }
    for (const chunk of chunks(newLinks)) this.tx.insert(externalLinks).values(chunk).run();
    this.inserted += newTasks.length;

    // 4. provider-owned fields are written and the row unarchived (a synced row is never
    // archived); the link is marked synced again
    const updated: Task[] = [];
    for (const { taskId, linkId, fields, link } of changes) {
      const task = this.tx
        .update(tasks)
        .set({ ...fields, archivedAt: null })
        .where(eq(tasks.id, taskId))
        .returning()
        .get();
      this.tx.update(externalLinks).set(link).where(eq(externalLinks.id, linkId)).run();
      updated.push(task);
    }
    this.updated += changes.length;

    // 5. re-parenting only moves parentTaskId, so the adopted children need no re-index
    this.updated += this.adoptChildren(arrived);
    // 6. re-index what was written, and tell the renderer to refetch tasks
    const written = [...inserted, ...updated];
    this.search.indexTasks(written);
    if (written.length > 0) this.changed.add(SyncEntityType.TASK);
  }

  /**
   * Takes the tasks behind these ids out of scope.
   *
   * 1. Find their synced task links; other ids (detached, already removed, never mirrored) are
   *    ignored.
   * 2. Archive the tasks and mark their links `removed`.
   * 3. Make their sub-issues that stay (still synced) top-level: a synced task sits under a synced
   *    parent or none, as upsertTasks writes it. A provider can remove a parent and keep its
   *    sub-issues (Linear's parent reassigned away, GitHub's parent deleted). Each child's link
   *    keeps the parent's id, so adoptChildren puts it back if the parent returns.
   * 4. Drop the tasks from search.
   */
  removeTasks(externalIds: string[]): void {
    if (externalIds.length === 0) return;

    // 1. only synced links: a detached task is the user's own and never moves to removed
    const links = this.tx
      .select({ id: externalLinks.id, taskId: externalLinks.taskId })
      .from(externalLinks)
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          inArray(externalLinks.externalId, externalIds),
          eq(externalLinks.state, LinkState.SYNCED),
          isNotNull(externalLinks.taskId),
        ),
      )
      .all();
    if (links.length === 0) return;

    // 2. archived, not deleted, so an issue that comes back keeps its notes and links. Linked notes
    // are left as they are: they are the user's, and the task may well return
    const taskIds = links.map((link) => link.taskId!);
    this.tx.update(tasks).set({ archivedAt: this.now }).where(inArray(tasks.id, taskIds)).run();
    this.tx
      .update(externalLinks)
      .set({ state: LinkState.REMOVED, removedAt: this.now })
      .where(
        inArray(
          externalLinks.id,
          links.map((link) => link.id),
        ),
      )
      .run();
    // 3. sub-issues removed in this call are archived above, so only those that stay move
    this.updated += this.tx
      .update(tasks)
      .set({ parentTaskId: null })
      .where(
        and(
          inArray(tasks.parentTaskId, taskIds),
          isNull(tasks.archivedAt),
          hasLinkInState('task', tasks.id, LinkState.SYNCED),
        ),
      )
      .run().changes;
    // 4. removed rows are no longer searchable; a restore re-indexes them
    this.search.removeFromIndex(taskIds);
    this.removed += taskIds.length;
    this.changed.add(SyncEntityType.TASK);
  }

  /**
   * Marks synced task links closed before `before` as settled, so reconcile stops watching them.
   * A completed task closed at its completedAt. A cancelled one keeps no close time, so its
   * provider's updatedAt stands in: the issue changed when it was cancelled, so an issue unchanged
   * since `before` was cancelled before it too. A reopened issue comes back through the
   * incremental pull, whose update clears settledAt.
   */
  settle(before: Date): void {
    // per link, one seek on the tasks primary key
    const closedBefore = this.tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.id, externalLinks.taskId),
          or(
            and(eq(tasks.status, TaskStatus.COMPLETED), lt(tasks.completedAt, before)),
            and(
              eq(tasks.status, TaskStatus.CANCELLED),
              lt(externalLinks.externalUpdatedAt, before),
            ),
          ),
        ),
      );
    // links only: the task rows and their updatedAt are not written
    this.tx
      .update(externalLinks)
      .set({ settledAt: this.now })
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          eq(externalLinks.state, LinkState.SYNCED),
          isNull(externalLinks.settledAt),
          exists(closedBefore),
        ),
      )
      .run();
  }

  /**
   * The project lifecycle, for projects the provider no longer has: deleted (trashed) or
   * permanently deleted, as a reconcile pass's lookup found them.
   *
   * 1. Find this source's synced projects among `goneExternalIds`. Usually none, and nothing else
   *    runs.
   * 2. Their synced tasks follow the provider, which no longer has the project, so they lose it.
   *    (Tasks that moved elsewhere were already moved by the upsert.)
   * 3. Retire each (`retire`).
   */
  retireGoneProjects(goneExternalIds: string[]): void {
    if (goneExternalIds.length === 0) return;
    // 1.
    const gone = this.tx
      .select(this.retiringColumns)
      .from(externalLinks)
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          eq(externalLinks.state, LinkState.SYNCED),
          isNotNull(externalLinks.projectId),
          inArray(externalLinks.externalId, goneExternalIds),
        ),
      )
      .all();
    if (gone.length === 0) return;

    // 2. a synced task cannot live in a local or archived project; one statement for them all
    const moved = this.tx
      .update(tasks)
      .set({ projectId: null })
      .where(
        syncedTasksWhere(
          inArray(
            tasks.projectId,
            gone.map((link) => link.projectId!),
          ),
        ),
      )
      .run().changes;
    if (moved > 0) this.changed.add(SyncEntityType.TASK);
    // 3.
    this.retire(gone);
  }

  /**
   * The project lifecycle, for projects left with no synced tasks: all of them moved out, were
   * taken out (reassigned, deleted, archived while open), or lost the project, as Linear's issues
   * do when the project is deleted. Runs after the call's task changes, so "no synced tasks" is
   * read on the final state: at the end of a reconcile pass, and on the last page of a run's walk,
   * once every page is applied (never between pages, where a project can look empty while its
   * tasks move).
   *
   * 1. Find this source's synced projects with no live synced task in them, in one query. Usually
   *    none, and nothing else runs.
   * 2. Retire each (`retire`).
   */
  retireEmptyProjects(): void {
    // 1. served by idx_external_links_source_id_state, with one seek per project for its tasks
    const empty = this.tx
      .select(this.retiringColumns)
      .from(externalLinks)
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          eq(externalLinks.state, LinkState.SYNCED),
          isNotNull(externalLinks.projectId),
          notExists(
            this.tx
              .select({ id: tasks.id })
              .from(tasks)
              .where(syncedTasksWhere(eq(tasks.projectId, externalLinks.projectId))),
          ),
        ),
      )
      .all();
    // 2.
    if (empty.length > 0) this.retire(empty);
  }

  // what retiring a project reads of its link
  private readonly retiringColumns = {
    id: externalLinks.id,
    projectId: externalLinks.projectId,
  };

  /**
   * Retires synced projects that left scope, gone or empty: one still holding local or detached
   * tasks is detached, a normal local project where the user's own tasks keep their home. Any other
   * one is archived, not deleted, so notes filed under it keep their link, and its link is marked
   * `removed`.
   */
  private retire(links: { id: ExternalLinkId; projectId: ProjectId | null }[]): void {
    const archived: ProjectId[] = [];
    for (const link of links) {
      const projectId = link.projectId!;
      // live tasks that are not synced are local or detached; a removed task is archived
      const keeps = this.tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            eq(tasks.projectId, projectId),
            isNull(tasks.archivedAt),
            sql`NOT ${hasLinkInState('task', tasks.id, LinkState.SYNCED)}`,
          ),
        )
        .limit(1)
        .get();
      if (keeps) {
        this.tx
          .update(externalLinks)
          .set({ state: LinkState.DETACHED })
          .where(eq(externalLinks.id, link.id))
          .run();
      } else {
        this.tx
          .update(projects)
          .set({ archivedAt: this.now })
          .where(eq(projects.id, projectId))
          .run();
        this.tx
          .update(externalLinks)
          .set({ state: LinkState.REMOVED, removedAt: this.now })
          .where(eq(externalLinks.id, link.id))
          .run();
        archived.push(projectId);
        this.removed += 1;
      }
      this.changed.add(SyncEntityType.PROJECT);
    }

    // archived projects are no longer searchable; a restore re-indexes them
    this.search.removeFromIndex(archived);
  }

  /**
   * Upserts live events by the link-state table, all into one calendar.
   *
   * 1. Look up the links of the events, and of the series of their overrides, in one query.
   * 2. Walk the series first, so an override finds a series that is new in this page. Per event:
   *    no link → insert; synced and unchanged → touch only; otherwise (changed, removed, or
   *    detached: a copy a disconnect kept) → update and mark synced again. Unchanged is the provider's updatedAt not being newer and
   *    the calendar's own answer to the invitation (`response`) being the one stored: Google's
   *    `updated` covers "the main event data", which may leave out an attendee's answer. An
   *    override points at its series' row, if mirrored. A new event's id is made here, so an
   *    override later in the walk can point at it.
   * 3. Insert the new events, then their links, a statement each (per chunk), before the updates:
   *    an updated override may now point at a series that is new in this page.
   * 4. Update the changed and restored events and their links, one row at a time, following a
   *    series' change (followSeriesChange) and an override moved to another series
   *    (followMovedOverride).
   * 5. Every series inserted or restored here adopts what came before it, and a series split in
   *    two moves its later links to the new one (followSplits).
   * 6. Index everything inserted or updated in one batch.
   */
  upsertEvents(calendarId: CalendarId, items: ExternalEvent[]): void {
    // 1.
    const links = this.findLinks([
      ...items.map((item) => item.externalId),
      ...items.flatMap((item) => item.recurringEventExternalId ?? []),
    ]);
    const stored = this.storedEvents(
      items.flatMap((item) => links.get(item.externalId)?.eventId ?? []),
    );
    const arrived = new Map<string, EventId>();
    const newEvents: (EventFields & { id: EventId; createdAt: Date })[] = [];
    const newLinks: Link[] = [];
    const changes: {
      eventId: EventId;
      linkId: ExternalLinkId;
      fields: EventFields;
      link: LinkSet;
      // a copy a disconnect kept, synced again by this write
      reattached: boolean;
    }[] = [];

    // 2.
    for (const item of seriesFirst(items)) {
      const link = links.get(item.externalId);
      const series = item.recurringEventExternalId
        ? links.get(item.recurringEventExternalId)
        : undefined;
      const fields = eventFields(item, calendarId, series?.eventId ?? null);
      const linkFields = {
        ...this.linkFields(item, null),
        metadata: eventLinkMetadataSchema.parse({
          calendarId: item.calendarId,
          recurringEventExternalId: item.recurringEventExternalId,
        }),
      };

      // 2a. never seen: a new event and link; a series may have overrides waiting
      if (!link) {
        const eventId = generateId('event');
        const newLink: Link = {
          ...linkFields,
          ...this.newLink(),
          id: generateId('externalLink'),
          taskId: null,
          projectId: null,
          eventId,
          removedAt: null,
          settledAt: null,
        };
        newEvents.push({ ...fields, id: eventId, createdAt: item.createdAt });
        newLinks.push(newLink);
        // later overrides in this page resolve their series from the map
        links.set(item.externalId, newLink);
        if (item.recurrenceRule !== null) arrived.set(item.externalId, eventId);
        continue;
      }

      const eventId = entityId(link, 'eventId');
      // 2b. detached: a copy a disconnect kept, listed again now its account is connected again
      // (findLinks). It goes back to syncing, written in 4 as the provider has it: events are
      // only ever detached by a disconnect, and the provider's are read-only
      // 2c. unchanged: the row is not written, so updatedAt stays put; lastSyncedAt moves in finish
      if (
        link.state === LinkState.SYNCED &&
        !isNewer(item, link) &&
        stored.get(eventId)?.response === item.response
      ) {
        this.touched.push(link.id);
        continue;
      }

      // 2d. remote changed, or a cancelled event came back: written in 4
      const linkSet = { ...linkFields, ...resynced() };
      changes.push({
        eventId,
        linkId: link.id,
        fields,
        link: linkSet,
        reattached: link.state === LinkState.DETACHED,
      });
      links.set(item.externalId, { ...link, ...linkSet });
      if (link.state !== LinkState.SYNCED && item.recurrenceRule !== null) {
        arrived.set(item.externalId, eventId);
      }
    }

    // 3. a multi-row insert checks its foreign keys at the end, so an occurrence may come in the
    // same statement as its series
    const inserted: EventRow[] = [];
    for (const chunk of chunks(newEvents)) {
      inserted.push(...this.tx.insert(events).values(chunk).returning().all().map(withAllDayDates));
    }
    for (const chunk of chunks(newLinks)) this.tx.insert(externalLinks).values(chunk).run();
    this.inserted += newEvents.length;

    // 4. provider-owned fields are written, then the link is marked synced again, which shows the
    // event on the calendar again. An instance keeps the original start it is named by (instanceStart)
    const updated: EventRow[] = [];
    const cut: EventRow[] = [];
    const moved: [EventId, EventId][] = [];
    // the rows this page writes: a kept series leaves its occurrences among them alone
    const inPage = new Set(changes.map((change) => change.eventId));
    for (const { eventId, linkId, fields, link, reattached } of changes) {
      const was = stored.get(eventId)!;
      if (reattached) this.dropOwnOccurrences(eventId, inPage);
      // a series that no longer repeats keeps its occurrences, from the row as it was
      const former =
        was.recurrenceRule !== null && fields.recurrenceRule === null
          ? this.tx.select().from(events).where(eq(events.id, eventId)).get()
          : undefined;
      const formerSeries = former && withAllDayDates(former);
      const event = withAllDayDates(
        this.tx
          .update(events)
          .set({ ...fields, originalStartAt: instanceStart(fields, was) })
          .where(eq(events.id, eventId))
          .returning()
          .get(),
      );
      // a one-off that became a series: its links go with its instance, now the first occurrence
      if (was.recurrenceRule === null && event.recurrenceRule !== null) {
        const first = firstOccurrenceStart(event);
        this.linksMoved(
          moveRefs(
            this.tx,
            { eventId, originalStart: was.originalStartAt! },
            { eventId, originalStart: first },
          ),
        );
      }
      if (formerSeries) this.followRuleDropped(formerSeries, event);
      // a series still repeating whose time or rule changed
      if (was.recurrenceRule !== null && event.recurrenceRule !== null) {
        if (this.followSeriesChange(was, event)) cut.push(event);
      }
      // an override the provider moved to another series
      if (was.seriesId !== null && event.seriesId !== was.seriesId) {
        this.followMovedOverride(was, event);
        if (event.seriesId !== null) moved.push([was.seriesId, event.seriesId]);
      }
      this.tx.update(externalLinks).set(link).where(eq(externalLinks.id, linkId)).run();
      updated.push(event);
    }
    this.updated += changes.length;

    // 5.
    this.adoptSeries(arrived);
    this.followSplits(
      inserted.filter((event) => event.recurrenceRule !== null),
      cut,
      moved,
    );
    // 6.
    const written = [...inserted, ...updated];
    this.search.indexEvents(written);
    if (written.length > 0) this.changed.add(SyncEntityType.EVENT);
  }

  /**
   * A synced series that no longer repeats (the provider dropped its rule) is its first occurrence
   * now, a one-off named by its start (instanceStart), as EventService makes one that loses its
   * rule. Google discards every exception of a series that loses its rule, as of any change after
   * which their starts are no longer occurrences (followSeriesChange): its overrides arrive as
   * cancelled ids (discardOverrides). Unlike a local series, whose other occurrences the user
   * removed and whose links go with them, the links to a synced series' occurrences are kept: the
   * user didn't remove them. In the same transaction:
   *
   * 1. Its cancellations go: a one-off has no occurrences to cancel.
   * 2. The links to its first occurrence move to the event's new original start.
   * 3. The links to its other occurrences stay on it, naming their starts, which it no longer has:
   *    they show as no longer in the series (instanceOf).
   */
  private followRuleDropped(series: EventRow, event: EventRow) {
    // 1.
    this.tx.delete(eventExceptions).where(eq(eventExceptions.seriesId, series.id)).run();
    // 2.
    this.linksMoved(
      moveRefs(
        this.tx,
        { eventId: series.id, originalStart: firstOccurrenceStart(series) },
        { eventId: series.id, originalStart: event.originalStartAt! },
      ),
    );
  }

  /**
   * A synced series that still repeats, after its row was updated. Whatever changed (its start, all-day
   * dates, zone or rule), Google keeps each exception (an override or a cancellation) whose
   * original start the series still has, and discards the others: those occurrences are gone, and
   * any at new starts are the series' own (checked against the live API:
   * docs/calendar/occurrence-links.md, "A synced series changing in Google"). A time change
   * discards them all, an end change those past the new end, and a zone change that keeps the
   * same instants none. Its discarded overrides go with their cancelled items
   * (discardOverrides). Here, in the page's transaction:
   *
   * 1. Its cancellations at starts it no longer has go.
   * 2. A note or task linked to a start it no longer has moves with the series' start
   *    (movedStarts, shiftRefs in its collision-safe order), when the moved start is one it has
   *    and didn't have before: a note on Dec 15 at 10:30 is on Dec 15 at 11:00. One linked to a
   *    start it still has stays, as does one whose moved start was already another occurrence
   *    (the series' start moved a week on, along the same days): it shows as no longer in the
   *    series.
   *
   * A rule or timing that can't be read is taken to still have every start. Returns whether the
   * series was cut short (only its end changed), so followSplits can look for a series that
   * continues it.
   */
  private followSeriesChange(was: StoredEvent, series: EventRow): boolean {
    const hasNow = (at: OriginalStart) => seriesHasStart(series, at);
    const hadBefore = (at: OriginalStart) => seriesHasStart(was, at);
    // 1.
    const gone = this.tx
      .select({ at: eventExceptions.originalStartAt })
      .from(eventExceptions)
      .where(eq(eventExceptions.seriesId, series.id))
      .all()
      .map((row) => row.at)
      .filter((at) => !hasNow(at));
    for (const batch of chunks(gone)) {
      this.tx
        .delete(eventExceptions)
        .where(
          and(
            eq(eventExceptions.seriesId, series.id),
            inArray(eventExceptions.originalStartAt, batch),
          ),
        )
        .run();
    }
    // 2.
    const shift = movedStarts(was, series);
    if (shift) {
      const starts = linkedStarts(
        this.tx,
        series.id,
        (at) => !hasNow(at) && hasNow(shift(at)) && !hadBefore(shift(at)),
      );
      if (starts.length > 0) {
        this.linksMoved(shiftRefs(this.tx, series.id, series.id, starts, shift));
      }
    }
    return (
      !shift &&
      was.recurrenceRule !== series.recurrenceRule &&
      onlyEndChanged(was.recurrenceRule!, series.recurrenceRule!) === true
    );
  }

  /**
   * An override the provider now names as an occurrence of another series: Google moves the
   * later overrides of a series it splits to the new one, keeping their ids. The provider's own
   * ids say so (its series' external id), so nothing is read from their form. The note and task
   * links to its occurrence move with it, from the series it was in to the one it is in now, or
   * to the row itself while that series isn't mirrored yet (as an override applied before its
   * series is named; adoptSeries moves them on when it arrives).
   */
  private followMovedOverride(was: StoredEvent, override: EventRow): void {
    this.linksMoved(
      moveRefs(
        this.tx,
        { eventId: was.seriesId!, originalStart: was.originalStartAt! },
        {
          eventId: override.seriesId ?? override.id,
          originalStart: override.originalStartAt!,
        },
      ),
    );
  }

  /**
   * A series split in two in the provider ("This and following" in Google Calendar): the old
   * series ends before an occurrence, and a new series takes over from it. No provider says so in
   * a documented field, and an id is never read for it (ids are the provider's own and opaque), so
   * a split is told from its shape. A series `old` is split into `series` when, on one calendar:
   *
   * 1. `old` was cut short (its rule has an end), and the first occurrence of `series` is after
   *    `old`'s last one and before the start after `split`, the first start `old`'s rule would make
   *    past that end (startsAfterEnd, splitStart), and
   * 2. either an override of `old` moved to `series` (followMovedOverride), or the two series were
   *    last changed within SPLIT_WINDOW_MS of each other (the provider's updatedAt, on their
   *    links): the cut and the new series are one edit.
   *
   * Candidates are the series inserted here, those cut here, and the pairs of overrides moved
   * here. The cut and the new series can arrive on different pages, or in different runs, when an
   * app makes them as two requests: either one arriving finds the other stored. A pair is left
   * alone when either side could pair with another stored series as well (another series split in
   * the same sitting), unless an override moved between the two; so is one whose rule can't be
   * read.
   *
   * The note and task links to `old`'s occurrences from `split` on move to `series`, shifted as
   * the split moved the occurrence (movedStarts), as a split in DevBrain moves them. Links that
   * no split is found for stay on `old`, where they show as no longer in the series.
   */
  private followSplits(added: EventRow[], cut: EventRow[], moved: [EventId, EventId][]): void {
    // every pair either side finds, once
    const found = new Map<
      string,
      { old: EventRow; series: EventRow; split: Date; moved: boolean }
    >();
    const consider = (old: EventRow, series: EventRow, isMoved = false) => {
      const key = `${old.id} ${series.id}`;
      if (found.get(key)?.moved) return;
      const split = splitStart(old, series);
      if (split) found.set(key, { old, series, split, moved: isMoved });
    };
    for (const series of added) {
      for (const old of this.seriesChangedNear(series)) consider(old, series);
    }
    for (const old of cut) {
      for (const series of this.seriesChangedNear(old)) consider(old, series);
    }
    for (const [oldId, seriesId] of moved) {
      const [old, series] = [oldId, seriesId].map((id) => {
        const row = this.tx.select().from(events).where(eq(events.id, id)).get();
        return row && withAllDayDates(row);
      });
      if (old?.recurrenceRule && series?.recurrenceRule) consider(old, series, true);
    }

    // a pair is ambiguous when either side could pair with another stored series too (two
    // series edited in one sitting, one of them split), unless the provider moved an override
    // between the two
    const pairs = [...found.values()].filter(
      ({ old, series, moved }) =>
        moved ||
        (this.seriesChangedNear(series).filter((other) => splitStart(other, series)).length === 1 &&
          this.seriesChangedNear(old).filter((other) => splitStart(old, other)).length === 1),
    );

    for (const { old, series, split } of pairs) {
      const slot = { ...slotOf(old, split), timeZone: old.timeZone };
      const shift = movedStarts(slot, series) ?? ((at: OriginalStart) => at);
      this.linksMoved(
        shiftRefs(
          this.tx,
          old.id,
          series.id,
          linkedStarts(this.tx, old.id, (start) => originalStartToDate(start) >= split),
          shift,
        ),
      );
    }
  }

  // the other synced series of this one's calendar whose provider updatedAt is within
  // SPLIT_WINDOW_MS of its own
  private seriesChangedNear(series: EventRow): EventRow[] {
    const own = this.tx
      .select({ at: externalLinks.externalUpdatedAt })
      .from(externalLinks)
      .where(and(eq(externalLinks.sourceId, this.sourceId), eq(externalLinks.eventId, series.id)))
      .get();
    if (!own) return [];
    const from = new Date(own.at.getTime() - SPLIT_WINDOW_MS);
    const to = new Date(own.at.getTime() + SPLIT_WINDOW_MS);
    return this.tx
      .select({ event: events })
      .from(events)
      .innerJoin(externalLinks, eq(externalLinks.eventId, events.id))
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          eq(externalLinks.state, LinkState.SYNCED),
          eq(events.calendarId, series.calendarId),
          isNotNull(events.recurrenceRule),
          isNull(events.seriesId),
          ne(events.id, series.id),
          gte(externalLinks.externalUpdatedAt, from),
          lte(externalLinks.externalUpdatedAt, to),
        ),
      )
      .all()
      .map((row) => withAllDayDates(row.event));
  }

  /**
   * Deletes the overrides among these cancelled ids, and returns the other ids. A provider reports
   * an occurrence the user cancelled as a cancelled instance (`excludeOccurrences`), so an
   * override's id among its cancelled ids means it dropped the override with a change to its series
   * (CalendarEventPage.cancelledIds): Google does when a series' time or rule changes, or a new end
   * cuts the override off. The note and task links to a discarded override name its series and
   * original start, so they are kept: they name that occurrence as the series has it now. Its row
   * goes, linked or not, so it isn't shown in place of the occurrence as cancelled.
   */
  discardOverrides(externalIds: string[]): string[] {
    if (externalIds.length === 0) return [];
    const discarded = new Map<string, EventId>();
    for (const batch of chunks([...new Set(externalIds)])) {
      this.tx
        .select({ externalId: externalLinks.externalId, eventId: events.id })
        .from(externalLinks)
        .innerJoin(events, eq(events.id, externalLinks.eventId))
        .where(
          and(
            eq(externalLinks.sourceId, this.sourceId),
            inArray(externalLinks.externalId, batch),
            isNotNull(events.seriesId),
          ),
        )
        .all()
        .forEach((row) => discarded.set(row.externalId, row.eventId));
    }
    if (discarded.size === 0) return externalIds;
    const eventIds = [...discarded.values()];
    for (const batch of chunks(eventIds)) {
      // the link cascades with the row
      this.tx.delete(events).where(inArray(events.id, batch)).run();
    }
    this.search.removeFromIndex(eventIds);
    this.removed += eventIds.length;
    this.changed.add(SyncEntityType.EVENT);
    return externalIds.filter((id) => !discarded.has(id));
  }

  /**
   * A kept copy that syncs again is the provider's event again, so what the user did to its
   * occurrences while it was theirs goes: the ones they cancelled, and the rows of the ones they
   * changed. A changed occurrence this source has already synced (its page came before its
   * series') stays, as does one this page writes (`written`); one the provider still has and lists
   * later comes in as a new row. The note and
   * task links name the series and a start, not these rows, so they are kept.
   */
  private dropOwnOccurrences(eventId: EventId, written: Set<EventId>): void {
    this.tx.delete(eventExceptions).where(eq(eventExceptions.seriesId, eventId)).run();
    const own = this.tx
      .select({ id: events.id })
      .from(events)
      .leftJoin(
        externalLinks,
        and(
          eq(externalLinks.eventId, events.id),
          eq(externalLinks.sourceId, this.sourceId),
          eq(externalLinks.state, LinkState.SYNCED),
        ),
      )
      .where(and(eq(events.seriesId, eventId), isNull(externalLinks.id)))
      .all()
      .map((row) => row.id)
      .filter((id) => !written.has(id));
    if (own.length === 0) return;
    // a link a disconnect left on the row cascades with it
    for (const batch of chunks(own)) this.tx.delete(events).where(inArray(events.id, batch)).run();
    this.search.removeFromIndex(own);
    this.removed += own.length;
  }

  // records the notes and tasks whose event links a write moved, for `changed`
  private linksMoved(links: LinkChanges): void {
    if (links.noteIds.length > 0) this.changed.add(SyncEntityType.NOTE);
    if (links.taskIds.length > 0) this.changed.add(SyncEntityType.TASK);
  }

  // the stored state of each of these events, read once before upsertEvents updates them
  private storedEvents(eventIds: EventId[]): Map<EventId, StoredEvent> {
    const stored = new Map<EventId, StoredEvent>();
    for (const batch of chunks(eventIds)) {
      this.tx
        .select({
          id: events.id,
          response: events.response,
          recurrenceRule: events.recurrenceRule,
          originalStartAt: events.originalStartAt,
          seriesId: events.seriesId,
          startAt: events.startAt,
          endAt: events.endAt,
          allDay: events.allDay,
          startDate: events.startDate,
          endDate: events.endDate,
          timeZone: events.timeZone,
        })
        .from(events)
        .where(inArray(events.id, batch))
        .all()
        .map(withAllDayDates)
        .forEach(({ id, ...row }) => stored.set(id, row));
    }
    return stored;
  }

  /**
   * The series that have just arrived take in what came before them: overrides applied
   * without their series (adopted, as subtasks are), and cancelled occurrences parked for them
   * (moved to event_exceptions). Both are found by the series' external ids, for all of them at
   * once.
   *
   * A row applied without its series was a one-off, so a note or task linked to it named the row
   * and its original start. Once adopted, its occurrence is named by the series and that start
   * (EventRef), and the links move there (moveRefs).
   */
  private adoptSeries(arrived: Map<string, EventId>): void {
    if (arrived.size === 0) return;
    for (const batch of chunks([...arrived.keys()])) {
      // served by the primary key of external_event_exceptions
      const parked = and(
        eq(externalEventExceptions.sourceId, this.sourceId),
        inArray(externalEventExceptions.seriesExternalId, batch),
      );
      const starts = this.tx
        .select({
          seriesExternalId: externalEventExceptions.seriesExternalId,
          originalStartAt: externalEventExceptions.originalStartAt,
        })
        .from(externalEventExceptions)
        .where(parked)
        .all();
      if (starts.length > 0) {
        this.tx
          .insert(eventExceptions)
          .values(
            starts.map(({ seriesExternalId, originalStartAt }) => ({
              seriesId: arrived.get(seriesExternalId)!,
              originalStartAt,
            })),
          )
          .onConflictDoNothing()
          .run();
        this.tx.delete(externalEventExceptions).where(parked).run();
        this.changed.add(SyncEntityType.EVENT);
      }

      // The overrides: shaped as adoptChildren's statement (see there), with `override`
      // the link of an override applied before its series, and `series` the link of the
      // series it names:
      //
      //   UPDATE events SET series_id = series.event_id
      //   FROM external_links override
      //   JOIN external_links series
      //     ON series.source_id = override.source_id
      //    AND series.external_id = json_extract(override.metadata, '$.recurringEventExternalId')
      //   WHERE override.source_id = :source
      //     AND json_extract(override.metadata, '$.recurringEventExternalId') IN (:arrived…)
      //     AND override.event_id = events.id
      //     AND events.series_id IS NULL
      const override = alias(externalLinks, 'override');
      const seriesLink = alias(externalLinks, 'series');
      // the series the override's link recorded, null for an event that is not an override
      const seriesExternalId = sql`json_extract(${override.metadata}, '$.recurringEventExternalId')`;
      const adopted = this.tx
        .update(events)
        .set({ seriesId: sql`${seriesLink.eventId}` })
        .from(override)
        // the series' link, by the external id the override recorded: unique per source
        .innerJoin(
          seriesLink,
          and(
            eq(seriesLink.sourceId, override.sourceId),
            eq(seriesLink.externalId, seriesExternalId),
          ),
        )
        .where(
          and(
            eq(override.sourceId, this.sourceId),
            // overrides of the series that arrived in this batch, and of no others
            inArray(seriesExternalId, batch),
            // ties the updated row to its own link. Without it every events row pairs with every
            // matching override, and all events outside a series get put into it
            eq(override.eventId, events.id),
            // only those not in their series yet
            isNull(events.seriesId),
          ),
        )
        .returning({
          id: events.id,
          seriesId: events.seriesId,
          originalStartAt: events.originalStartAt,
        })
        .all();
      const links = noLinkChanges();
      for (const row of adopted) {
        const start = row.originalStartAt!;
        addLinkChanges(
          links,
          moveRefs(
            this.tx,
            { eventId: row.id, originalStart: start },
            { eventId: row.seriesId!, originalStart: start },
          ),
        );
      }
      this.linksMoved(links);
      this.updated += adopted.length;
      if (adopted.length > 0) this.changed.add(SyncEntityType.EVENT);
    }
  }

  /**
   * Records cancelled occurrences against their series: an event_exceptions row when the series
   * is mirrored, else a parked row its arrival (or its syncing again) will take in. Ones already recorded are left as
   * they are, so a page read twice records nothing new.
   */
  excludeOccurrences(items: ExternalEvent[]): void {
    if (items.length === 0) return;
    const seriesLinks = this.findLinks(items.map((item) => item.recurringEventExternalId!));
    for (const item of items) {
      const series = seriesLinks.get(item.recurringEventExternalId!);
      // a kept copy not listed yet since its account was connected again is still the user's own:
      // the occurrence is parked, and taken in when the series syncs again (adoptSeries)
      if (series?.eventId && series.state !== LinkState.DETACHED) {
        const recorded = this.tx
          .insert(eventExceptions)
          .values({ seriesId: series.eventId, originalStartAt: item.originalStartAt! })
          .onConflictDoNothing()
          .run().changes;
        // the series shows one occurrence fewer
        if (recorded > 0) {
          this.updated += 1;
          this.changed.add(SyncEntityType.EVENT);
        }
        continue;
      }
      this.tx
        .insert(externalEventExceptions)
        .values({
          sourceId: this.sourceId,
          calendarId: item.calendarId,
          seriesExternalId: item.recurringEventExternalId!,
          originalStartAt: item.originalStartAt!,
        })
        .onConflictDoNothing()
        .run();
    }
  }

  /**
   * Takes the events behind these ids out of scope, with the modified occurrences of any series
   * among them.
   */
  removeEvents(externalIds: string[]): void {
    if (externalIds.length === 0) return;
    const ids = [...new Set(externalIds)];
    // only synced links: a removed event is already out of scope
    const links = this.tx
      .select({ id: externalLinks.id, eventId: externalLinks.eventId })
      .from(externalLinks)
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          eq(externalLinks.state, LinkState.SYNCED),
          isNotNull(externalLinks.eventId),
          or(
            inArray(externalLinks.externalId, ids),
            // the overrides of a cancelled series go with it
            inArray(
              sql`json_extract(${externalLinks.metadata}, '$.recurringEventExternalId')`,
              ids,
            ),
          ),
        ),
      )
      .all();
    this.removeEventLinks(links);
    // nothing parked for a cancelled series will be wanted
    this.tx
      .delete(externalEventExceptions)
      .where(
        and(
          eq(externalEventExceptions.sourceId, this.sourceId),
          inArray(externalEventExceptions.seriesExternalId, ids),
        ),
      )
      .run();
  }

  /**
   * Moves lastSyncedAt on the links of these events, which the provider listed but could not
   * read: they still exist, so a full pass must keep the copies synced before. Nothing else on
   * them is written.
   */
  touchEvents(externalIds: string[]): void {
    if (externalIds.length === 0) return;
    this.tx
      .update(externalLinks)
      .set({ lastSyncedAt: this.now })
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          inArray(externalLinks.externalId, [...new Set(externalIds)]),
        ),
      )
      .run();
  }

  /**
   * Ends a full pass of this calendar: what no page of it listed is gone from the calendar. Every
   * page of the pass moved lastSyncedAt on the links of the events it listed to the pass's start
   * or later, so a synced link still older than the start was not listed. Only what the pass
   * covered is looked at, from a day after its lower bound: an all-day event's days start at
   * midnight in the calendar's zone, as Google reads them, so one near the bound may or may not have
   * been listed. A series whose first occurrence ends before that is not looked at either.
   *
   * What this cannot tell apart: an event moved in the provider to before the window is not listed
   * either, so it is removed as if deleted. Cancelled occurrences are left as they are recorded,
   * so one restored in the provider stays hidden (see docs/follow-ups.md).
   *
   * 1. Record the unchanged items of this page first, so they count as listed.
   * 2. Remove, by the removal rule, the calendar's synced events in the window that the pass did
   *    not list, with the overrides of any series among them. A detached copy is the user's,
   *    and a removed event is already out of scope, so neither is looked at.
   */
  sweepCalendar(calendarId: CalendarId, pass: FullPass): void {
    // 1.
    this.recordTouched();

    // 2. served by idx_external_links_source_id_state, with one seek per link for its event
    const from = new Date(pass.from.getTime() + DAY_MS);
    const unlisted = and(
      eq(externalLinks.sourceId, this.sourceId),
      eq(externalLinks.state, LinkState.SYNCED),
      eq(events.calendarId, calendarId),
      lt(externalLinks.lastSyncedAt, pass.startedAt),
    );
    const gone = this.tx
      .select({
        id: externalLinks.id,
        eventId: externalLinks.eventId,
        externalId: externalLinks.externalId,
      })
      .from(externalLinks)
      .innerJoin(events, eq(events.id, externalLinks.eventId))
      .where(and(unlisted, endsAfter(from)))
      .all();
    const goneIds = new Set(gone.map((link) => link.id));
    // the overrides outside the window of a series that is gone; ones the pass listed stay
    const occurrences = gone.length
      ? this.tx
          .select({ id: externalLinks.id, eventId: externalLinks.eventId })
          .from(externalLinks)
          .innerJoin(events, eq(events.id, externalLinks.eventId))
          .where(
            and(
              unlisted,
              inArray(
                sql`json_extract(${externalLinks.metadata}, '$.recurringEventExternalId')`,
                jsonList(gone.map((link) => link.externalId)),
              ),
            ),
          )
          .all()
          .filter((link) => !goneIds.has(link.id))
      : [];
    this.removeEventLinks([...gone, ...occurrences]);
  }

  // the source's calendar rows from a provider listing; see SyncWriter.applyCalendarList
  storeCalendars(listed: ExternalCalendar[]): void {
    const existing = new Map(
      this.tx
        .select()
        .from(calendars)
        .where(eq(calendars.sourceId, this.sourceId))
        .all()
        .map((row) => [row.externalId, row]),
    );
    const first = existing.size === 0;
    // calendars a disconnect left without a source are this source's again when listed; their
    // selection and visibility are kept, as are the events still in them
    const orphans = new Map(
      this.tx
        .select()
        .from(calendars)
        .where(
          and(
            isNull(calendars.sourceId),
            inArray(
              calendars.externalId,
              listed
                .filter((calendar) => !existing.has(calendar.id))
                .map((calendar) => calendar.id),
            ),
          ),
        )
        .all()
        .map((row) => [row.externalId, row]),
    );
    for (const calendar of listed) {
      const fields = {
        name: calendar.name,
        color: calendar.color,
        timeZone: calendar.timeZone,
        isPrimary: calendar.primary,
      };
      const orphan = existing.has(calendar.id) ? undefined : orphans.get(calendar.id);
      if (orphan) {
        this.tx
          .update(calendars)
          .set({ ...fields, sourceId: this.sourceId })
          .where(eq(calendars.id, orphan.id))
          .run();
        this.changed.add(SyncEntityType.CALENDAR);
        continue;
      }
      const row = existing.get(calendar.id);
      if (!row) {
        this.tx
          .insert(calendars)
          .values({
            ...fields,
            sourceId: this.sourceId,
            externalId: calendar.id,
            selected: first && selectedOnFirstListing(calendar),
          })
          .run();
        this.changed.add(SyncEntityType.CALENDAR);
      } else if (
        (Object.keys(fields) as (keyof typeof fields)[]).some((k) => row[k] !== fields[k])
      ) {
        this.tx.update(calendars).set(fields).where(eq(calendars.id, row.id)).run();
        this.changed.add(SyncEntityType.CALENDAR);
      }
    }
  }

  // the source's unselected calendars that still have synced events or parked cancellations
  deselectedCalendarsInUse(): { id: CalendarId }[] {
    return this.tx
      .select({ id: calendars.id })
      .from(calendars)
      .where(
        and(
          eq(calendars.sourceId, this.sourceId),
          eq(calendars.selected, false),
          or(
            exists(
              this.tx
                .select({ id: externalLinks.id })
                .from(externalLinks)
                .innerJoin(events, eq(events.id, externalLinks.eventId))
                .where(
                  and(
                    eq(externalLinks.sourceId, this.sourceId),
                    eq(externalLinks.state, LinkState.SYNCED),
                    eq(events.calendarId, calendars.id),
                  ),
                ),
            ),
            exists(
              this.tx
                .select({ sourceId: externalEventExceptions.sourceId })
                .from(externalEventExceptions)
                .where(
                  and(
                    eq(externalEventExceptions.sourceId, this.sourceId),
                    eq(externalEventExceptions.calendarId, calendars.externalId),
                  ),
                ),
            ),
          ),
        ),
      )
      .all();
  }

  removeCalendar(calendarId: CalendarId): void {
    const calendar = this.tx
      .select({ externalId: calendars.externalId })
      .from(calendars)
      .where(and(eq(calendars.id, calendarId), eq(calendars.sourceId, this.sourceId)))
      .get();
    if (!calendar) throw new NotFoundError(calendarId);

    const links = this.tx
      .select({ id: externalLinks.id, eventId: externalLinks.eventId })
      .from(externalLinks)
      .innerJoin(events, eq(events.id, externalLinks.eventId))
      .where(
        and(
          eq(externalLinks.sourceId, this.sourceId),
          eq(externalLinks.state, LinkState.SYNCED),
          eq(events.calendarId, calendarId),
        ),
      )
      .all();
    this.removeEventLinks(links);
    // its older history went with its events: selecting it again fetches that afresh
    this.tx
      .update(calendars)
      .set({ historyLoadedFrom: null })
      .where(eq(calendars.id, calendarId))
      .run();
    if (calendar.externalId !== null) {
      this.tx
        .delete(externalEventExceptions)
        .where(
          and(
            eq(externalEventExceptions.sourceId, this.sourceId),
            eq(externalEventExceptions.calendarId, calendar.externalId),
          ),
        )
        .run();
    }
  }

  /**
   * The removal rule for events, which have no archivedAt: deleting a row would leave a note or
   * task that points at it pointing nowhere.
   *
   * 1. Find which of the events a note or task links to.
   * 2. Those are kept, with their links marked `removed`; the calendar hides them and the note
   *    can still resolve its event.
   * 3. The rest are deleted, their links with them.
   * 4. Drop all of them from search.
   */
  private removeEventLinks(links: { id: ExternalLinkId; eventId: EventId | null }[]): void {
    if (links.length === 0) return;
    const eventIds = links.map((link) => link.eventId!);

    // 1. a link from a note or a task, archived ones included: they are the user's and may return.
    // An override is linked through its series and original start (isLinked)
    const linked = new Set<EventId>();
    for (const batch of chunks(eventIds)) {
      this.tx
        .select({ id: events.id })
        .from(events)
        .where(and(inArray(events.id, batch), isLinked(this.tx)))
        .all()
        .forEach((row) => linked.add(row.id));
    }

    // 2. kept for what links to them
    const kept = links.filter((link) => linked.has(link.eventId!));
    if (kept.length > 0) {
      this.tx
        .update(externalLinks)
        .set({ state: LinkState.REMOVED, removedAt: this.now })
        .where(inArray(externalLinks.id, jsonList(kept.map((link) => link.id))))
        .run();
    }
    // 3. nothing links to the rest; the link cascades with the row
    const deleted = eventIds.filter((id) => !linked.has(id));
    if (deleted.length > 0) {
      this.tx
        .delete(events)
        .where(inArray(events.id, jsonList(deleted)))
        .run();
    }

    // 4. neither kind is searchable any more; a restore re-indexes a kept one
    this.search.removeFromIndex(eventIds);
    this.removed += eventIds.length;
    this.changed.add(SyncEntityType.EVENT);
  }

  /** Ends the call: records that the unchanged items were seen, and returns the summary. */
  finish(): SyncSummary {
    this.recordTouched();
    return {
      inserted: this.inserted,
      updated: this.updated,
      removed: this.removed,
      changed: [...this.changed],
    };
  }

  // records that the unchanged items so far were seen, in one update for all of them
  private recordTouched(): void {
    if (this.touched.length === 0) return;
    this.tx
      .update(externalLinks)
      .set({ lastSyncedAt: this.now })
      .where(inArray(externalLinks.id, this.touched.splice(0)))
      .run();
  }

  /**
   * This source's links for these ids, in any state, by external id. An id with none may have a
   * link a disconnect left without a source: same provider and external id, `sourceId` null. That
   * link is moved to this source and returned, so reconnecting the same account matches the copies
   * it left instead of duplicating them; its state rules as for any link (a detached task stays
   * detached until the user reattaches it, a removed item is restored, a detached project or
   * event is reattached).
   */
  private findLinks(externalIds: string[]): Map<string, Link> {
    if (externalIds.length === 0) return new Map();
    const ids = [...new Set(externalIds)];
    const links = this.tx
      .select()
      .from(externalLinks)
      .where(and(eq(externalLinks.sourceId, this.sourceId), inArray(externalLinks.externalId, ids)))
      .all();
    const found = new Map(links.map((link) => [link.externalId, link]));

    const missing = ids.filter((id) => !found.has(id));
    if (missing.length === 0) return found;
    const orphans = this.tx
      .select()
      .from(externalLinks)
      .where(
        and(
          isNull(externalLinks.sourceId),
          eq(externalLinks.provider, this.provider),
          inArray(externalLinks.externalId, missing),
        ),
      )
      // the newest copy when more than one was left, e.g. by two accounts sharing a calendar
      .orderBy(desc(externalLinks.lastSyncedAt), asc(externalLinks.id))
      .all();
    for (const orphan of orphans) {
      if (found.has(orphan.externalId)) continue;
      const adopted = this.tx
        .update(externalLinks)
        .set({ sourceId: this.sourceId })
        .where(eq(externalLinks.id, orphan.id))
        .returning()
        .get();
      found.set(adopted.externalId, adopted);
    }
    return found;
  }

  /**
   * external id to local id for the synced projects among these. A detached project is local, and
   * a synced task cannot live in a local project, so a task whose project is not synced has none.
   */
  private syncedProjectIds(externalIds: string[]): Map<string, ProjectId> {
    const ids = new Map<string, ProjectId>();
    for (const link of this.findLinks(externalIds).values()) {
      if (link.state === LinkState.SYNCED && link.projectId)
        ids.set(link.externalId, link.projectId);
    }
    return ids;
  }

  /**
   * Re-parents the synced children, applied in earlier pages, that recorded one of these parents
   * in their link metadata and were left top-level because it was not mirrored then. One
   * statement for all of them, joining each child to its parent's link, so the source's synced
   * links are read once a page, not once a new task. Returns how many moved.
   *
   * The parent is read from the metadata JSON, which no index covers. That read costs about 1.6
   * ms at 5,000 links and 6.5 ms at 20,000; past that, an indexed parent column would be worth
   * its migration.
   *
   * The statement, with `child` and `parent` both aliases of external_links:
   *
   *   UPDATE tasks SET parent_task_id = parent.task_id
   *   FROM external_links child
   *   JOIN external_links parent
   *     ON parent.source_id = child.source_id
   *    AND parent.external_id = json_extract(child.metadata, '$.parentExternalId')
   *   WHERE child.source_id = :source
   *     AND json_extract(child.metadata, '$.parentExternalId') IN (:arrived…)
   *     AND child.state = 'synced'
   *     AND child.task_id = tasks.id
   *     AND tasks.parent_task_id IS NULL
   *
   * Read it from the FROM: `child` is a waiting child's link, `parent` the link of the parent it
   * names, and the tasks row updated is the child's own. Each child is joined to its own parent,
   * so one statement serves every parent that arrived: `parentIds` only picks which children to
   * look at, and each one's parent task comes from the parent's link. sqlite reads this source's
   * synced links once, then finds each match's parent link and task row by a key (see
   * tests/db/sync-adoption-plans.test.ts).
   */
  private adoptChildren(parentIds: Set<string>): number {
    if (parentIds.size === 0) return 0;
    const child = alias(externalLinks, 'child');
    const parent = alias(externalLinks, 'parent');
    // the parent id the child's link recorded when it was written, null for a top-level task
    const parentOf = sql`json_extract(${child.metadata}, '$.parentExternalId')`;
    let adopted = 0;
    // one statement a page; more only for a call with over CHUNK_SIZE arrived parents
    for (const batch of chunks([...parentIds])) {
      adopted += this.tx
        .update(tasks)
        .set({ parentTaskId: sql`${parent.taskId}` })
        .from(child)
        // the parent's link, by the external id the child recorded: unique per source
        .innerJoin(
          parent,
          and(eq(parent.sourceId, child.sourceId), eq(parent.externalId, parentOf)),
        )
        .where(
          and(
            eq(child.sourceId, this.sourceId),
            // children of the parents that arrived in this call, and of no others
            inArray(parentOf, batch),
            // a detached child is the user's own, and a removed one is archived: neither moves
            eq(child.state, LinkState.SYNCED),
            // ties the updated row to its own link. Without it every tasks row pairs with every
            // matching child, and all top-level tasks, local ones included, get the parent
            eq(child.taskId, tasks.id),
            // only those still top-level; children already under the parent are not written again
            isNull(tasks.parentTaskId),
          ),
        )
        .run().changes;
    }
    return adopted;
  }

  /** the link columns taken from the provider item, written on insert and on update */
  private linkFields(
    item: ExternalTask | ExternalProject | ExternalEvent,
    externalKey: string | null,
  ) {
    return {
      externalId: item.externalId,
      externalKey,
      externalUrl: item.url,
      externalUpdatedAt: item.updatedAt,
      lastSyncedAt: this.now,
    };
  }

  /** the link columns set only on insert: which source it belongs to, and synced from the start */
  private newLink() {
    return { sourceId: this.sourceId, provider: this.provider, state: LinkState.SYNCED };
  }
}

/** what an update writes to a link besides its fields: synced again, and watched again */
function resynced() {
  return { state: LinkState.SYNCED, removedAt: null, settledAt: null };
}

// provider-owned task fields only; never linkedNoteId, linkedEventId or favoritedAt
function taskFields(
  item: ExternalTask,
  { parentTaskId, projectId }: { parentTaskId: TaskId | null; projectId: ProjectId | null },
) {
  const completed = item.status === TaskStatus.COMPLETED;
  return {
    title: item.title,
    description: item.description,
    status: item.status,
    priority: item.priority,
    startDate: item.startDate,
    dueDate: item.dueDate,
    parentTaskId,
    projectId,
    // the completed_at_consistency check: set exactly when completed, so a provider that omits
    // the time cannot fail the page
    completedAt: completed ? (item.completedAt ?? item.updatedAt) : null,
  };
}

// provider-owned project fields only; never favoritedAt
function projectFields(item: ExternalProject) {
  const completed = item.status === ProjectStatus.COMPLETED;
  return {
    title: item.title,
    description: item.description,
    status: item.status,
    startDate: item.startDate,
    dueDate: item.dueDate,
    color: item.color,
    completedAt: completed ? (item.completedAt ?? item.updatedAt) : null,
  };
}

/**
 * The original start that identifies an updated event (EventRef): an occurrence's start in its
 * series (the provider's), none for a series, and for a one-off the one it had, so a move in the
 * provider doesn't change it; a series that became a one-off is identified by its start (an all-day
 * one by its first day).
 */
function instanceStart(
  fields: ReturnType<typeof eventFields>,
  was: Pick<StoredEvent, 'recurrenceRule' | 'originalStartAt'>,
): OriginalStart | null {
  if (fields.recurrenceRule !== null) return null;
  if (fields.seriesId !== null) return fields.originalStartAt;
  if (was.recurrenceRule === null && was.originalStartAt !== null) return was.originalStartAt;
  // its own start: an all-day event's first day, a timed one's start (eventFields sets exactly one)
  return (fields.allDay ? fields.startDate : fields.startAt)!;
}

// An event that ends after `from`: a timed one by its end, an all-day one, which has no instants, by
// its end date (exclusive) against the day `from` is on here. The same events as comparing the start
// of its end date here with `from`.
function endsAfter(from: Date): SQL {
  return or(gt(events.endAt, from), gt(events.endDate, toDateString(from)))!;
}

// provider-owned event fields; never favoritedAt. An all-day event is stored as its dates alone
// (StoredTiming), without the provider's instants
function eventFields(item: ExternalEvent, calendarId: CalendarId, seriesId: EventId | null) {
  const dates = allDayDatesOf(item);
  return {
    calendarId,
    title: item.title,
    description: item.description,
    startAt: item.allDay ? null : item.startAt,
    endAt: item.allDay ? null : item.endAt,
    ...dates,
    timeZone: item.timeZone,
    location: item.location,
    recurrenceRule: item.recurrenceRule,
    seriesId,
    // an occurrence's start in its series, or a new one-off's start, an all-day one's first day
    // (see instanceStart for updates)
    originalStartAt:
      item.originalStartAt ??
      (item.recurrenceRule === null ? originalStartOf({ ...dates, startAt: item.startAt }) : null),
    status: item.status,
    response: item.response,
    kind: item.kind,
    meetingUrl: item.meetingUrl,
    color: item.color,
  };
}

// a provider item's all-day state and dates: an all-day item that came without both dates gets
// the local days of its instants
function allDayDatesOf(item: ExternalEvent): AllDayDates {
  if (!item.allDay) return { allDay: false, startDate: null, endDate: null };
  if (item.startDate !== null && item.endDate !== null) {
    return { allDay: true, startDate: item.startDate, endDate: item.endDate };
  }
  return { allDay: true, ...datesSpanning(item.startAt, item.endAt) };
}

/** the page reordered so every series in it comes before its overrides */
function seriesFirst(items: ExternalEvent[]): ExternalEvent[] {
  return [
    ...items.filter((item) => item.recurrenceRule !== null),
    ...items.filter((item) => item.recurrenceRule === null),
  ];
}

// "unchanged" is decided by the provider's updatedAt; an older copy (from the cursor overlap)
// never overwrites a newer one
function isNewer(item: ExternalTask | ExternalProject | ExternalEvent, link: Link): boolean {
  return item.updatedAt.getTime() > link.externalUpdatedAt.getTime();
}

// the entity a link points at; an id shared between a task and a project would be a provider bug
function entityId<K extends 'taskId' | 'projectId' | 'eventId'>(
  link: Link,
  key: K,
): NonNullable<Link[K]> {
  const id = link[key];
  if (!id) throw new Error(`External link ${link.id} does not point at a ${key.slice(0, -2)}`);
  return id as NonNullable<Link[K]>;
}

// keeps a statement's rows or ids under SQLite's bound-parameter limit
const CHUNK_SIZE = 500;
function chunks<T>(rows: T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < rows.length; start += CHUNK_SIZE) {
    result.push(rows.slice(start, start + CHUNK_SIZE));
  }
  return result;
}

/** the page reordered so every parent in it comes before its children, at any depth */
function parentsFirst(items: ExternalTask[]): ExternalTask[] {
  const byId = new Map(items.map((item) => [item.externalId, item]));
  const ordered: ExternalTask[] = [];
  const visited = new Set<string>();
  const visit = (item: ExternalTask) => {
    // marked before the parent is visited, so a cycle cannot recurse forever
    if (visited.has(item.externalId)) return;
    visited.add(item.externalId);
    const parent = item.parentExternalId ? byId.get(item.parentExternalId) : undefined;
    if (parent) visit(parent);
    ordered.push(item);
  };
  items.forEach(visit);
  return ordered;
}

// live synced tasks whose project meets `inProject` (an `eq` to an outer row's column, or an
// `inArray` of ids); a synced task is never archived, and saying so lets idx_tasks_project_id
// serve either
function syncedTasksWhere(inProject: SQL) {
  return and(
    inProject,
    isNull(tasks.archivedAt),
    hasLinkInState('task', tasks.id, LinkState.SYNCED),
  );
}

/**
 * Where `series` takes over from `old`, if it can: the first start `old`'s rule would make past
 * its end (startsAfterEnd), when `series`' first occurrence is after `old`'s last one and before
 * the start after the one it stopped at, the meeting moved to an earlier or a later day or time.
 * A weekly 1:1 last held on Wednesday Dec 16 and split from Wednesday Dec 23 can start the new
 * series on Tuesday Dec 22, at another time on Dec 23, or on Thursday Dec 24, but not on Dec 16 or
 * before, nor on Dec 30 or after. Null otherwise, and when either rule can't be read.
 */
function splitStart(old: EventRow, series: EventRow): Date | null {
  const after = startsAfterEnd(old.recurrenceRule!, old);
  if (!after) return null;
  // where the new series' first occurrence is, as the old one's are given
  const first = originalStartToDate(firstOccurrenceStart(series));
  if (after.last && first <= after.last) return null;
  if (after.then && first >= after.then) return null;
  return after.at;
}
