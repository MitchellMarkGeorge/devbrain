import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import path from 'node:path';
import { stripMarkdown } from '../shared/markdown';
import { errorClass } from '../shared/logger';
import { isIndexBuilt, markIndexBuilt } from '../shared/index-builds';
import { readNoteFile } from '../local/notes';
import {
  type DayRange,
  type Event,
  LinkState,
  type Note,
  type Project,
  type SearchCounts,
  type SearchEntityType,
  type SearchExclude,
  type SearchLinkSource,
  type SearchLinkTarget,
  type SearchResult,
  type Task,
} from '@common/types';
import type { IndexEntity, RebuildResult, SearchOptions } from './types';
import { HIGHLIGHT_END, HIGHLIGHT_START, highlightToHtml, toFtsQuery } from './utils';
import { and, count, eq, inArray, isNotNull, isNull, not, notInArray, sql, SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { tasks } from '@main/db/schema/tasks';
import { externalLinks } from '@main/db/schema/integrations';
import { projects } from '@main/db/schema/projects';
import { notes } from '@main/db/schema/notes';
import { events } from '@main/db/schema/events';
import { hasLinkInState } from '../integrations/refs';
import { searchIndex } from './search-index';
import { searchIndexEntries } from '@main/db/schema/search';
import { withListDetails } from '../tasks/details';
import { withNoteListDetails } from '../notes/details';
import { withProjectListDetails } from '../projects/details';
import { overridesBetween, withEventDetails } from '../events/service';
import { linkedMeetings, meetingsIn, withoutLinked } from '../events/meetings';
import type { EventRow } from '../events/model';
import { meetingRange } from '@common/occurrences';

// entries per statement when writing many at once: an INSERT binds six values per entry, a DELETE
// one, both well under SQLite's limit of 32,766 variables in one statement
const INSERT_CHUNK = 1000;
const DELETE_CHUNK = 10_000;
// task ids per lookup of their keys, under the same limit
const KEY_LOOKUP_CHUNK = 5000;

// The note files read for one call, and the notes whose content a write indexed while they were
// being read: those writes are newer than the files read, so their entries are kept.
interface NoteFileRead {
  bodies: Map<NoteId, string>;
  unreadable: NoteId[];
  written: Set<NoteId>;
}

export class SearchService {
  private workspaceNotesPath: string;
  // one set per note file read in flight; indexNoteContent adds the note it indexes to each
  private readonly noteWrites = new Set<Set<NoteId>>();
  // index writes waiting on note files, until they settle; see whenIdle
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly db: BetterSQLite3Database,
    workspacePath: string,
    // the time meetings are offered around; fixed in tests
    private readonly now: () => Date = () => new Date(),
  ) {
    this.workspaceNotesPath = path.join(workspacePath, 'notes');
  }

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
  search({
    query,
    entityType,
    limit,
    exclude = {},
    withMeetings = false,
  }: SearchOptions): SearchResult[] {
    const ftsQuery = toFtsQuery(query);
    if (!ftsQuery) return [];

    // 1. The best matches, highlighted: ranked and cut to `limit`, so FTS5 builds titles and
    //    snippets only for the matches returned.
    const ranked = this.db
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
          ...this.notExcluded(exclude),
        ),
      )
      .orderBy(sql`match_rank`)
      .$dynamic();
    if (limit) ranked.limit(limit);
    const matches = ranked.all();

    // 2. The entities, a query per type, kept in the matches' order
    const entities = this.entitiesOf(matches);
    const meetings = withMeetings
      ? this.seriesMeetings([...entities.event.values()], meetingRange(this.now()), exclude)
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
  private seriesMeetings(
    found: Event[],
    range: DayRange,
    { linkedFrom }: SearchExclude,
  ): Map<EventId, Pick<SearchResult<'event'>, 'meetings' | 'excludedMeetings'>> {
    const series = found.filter((event) => event.recurrenceRule !== null);
    // a search finds few series, most without an override: nothing to read for those
    const overridden = series.filter((event) => event.overrideStarts.length > 0);
    const overrides = overridesBetween(
      this.db,
      overridden.map(({ id }) => id),
      range,
    );
    const linked = linkedFrom
      ? linkedMeetings(
          this.db,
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
  private notExcluded({ linksTo = [], linkedFrom = [] }: SearchExclude): SQL[] {
    const { db } = this;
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
  private entitiesOf(matches: { entityType: SearchEntityType; entityId: string }[]) {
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
            this.db,
            this.db
              .select()
              .from(tasks)
              .where(and(inArray(tasks.id, taskIds), isNull(tasks.archivedAt)))
              .all(),
          ),
        ),
      ),
      note: byId(
        read(noteIds, () =>
          withNoteListDetails(
            this.db,
            this.db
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
            this.db,
            this.db
              .select()
              .from(projects)
              .where(and(inArray(projects.id, projectIds), isNull(projects.archivedAt)))
              .all(),
          ),
        ),
      ),
      event: byId(
        read(eventIds, () =>
          withEventDetails(
            this.db,
            this.db.select().from(events).where(inArray(events.id, eventIds)).all(),
          ),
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
  counts(query: string): SearchCounts {
    const counts: SearchCounts = { task: 0, note: 0, project: 0, event: 0 };
    const ftsQuery = toFtsQuery(query);
    if (!ftsQuery) return counts;

    const rows = this.db
      .select({ entityType: searchIndex.entityType, count: count() })
      .from(searchIndex)
      .where(sql`${searchIndex} MATCH ${ftsQuery}`)
      .groupBy(searchIndex.entityType)
      .all();
    for (const row of rows) counts[row.entityType] = row.count;
    return counts;
  }

  indexTask(task: Task) {
    this.indexTasks([task]);
  }

  /**
   * Indexes a task just created, which has no entry yet: it only inserts, skipping the lookup a
   * replace makes, which keeps an import of thousands of rows cheap.
   */
  indexCreatedTask(task: Task): void {
    this.addEntries(this.taskEntities([task]));
  }

  async indexNote(note: Note) {
    await this.indexNotes([note]);
  }

  // a note just created, from its markdown; only inserts, as indexCreatedTask does
  indexCreatedNote(note: Note, content: string): void {
    this.addEntries([
      {
        title: note.title,
        body: stripMarkdown(content.trim()),
        key: '',
        entityId: note.id,
        entityType: 'note',
      },
    ]);
    for (const written of this.noteWrites) written.add(note.id);
  }

  // indexes a note from its markdown, for a write that has it in hand; indexNotes reads the files
  indexNoteContent(note: Note, content: string): void {
    this.upsertIndexBatch([
      {
        title: note.title,
        body: stripMarkdown(content.trim()),
        key: '',
        entityId: note.id,
        entityType: 'note',
      },
    ]);
    for (const written of this.noteWrites) written.add(note.id);
  }

  /**
   * Indexes these notes from their files, for notes coming back into search with no content in
   * hand, such as restored ones. Only notes still active once their files are read are indexed,
   * and a note whose content a write indexed meanwhile keeps that write's entry. A file that can't
   * be read keeps only its own note out. Returns the ids of the notes whose files couldn't be read.
   */
  async indexNoteFiles(ids: NoteId[]): Promise<NoteId[]> {
    if (ids.length === 0) return [];
    return this.withNoteFiles(inArray(notes.id, ids), ({ bodies, unreadable, written }) => {
      const current = this.activeNotes(inArray(notes.id, [...bodies.keys()]));
      this.upsertIndexBatch(
        current.filter(({ id }) => !written.has(id)).map((note) => noteEntity(note, bodies)),
      );
      return unreadable;
    });
  }

  /**
   * Rebuilds the whole index from the current rows and note files, to repair one that drifted.
   * Indexes what the services keep searchable: active tasks, projects and notes, and every event
   * except those whose provider item was removed and the overrides that read as their series
   * (`searchableEvents`). The old entries are replaced in one transaction,
   * once the note files are read, so searches see the old index until then. A note whose content a
   * write indexed meanwhile keeps that entry; one whose file can't be read is left out and
   * reported. Marks the index built (isBuilt) in the same transaction.
   */
  /**
   * Whether a rebuild has ever finished in this workspace. Until one has (a workspace from before
   * `index_builds`, or after a migration that changed the index), items saved earlier may be
   * missing from search; after it, saves keep the index in step.
   */
  isBuilt(): boolean {
    return isIndexBuilt(this.db, 'search');
  }

  async rebuild(): Promise<RebuildResult> {
    return this.withNoteFiles(undefined, ({ bodies, unreadable, written }) => {
      const entities: IndexEntity[] = [
        ...this.allTaskEntities(),
        ...this.db
          .select()
          .from(projects)
          .where(isNull(projects.archivedAt))
          .all()
          .map((project) => projectEntity(project)),
        ...searchableEvents(
          this.db
            .select()
            .from(events)
            .where(not(hasLinkInState('event', events.id, LinkState.REMOVED)))
            .all(),
        ).indexed.map((event) => eventEntity(event)),
        ...this.activeNotes(inArray(notes.id, [...bodies.keys()]))
          .filter(({ id }) => !written.has(id))
          .map((note) => noteEntity(note, bodies)),
      ];

      // every entry but those of the notes written meanwhile, and with them any row the map lost
      // track of (the drift a rebuild repairs): one pass over the index
      if (written.size === 0) {
        this.db.run(sql`DELETE FROM search_index`);
        this.db.run(sql`DELETE FROM search_index_entries`);
      } else {
        const kept = sql.join(
          [...written].map((id) => sql`${id}`),
          sql.raw(', '),
        );
        this.db.run(
          sql`DELETE FROM search_index WHERE rowid NOT IN
              (SELECT row_id FROM search_index_entries WHERE entity_id IN (${kept}))`,
        );
        this.db.run(sql`DELETE FROM search_index_entries WHERE entity_id NOT IN (${kept})`);
      }
      this.insertEntries(entities);
      markIndexBuilt(this.db, 'search');
      const [[indexed]] = this.db.values<[number]>(sql`SELECT count(*) FROM search_index`);
      return { indexed, unreadableNoteIds: unreadable };
    });
  }

  indexProject(project: Project) {
    this.indexProjects([project]);
  }

  indexEvent(event: EventRow) {
    this.indexEvents([event]);
  }

  // plural counterparts to the single-entity methods above — the whole batch
  // is deleted+inserted as one DELETE and one multi-row INSERT inside one
  // transaction, instead of a DELETE+INSERT pair per entity. Matters once
  // you're indexing more than a handful of rows at a time (e.g. a bulk
  // (re)index or a seed script).
  indexTasks(tasks: Task[]): void {
    this.upsertIndexBatch(this.taskEntities(tasks));
  }

  indexNotes(notes: Note[]): Promise<void> {
    return this.track(async () => {
      // the DB only keeps a truncated plaintext preview — read each note's
      // backing markdown file for the full body and strip its formatting so
      // the index holds plain, searchable text. The file reads are resolved
      // up front so the transaction below only ever does synchronous work.
      const entities = await Promise.all(
        notes.map(async (note) => {
          const { content } = await readNoteFile(this.noteFilePath(note.id));
          return {
            title: note.title,
            body: stripMarkdown(content.trim()),
            key: '',
            entityId: note.id,
            entityType: 'note' as const,
          };
        }),
      );
      this.upsertIndexBatch(entities);
    });
  }

  indexProjects(projects: Project[]): void {
    this.upsertIndexBatch(projects.map((project) => projectEntity(project)));
  }

  /**
   * Indexes these events as they are now, by the rule of `searchableEvents`: an override has an
   * entry only while its title or description differs from its series'. So the overrides of a
   * series written here are looked at again (a renamed series can make one differ, or match again),
   * and an override is compared with its series as stored. Overrides whose provider item was
   * removed stay out, as sync removed them. Inside the caller's transaction, if it has one.
   */
  indexEvents(written: EventRow[]): void {
    if (written.length === 0) return;
    const seriesIds = written.filter((event) => event.recurrenceRule !== null).map(({ id }) => id);
    const writtenIds = new Set(written.map(({ id }) => id));
    // the rows of the series written, and the series of the rows written, as stored
    const rows = seriesIds.length
      ? this.db
          .select()
          .from(events)
          .where(
            and(
              inArray(events.seriesId, seriesIds),
              not(hasLinkInState('event', events.id, LinkState.REMOVED)),
            ),
          )
          .all()
          .filter(({ id }) => !writtenIds.has(id))
      : [];
    const parentIds = written
      .map((event) => event.seriesId)
      .filter((id): id is EventId => id !== null && !writtenIds.has(id));
    const parents = parentIds.length
      ? this.db.select().from(events).where(inArray(events.id, parentIds)).all()
      : [];
    const { indexed, left } = searchableEvents([...written, ...rows], parents);
    this.db.transaction(() => {
      this.removeFromIndex(left.map(({ id }) => id));
      this.upsertIndexBatch(indexed.map((event) => eventEntity(event)));
    });
  }

  /**
   * Resolves once every index write waiting on note files has settled: those of indexNotes,
   * indexNoteFiles and rebuild, including ones started while waiting. Every other write is
   * synchronous. Never rejects; each caller still gets its own call's error. The workspace waits
   * on this before closing the database.
   */
  async whenIdle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all(this.pending);
  }

  // drops the entries for these entities, e.g. synced rows that left scope; ids with no entry
  // are ignored
  removeFromIndex(entityIds: IndexEntity['entityId'][]): void {
    if (entityIds.length === 0) return;
    this.db.transaction(() => this.deleteEntries(entityIds));
  }

  // changes an entry's title and keeps its body; an entity with no entry is ignored
  updateIndexedTitle(entityId: IndexEntity['entityId'], title: string): void {
    this.db.run(
      sql`UPDATE search_index SET title = ${title}
          WHERE rowid = (SELECT row_id FROM search_index_entries WHERE entity_id = ${entityId})`,
    );
  }

  /**
   * The entries of these tasks, each with its provider key (ENG-123) when it has a link with one, in
   * any state: a detached task still shows its key, so it is still found by it. The key lives on
   * the link, so one query reads the keys of the whole batch.
   */
  private taskEntities(rows: Pick<Task, 'id' | 'title' | 'description'>[]): IndexEntity[] {
    if (rows.length === 0) return [];
    const keys = new Map<string, string>();
    const ids = rows.map(({ id }) => id);
    for (let i = 0; i < ids.length; i += KEY_LOOKUP_CHUNK) {
      for (const { taskId, key } of this.db
        .select({ taskId: externalLinks.taskId, key: externalLinks.externalKey })
        .from(externalLinks)
        .where(
          and(
            inArray(externalLinks.taskId, ids.slice(i, i + KEY_LOOKUP_CHUNK)),
            isNotNull(externalLinks.externalKey),
          ),
        )
        .all()) {
        keys.set(taskId!, key!);
      }
    }
    return rows.map((task) => taskEntity(task, keys.get(task.id) ?? ''));
  }

  // every active task's entry, for a rebuild: the keys of every task link read at once
  private allTaskEntities(): IndexEntity[] {
    const keys = new Map(
      this.db
        .select({ taskId: externalLinks.taskId, key: externalLinks.externalKey })
        .from(externalLinks)
        .where(and(isNotNull(externalLinks.taskId), isNotNull(externalLinks.externalKey)))
        .all()
        .map(({ taskId, key }) => [taskId!, key!]),
    );
    return this.db
      .select()
      .from(tasks)
      .where(isNull(tasks.archivedAt))
      .all()
      .map((task) => taskEntity(task, keys.get(task.id) ?? ''));
  }

  private noteFilePath(id: NoteId): string {
    return path.join(this.workspaceNotesPath, `${id}.md`);
  }

  // the active notes matching `condition`, as they are now
  private activeNotes(condition: SQL) {
    return this.db
      .select()
      .from(notes)
      .where(and(condition, isNull(notes.archivedAt)))
      .all();
  }

  /**
   * Reads the files of the active notes matching `condition` (every active note when left out),
   * then runs `write` in one transaction. Nothing else runs between `write` reading the rows and
   * writing the index, so it sees the notes as they are then, and which of them a write indexed
   * while the files were read.
   */
  private withNoteFiles<T>(
    condition: SQL | undefined,
    write: (read: NoteFileRead) => T,
  ): Promise<T> {
    return this.track(async () => {
      const written = new Set<NoteId>();
      this.noteWrites.add(written);
      try {
        const ids = this.db
          .select({ id: notes.id })
          .from(notes)
          .where(and(condition, isNull(notes.archivedAt)))
          .all()
          .map(({ id }) => id);
        const files = await Promise.allSettled(
          ids.map((id) => readNoteFile(this.noteFilePath(id))),
        );

        const bodies = new Map<NoteId, string>();
        const unreadable: NoteId[] = [];
        files.forEach((file, i) => {
          if (file.status === 'fulfilled') {
            bodies.set(ids[i], stripMarkdown(file.value.content.trim()));
          } else {
            unreadable.push(ids[i]);
            // the class only: the error quotes the note's file path
            console.error(
              `Reading note ${ids[i]} for search failed error=${errorClass(file.reason)}`,
            );
          }
        });
        return this.db.transaction(() => write({ bodies, unreadable, written }));
      } finally {
        this.noteWrites.delete(written);
      }
    });
  }

  // runs `work` and keeps it in `pending` until it settles. Its synchronous start runs now, in the
  // caller's turn, so one started inside a transaction reads the rows that transaction sees.
  private track<T>(work: () => Promise<T>): Promise<T> {
    const running = work();
    const settled: Promise<void> = running.then(
      () => undefined,
      () => undefined,
    );
    this.pending.add(settled);
    settled.then(() => this.pending.delete(settled));
    return running;
  }

  // replaces these entities' entries, or adds them, in one transaction
  private upsertIndexBatch(entities: IndexEntity[]): void {
    if (entities.length === 0) return;
    this.db.transaction(() => {
      this.deleteEntries(entities.map(({ entityId }) => entityId));
      this.insertEntries(entities);
    });
  }

  /**
   * Adds the entries of entities just created, without looking for one to replace. Should one
   * have an entry after all, it is replaced, so an entity never ends with two.
   */
  private addEntries(entities: IndexEntity[]): void {
    this.db.transaction(() => {
      // one entry, as each created task or note is: two plain statements, the FTS row taking the
      // rowid the map just gave
      if (entities.length === 1) {
        const [{ title, body, key, entityId, entityType }] = entities;
        const mapped = this.db.run(
          sql`INSERT INTO search_index_entries (entity_id) VALUES (${entityId}) ON CONFLICT DO NOTHING`,
        );
        if (mapped.changes === 1) {
          this.db.run(
            sql`INSERT INTO search_index (rowid, title, body, key, entity_id, entity_type)
                VALUES (${mapped.lastInsertRowid}, ${title}, ${body}, ${key}, ${entityId}, ${entityType})`,
          );
          return;
        }
      }
      const added = this.insertEntries(entities, { skipIndexed: true });
      if (added < entities.length) this.upsertIndexBatch(entities);
    });
  }

  /**
   * Drops these entities' entries. search_index can't index entity_id, so finding an entry by it
   * reads the whole index; search_index_entries gives each one's rowid, which FTS5 looks up. An id
   * is enough to match on: ids are uuidv7s prefixed by entity type (@common/ids), unique across
   * every type. Runs inside the caller's transaction, so the two tables change together.
   */
  private deleteEntries(entityIds: readonly string[]): void {
    for (let i = 0; i < entityIds.length; i += DELETE_CHUNK) {
      const ids = sql.join(
        entityIds.slice(i, i + DELETE_CHUNK).map((id) => sql`${id}`),
        sql.raw(', '),
      );
      this.db.run(
        sql`DELETE FROM search_index WHERE rowid IN
            (SELECT row_id FROM search_index_entries WHERE entity_id IN (${ids}))`,
      );
      this.db.run(sql`DELETE FROM search_index_entries WHERE entity_id IN (${ids})`);
    }
  }

  /**
   * Adds entries for entities that have none: a row in search_index_entries for each, whose rowid
   * the FTS row then takes. An entity listed twice gets its last entry. Returns how many were
   * added: all of them, unless `skipIndexed` leaves out those that turn out to have an entry (the
   * map's unique entity id would otherwise fail the write). Runs inside the caller's transaction.
   */
  private insertEntries(
    entities: readonly IndexEntity[],
    { skipIndexed = false }: { skipIndexed?: boolean } = {},
  ): number {
    const unique = [...new Map(entities.map((entity) => [entity.entityId, entity])).values()];
    let added = 0;
    for (let i = 0; i < unique.length; i += INSERT_CHUNK) {
      const chunk = unique.slice(i, i + INSERT_CHUNK);
      const insert = this.db
        .insert(searchIndexEntries)
        .values(chunk.map(({ entityId }) => ({ entityId })));
      const rows = (skipIndexed ? insert.onConflictDoNothing() : insert).returning().all();
      if (rows.length === 0) continue;
      const rowIds = new Map(rows.map(({ entityId, rowId }) => [entityId, rowId]));
      this.db.run(
        insertQuery(
          chunk.filter(({ entityId }) => rowIds.has(entityId)),
          rowIds,
        ),
      );
      added += rows.length;
    }
    return added;
  }
}

function insertQuery(entities: readonly IndexEntity[], rowIds: ReadonlyMap<string, number>): SQL {
  const valueRows = sql.join(
    entities.map(
      ({ title, body, key, entityId, entityType }) =>
        sql`(${rowIds.get(entityId)}, ${title}, ${body}, ${key}, ${entityId}, ${entityType})`,
    ),
    sql.raw(', '),
  );
  return sql`INSERT INTO search_index (rowid, title, body, key, entity_id, entity_type) VALUES ${valueRows}`;
}

// what each entity type puts in the index; tables' rows and the services' types both fit
function taskEntity(task: Pick<Task, 'id' | 'title' | 'description'>, key: string): IndexEntity {
  return {
    title: task.title,
    body: task.description ?? '',
    key,
    entityId: task.id,
    entityType: 'task',
  };
}

function projectEntity(project: Pick<Project, 'id' | 'title' | 'description'>): IndexEntity {
  return {
    title: project.title,
    body: project.description ?? '',
    key: '',
    entityId: project.id,
    entityType: 'project',
  };
}

function eventEntity(event: Pick<Event, 'id' | 'title' | 'description'>): IndexEntity {
  return {
    title: event.title,
    body: event.description ?? '',
    key: '',
    entityId: event.id,
    entityType: 'event',
  };
}

type EventText = Pick<Event, 'id' | 'title' | 'description' | 'seriesId'>;

/**
 * Which of `rows` search has an entry for (docs/calendar/occurrence-links.md, "Search"): every event
 * but an override whose title and description are its series' (a moved occurrence, or one edited
 * in another way), which the series' result stands for. An override that differs ("1:1 –
 * performance review") is a result of its own. Each is compared with its series among `rows` or
 * `others`; one whose series is in neither is kept. `left` are the rows search has no entry for.
 */
export function searchableEvents<T extends EventText>(
  rows: readonly T[],
  others: readonly EventText[] = [],
): { indexed: T[]; left: T[] } {
  const byId = new Map<EventId, EventText>([...others, ...rows].map((row) => [row.id, row]));
  const indexed: T[] = [];
  const left: T[] = [];
  for (const row of rows) {
    const series = row.seriesId ? byId.get(row.seriesId) : undefined;
    (series && sameText(row, series) ? left : indexed).push(row);
  }
  return { indexed, left };
}

// whether two events read the same to search: the same title, and the same description, none
// being empty
function sameText(a: EventText, b: EventText): boolean {
  return a.title === b.title && (a.description ?? '') === (b.description ?? '');
}

// a note read by withNoteFiles: its title as it is now, its body from its file
function noteEntity(note: Pick<Note, 'id' | 'title'>, bodies: Map<NoteId, string>): IndexEntity {
  return {
    title: note.title,
    body: bodies.get(note.id)!,
    key: '',
    entityId: note.id,
    entityType: 'note',
  };
}
