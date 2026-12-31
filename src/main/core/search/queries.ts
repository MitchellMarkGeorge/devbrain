import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import { meetingRange } from '@common/occurrences';
import type {
  DayRange,
  Event,
  SearchCounts,
  SearchEntityType,
  SearchExclude,
  SearchLinkSource,
  SearchLinkTarget,
  SearchResult,
} from '@common/types';
import { events } from '@main/db/schema/events';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, count, eq, inArray, isNotNull, isNull, notInArray, sql, SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { overridesBetween, withEventDetails } from '../events/details';
import { linkedMeetings, meetingsIn, withoutLinked } from '../events/meetings';
import { withNoteListDetails } from '../notes/details';
import { withProjectListDetails } from '../projects';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { isIndexBuilt } from '../shared/index-builds';
import { withListDetails } from '../tasks';
import { sameText } from './entries';
import { searchIndex } from './search-index';
import type { SearchOptions } from './types';
import { HIGHLIGHT_END, HIGHLIGHT_START, highlightToHtml, toFtsQuery } from './utils';

// Reads of the full-text index over tasks, projects, notes and events.

// what a search works with: the time says what the items found show, and which meetings are offered
export type SearchRead = Pick<WorkspaceScope, 'db' | 'now'>;

/**
 * The entries matching `query`, best first, each with the entity it found as that entity's list
 * returns it (a `TaskListItem`, `NoteListItem`, `ProjectListItem` or `Event`). `title`, `body`
 * and `key` (a task's provider key, null for none) are HTML: the indexed text escaped, with each match in <b>…</b> and nothing else (see
 * highlightToHtml). Titles, bodies and keys hold user and provider text, so they are never handed out
 * with unescaped markup.
 *
 * The matches are ranked and cut to `limit` first, then the entities are read: one query per
 * type for the matches of that type, with the same details the type's list adds. An entry whose
 * row is gone or archived is left out. `exclude` narrows the matches before the
 * cut, so a picker still gets `limit` rows it can offer. With `withMeetings`, each series
 * among them carries its meetings around now (`meetingRange`), which take none of the limit.
 */
export function search(
  ws: SearchRead,
  { query, entityType, limit, exclude = {}, withMeetings = false }: SearchOptions,
): SearchResult[] {
  const ftsQuery = toFtsQuery(query);
  if (!ftsQuery) return [];
  const { db } = ws;
  const now = ws.now();

  // 1. The best matches, highlighted: ranked and cut to `limit`, so FTS5 builds titles and
  //    snippets only for the matches returned.
  const ranked = db
    .select({
      title: sql<string>`highlight(${searchIndex}, 0, ${HIGHLIGHT_START}, ${HIGHLIGHT_END})`,
      body: sql<string>`snippet(${searchIndex}, 1, ${HIGHLIGHT_START}, ${HIGHLIGHT_END}, '…', 15)`,
      // '' for an entry with no key; null for one inserted without the column at all
      key: sql<string | null>`highlight(${searchIndex}, 2, ${HIGHLIGHT_START}, ${HIGHLIGHT_END})`,
      entityId: searchIndex.entityId,
      entityType: searchIndex.entityType,
      // a key match ranks with a title match: a key is how its task is named elsewhere
      rank: sql<number>`bm25(${searchIndex}, 10.0, 1.0, 10.0)`.as('match_rank'),
    })
    .from(searchIndex)
    .where(
      and(
        sql`${searchIndex} MATCH ${ftsQuery}`,
        entityType.length ? inArray(searchIndex.entityType, entityType) : undefined,
        ...notExcluded(db, exclude),
      ),
    )
    .orderBy(sql`match_rank`)
    .$dynamic();
  if (limit) ranked.limit(limit);
  const matches = ranked.all();

  // 2. The entities, a query per type, kept in the matches' order
  const entities = entitiesOf(db, matches, now);
  const meetings = withMeetings
    ? seriesMeetings(db, [...entities.event.values()], meetingRange(now), exclude)
    : undefined;
  return matches.flatMap(({ entityType: type, entityId, ...match }) => {
    const entity = entities[type].get(entityId);
    if (!entity) return [];
    return [
      {
        entityType: type,
        entity,
        title: highlightToHtml(match.title),
        body: highlightToHtml(match.body),
        key: match.key ? highlightToHtml(match.key) : null,
        rank: match.rank,
        ...(type === 'event' && meetings?.get(entity.id as EventId)),
      } as SearchResult,
    ];
  });
}

/**
 * What each series among `found` has in the range (`SearchResult.meetings`), on any calendar,
 * shown or hidden, as search finds events on both. Its own occurrences, and its overrides that read as it
 * does: any other is a result of its own (`searchableEvents`).
 */
function seriesMeetings(
  db: Db,
  found: Event[],
  range: DayRange,
  { linkedFrom }: SearchExclude,
): Map<EventId, Pick<SearchResult<'event'>, 'meetings' | 'excludedMeetings'>> {
  const series = found.filter((event) => event.recurrenceRule !== null);
  // a search finds few series, most without an override: nothing to read for those
  const overridden = series.filter((event) => event.overrideStarts.length > 0);
  const overrides = overridesBetween(
    db,
    overridden.map(({ id }) => id),
    range,
  );
  const linked = linkedFrom
    ? linkedMeetings(
        db,
        series.map(({ id }) => id),
        linkedFrom,
      )
    : undefined;
  return new Map(
    series.map((event) => {
      const own = overrides.filter((row) => row.seriesId === event.id && sameText(row, event));
      const inRange = [event, ...own]
        .flatMap((row) => meetingsIn(row, range))
        .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
      if (!linked) return [event.id, { meetings: inRange }];
      const taken = linked.get(event.id) ?? [];
      const meetings = withoutLinked(inRange, taken);
      return [
        event.id,
        {
          meetings,
          excludedMeetings: {
            inRange: meetings.length < inRange.length,
            originalStarts: taken,
          },
        },
      ];
    }),
  );
}

/**
 * The conditions `exclude` puts on the entries: each kind of link is the ids of the items that have
 * it, which the entry is none of.
 */
function notExcluded(db: Db, { linksTo = [], linkedFrom = [] }: SearchExclude): SQL[] {
  const noteIds = (link: SQLiteColumn) =>
    db.select({ id: notes.id }).from(notes).where(isNotNull(link));
  const taskIds = (link: SQLiteColumn) =>
    db.select({ id: tasks.id }).from(tasks).where(isNotNull(link));
  // the notes and tasks with a link to each
  const linkingTo = {
    event: () => [noteIds(notes.linkedEventId), taskIds(tasks.linkedEventId)],
    task: () => [noteIds(notes.linkedTaskId)],
    note: () => [taskIds(tasks.linkedNoteId)],
  } satisfies Record<SearchLinkTarget, () => unknown>;
  // the tasks and events each links to
  const linkedBy = {
    note: () => [
      db
        .select({ id: sql<string>`${notes.linkedTaskId}` })
        .from(notes)
        .where(and(isNull(notes.archivedAt), isNotNull(notes.linkedTaskId))),
      // an instance by its ref in normal form: its series, or itself, and its original start. A
      // series has no original start, so it never matches
      db
        .select({ id: events.id })
        .from(events)
        .innerJoin(
          notes,
          and(
            eq(notes.linkedEventId, sql`coalesce(${events.seriesId}, ${events.id})`),
            eq(notes.linkedEventOriginalStart, events.originalStartAt),
          ),
        )
        .where(isNull(notes.archivedAt)),
    ],
  } satisfies Record<SearchLinkSource, () => unknown>;
  return [
    ...linksTo.flatMap((kind) => linkingTo[kind]()),
    ...linkedFrom.flatMap((kind) => linkedBy[kind]()),
  ].map((ids) => notInArray(searchIndex.entityId, ids));
}

// Each matched entity by id, per type: its unarchived row with the details its list adds.
function entitiesOf(
  db: Db,
  matches: { entityType: SearchEntityType; entityId: string }[],
  now: Date,
) {
  const idsOf = (type: SearchEntityType) =>
    matches.filter((match) => match.entityType === type).map((match) => match.entityId);
  const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));
  const read = <T>(ids: string[], load: () => T[]) => (ids.length ? load() : []);

  const taskIds = idsOf('task') as TaskId[];
  const noteIds = idsOf('note') as NoteId[];
  const projectIds = idsOf('project') as ProjectId[];
  const eventIds = idsOf('event') as EventId[];
  return {
    task: byId(
      read(taskIds, () =>
        withListDetails(
          db,
          db
            .select()
            .from(tasks)
            .where(and(inArray(tasks.id, taskIds), isNull(tasks.archivedAt)))
            .all(),
          now,
        ),
      ),
    ),
    note: byId(
      read(noteIds, () =>
        withNoteListDetails(
          db,
          db
            .select()
            .from(notes)
            .where(and(inArray(notes.id, noteIds), isNull(notes.archivedAt)))
            .all(),
        ),
      ),
    ),
    project: byId(
      read(projectIds, () =>
        withProjectListDetails(
          db,
          db
            .select()
            .from(projects)
            .where(and(inArray(projects.id, projectIds), isNull(projects.archivedAt)))
            .all(),
          now,
        ),
      ),
    ),
    event: byId(
      read(eventIds, () =>
        withEventDetails(db, db.select().from(events).where(inArray(events.id, eventIds)).all()),
      ),
    ),
  } satisfies { [K in SearchEntityType]: Map<string, SearchResult<K>['entity']> };
}

/**
 * How many entries match `query`, of each type: all of them, with no limit, so a type filter
 * can say how many it has before they are listed. Counts the index's entries, so an entry whose
 * row is gone is counted though `search` leaves it out (the index follows every write, so that is
 * a moment at most). One FTS query, grouped by type, with no highlighting.
 */
export function searchCounts(db: Db, query: string): SearchCounts {
  const counts: SearchCounts = { task: 0, note: 0, project: 0, event: 0 };
  const ftsQuery = toFtsQuery(query);
  if (!ftsQuery) return counts;

  const rows = db
    .select({ entityType: searchIndex.entityType, count: count() })
    .from(searchIndex)
    .where(sql`${searchIndex} MATCH ${ftsQuery}`)
    .groupBy(searchIndex.entityType)
    .all();
  for (const row of rows) counts[row.entityType] = row.count;
  return counts;
}

/**
 * Whether a rebuild has ever finished in this workspace. Until one has (a workspace from before
 * `index_builds`, or after a migration that changed the index), items saved earlier may be
 * missing from search; after it, saves keep the index in step.
 */
export function isSearchBuilt(db: Db): boolean {
  return isIndexBuilt(db, 'search');
}
