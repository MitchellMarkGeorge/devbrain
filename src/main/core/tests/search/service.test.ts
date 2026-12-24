import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SearchService } from '../../search/service';
import { ArchiveService } from '../../archive/service';
import { NoteService } from '../../notes/service';
import { TaskService } from '../../tasks/service';
import { ProjectService } from '../../projects/service';
import { EventService } from '../../events/service';
import { CalendarService } from '../../calendars/service';
import { type EventId, type ExternalSourceId, generateId } from '@common/ids';
import {
  AuthType,
  LinkState,
  Provider,
  type SearchExclude,
  type SearchLinkTarget,
  type SearchResult,
  SourceType,
  TaskStatus,
} from '@common/types';
import { eq } from 'drizzle-orm';
import { tasks } from '@main/db/schema/tasks';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { createDb } from '../utils';
import { fromDateString, parseDateString, toDateString } from '@common/dates';

const TOMORROW = new Date(Date.now() + 86_400_000);
const TOMORROW_DAY = toDateString(TOMORROW);

let db: BetterSQLite3Database;
let workspacePath: string;
let searchService: SearchService;
let noteService: NoteService;
let taskService: TaskService;
let projectService: ProjectService;
let eventService: EventService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-search-service-'));
  searchService = new SearchService(db, workspacePath);
  noteService = new NoteService(db, workspacePath);
  taskService = new TaskService(db);
  projectService = new ProjectService(db, new TaskService(db));
  eventService = new EventService(db);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('SearchService — untrusted text', () => {
  it('returns titles and bodies escaped, with only its own <b> tags', async () => {
    const task = taskService.createTask({
      title: '<img src=x onerror=alert(1)> widget & "co"',
      description: 'Body with <script>alert(1)</script> and a widget',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const [result] = searchService.search({ query: 'widget', entityType: [] });
    expect(result.title).toBe(
      '&lt;img src=x onerror=alert(1)&gt; <b>widget</b> &amp; &quot;co&quot;',
    );
    expect(result.body).toBe('Body with &lt;script&gt;alert(1)&lt;/script&gt; and a <b>widget</b>');
  });

  it('keeps text that holds the marker characters itself to escaped text and <b> tags', async () => {
    const task = taskService.createTask({
      title: '\u0002<i>odd</i>\u0003 widget',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const [result] = searchService.search({ query: 'widget', entityType: [] });
    expect(result.title).toBe('<b>&lt;i&gt;odd&lt;/i&gt;</b> <b>widget</b>');
  });
});

describe('SearchService — indexTask', () => {
  it('indexes a task so it is findable by title', async () => {
    const task = taskService.createTask({
      title: 'Refactor payment pipeline',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const results = searchService.search({ query: 'pipeline', entityType: [] });
    expect(results).toHaveLength(1);
    // the matched term is highlighted in place, so the title comes back
    // wrapped rather than as the raw stored string
    expect(results[0]).toMatchObject({
      title: 'Refactor payment <b>pipeline</b>',
      entity: { id: task.id },
      entityType: 'task',
    });
  });

  it('indexes a task so it is findable by description', async () => {
    const task = taskService.createTask({
      title: 'Ship release',
      description: 'Coordinate with the infrastructure team on rollout',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const results = searchService.search({ query: 'infrastructure', entityType: [] });
    expect(results).toHaveLength(1);
    expect(results[0].entity.id).toBe(task.id);
  });

  it('indexes with an empty body when description is null', async () => {
    const task = taskService.createTask({ title: 'Untitled work item', dueDate: TOMORROW_DAY });
    searchService.indexTask(task);

    const results = searchService.search({ query: 'Untitled', entityType: [] });
    expect(results).toHaveLength(1);
    expect(results[0].body).toBe('');
  });

  it('re-indexing replaces the previous entry instead of duplicating it', async () => {
    const task = taskService.createTask({ title: 'Original title', dueDate: TOMORROW_DAY });
    searchService.indexTask(task);
    searchService.indexTask({ ...task, title: 'Updated title' });

    expect(searchService.search({ query: 'Original', entityType: [] })).toHaveLength(0);

    const updated = searchService.search({ query: 'Updated', entityType: [] });
    expect(updated).toHaveLength(1);
    expect(updated[0].entity.id).toBe(task.id);
  });
});

describe('SearchService — task keys', () => {
  let sourceId: ExternalSourceId;
  beforeEach(() => {
    const integrationId = db
      .insert(integrations)
      .values({
        provider: Provider.LINEAR,
        authType: AuthType.API_KEY,
        accountId: 'org:user',
        accountLabel: 'Ada',
        credentials: Buffer.from('ciphertext'),
      })
      .returning()
      .get().id;
    sourceId = db
      .insert(externalSources)
      .values({ integrationId, sourceType: SourceType.TASKS })
      .returning()
      .get().id;
  });

  // a task linked to a Linear issue with this key, as sync leaves it
  function linkedTask(title: string, key: string, state = LinkState.SYNCED) {
    const task = taskService.createTask({ title, dueDate: TOMORROW_DAY });
    db.insert(externalLinks)
      .values({
        sourceId,
        provider: Provider.LINEAR,
        externalId: `issue-${key}`,
        externalKey: key,
        externalUrl: `https://linear.app/acme/issue/${key}`,
        externalUpdatedAt: TOMORROW,
        lastSyncedAt: TOMORROW,
        state,
        taskId: task.id,
      })
      .run();
    return task;
  }

  const ids = (query: string) =>
    searchService.search({ query, entityType: [] }).map(({ entity }) => entity.id);

  it('finds a synced task by its key, a prefix of it, or its number, in any case', () => {
    const task = linkedTask('Fix the login flow', 'ENG-123');
    const other = linkedTask('Tidy the docs', 'OPS-45');
    searchService.indexTasks([task, other]);

    expect(ids('ENG-123')).toEqual([task.id]);
    expect(ids('ENG-12')).toEqual([task.id]);
    expect(ids('eng-123')).toEqual([task.id]);
    expect(ids('123')).toEqual([task.id]);
    expect(ids('ENG-124')).toEqual([]);
    expect(ids('ENG-123 login')).toEqual([task.id]);
    expect(searchService.counts('ENG-12').task).toBe(1);
  });

  it('highlights what matched in the key, and leaves the title alone when only the key did', () => {
    searchService.indexTask(linkedTask('Fix the login flow', 'ENG-123'));

    expect(searchService.search({ query: 'ENG-12', entityType: [] })[0]).toMatchObject({
      title: 'Fix the login flow',
      key: '<b>ENG-123</b>',
      entity: { external: { key: 'ENG-123' } },
    });
    expect(searchService.search({ query: 'login', entityType: [] })[0]).toMatchObject({
      title: 'Fix the <b>login</b> flow',
      key: 'ENG-123',
    });
  });

  it('gives a null key for an entry with none', () => {
    const task = taskService.createTask({ title: 'Local work', dueDate: TOMORROW_DAY });
    searchService.indexTask(task);
    searchService.indexProject(projectService.createProject({ title: 'Local plan' }));

    expect(searchService.search({ query: 'local', entityType: [] }).map(({ key }) => key)).toEqual([
      null,
      null,
    ]);
  });

  it('finds a detached task by the key it still shows, and no local task by one', () => {
    const detached = linkedTask('Detached work', 'ENG-7', LinkState.DETACHED);
    const local = taskService.createTask({ title: 'ENG work', dueDate: TOMORROW_DAY });
    searchService.indexTasks([detached, local]);

    expect(ids('ENG-7')).toEqual([detached.id]);
  });

  it('follows a key that changed when the task is indexed again', () => {
    const task = linkedTask('Moved issue', 'ENG-123');
    searchService.indexTask(task);
    db.update(externalLinks)
      .set({ externalKey: 'OPS-9' })
      .where(eq(externalLinks.taskId, task.id))
      .run();
    searchService.indexTask(task);

    expect(ids('ENG-123')).toEqual([]);
    expect(ids('OPS-9')).toEqual([task.id]);
  });

  it('indexes the key of a created task and of every task in a rebuild', async () => {
    const created = linkedTask('Created', 'ENG-1');
    searchService.indexCreatedTask(created);
    expect(ids('ENG-1')).toEqual([created.id]);

    const rebuilt = linkedTask('Rebuilt', 'OPS-2');
    await searchService.rebuild();
    expect(ids('OPS-2')).toEqual([rebuilt.id]);
    expect(ids('ENG-1')).toEqual([created.id]);
  });
});

describe('SearchService — indexProject', () => {
  it('indexes a project so it is findable by title and description', async () => {
    const project = projectService.createProject({
      title: 'Q3 Roadmap',
      description: 'Plan the migration to the new billing provider',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexProject(project);

    expect(searchService.search({ query: 'Roadmap', entityType: [] })).toHaveLength(1);
    const byDescription = searchService.search({ query: 'billing', entityType: [] });
    expect(byDescription).toHaveLength(1);
    expect(byDescription[0].entityType).toBe('project');
  });

  it('indexes with an empty body when description is null', async () => {
    const project = projectService.createProject({
      title: 'Untitled project',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexProject(project);

    const results = searchService.search({ query: 'Untitled', entityType: [] });
    expect(results[0].body).toBe('');
  });

  it('re-indexing replaces the previous entry instead of duplicating it', async () => {
    const project = projectService.createProject({ title: 'Alpha', dueDate: TOMORROW_DAY });
    searchService.indexProject(project);
    searchService.indexProject({ ...project, title: 'Beta' });

    expect(searchService.search({ query: 'Alpha', entityType: [] })).toHaveLength(0);
    expect(searchService.search({ query: 'Beta', entityType: [] })).toHaveLength(1);
  });
});

describe('SearchService — removeFromIndex', () => {
  it('removes only the given entities, across entity types', async () => {
    const kept = taskService.createTask({ title: 'Deploy kept', dueDate: TOMORROW_DAY });
    const task = taskService.createTask({ title: 'Deploy removed', dueDate: TOMORROW_DAY });
    const project = projectService.createProject({
      title: 'Deploy project',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTasks([kept, task]);
    searchService.indexProject(project);

    searchService.removeFromIndex([task.id, project.id]);

    const results = searchService.search({ query: 'Deploy', entityType: [] });
    expect(results.map((r) => r.entity.id)).toEqual([kept.id]);
  });

  it('ignores ids with no entry and an empty list', async () => {
    const task = taskService.createTask({ title: 'Still here', dueDate: TOMORROW_DAY });
    searchService.indexTask(task);

    searchService.removeFromIndex([]);
    searchService.removeFromIndex([generateId('task')]);

    expect(searchService.search({ query: 'Still', entityType: [] })).toHaveLength(1);
  });

  it('an entity removed and indexed again is findable again', async () => {
    const task = taskService.createTask({ title: 'Boomerang', dueDate: TOMORROW_DAY });
    searchService.indexTask(task);
    searchService.removeFromIndex([task.id]);
    expect(searchService.search({ query: 'Boomerang', entityType: [] })).toHaveLength(0);

    searchService.indexTask(task);

    expect(searchService.search({ query: 'Boomerang', entityType: [] })).toHaveLength(1);
  });
});

describe('SearchService — indexEvent', () => {
  it('indexes an event so it is findable by title and description', async () => {
    const event = eventService.createEvent({
      title: 'Design review',
      description: 'Walk through the new onboarding flow mockups',
      startAt: TOMORROW,
      endAt: TOMORROW,
    });
    searchService.indexEvent(event);

    expect(searchService.search({ query: 'review', entityType: [] })).toHaveLength(1);
    const byDescription = searchService.search({ query: 'onboarding', entityType: [] });
    expect(byDescription).toHaveLength(1);
    expect(byDescription[0].entityType).toBe('event');
  });

  it('indexes with an empty body when description is null', async () => {
    const event = eventService.createEvent({
      title: 'Quick sync',
      startAt: TOMORROW,
      endAt: TOMORROW,
    });
    searchService.indexEvent(event);

    const results = searchService.search({ query: 'sync', entityType: [] });
    expect(results[0].body).toBe('');
  });

  it('re-indexing replaces the previous entry instead of duplicating it', async () => {
    const event = eventService.createEvent({
      title: 'Old title',
      startAt: TOMORROW,
      endAt: TOMORROW,
    });
    searchService.indexEvent(event);
    searchService.indexEvent({ ...event, title: 'New title' });

    expect(searchService.search({ query: 'Old', entityType: [] })).toHaveLength(0);
    expect(searchService.search({ query: 'New', entityType: [] })).toHaveLength(1);
  });

  it("indexes a meeting's row only while its title or description differs from its series'", () => {
    const series = eventService.createEvent({
      title: 'Standup',
      description: 'Yesterday, today, blockers',
      startAt: new Date('2026-10-05T09:00:00Z'),
      endAt: new Date('2026-10-05T09:15:00Z'),
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });
    const row = eventService.updateOccurrence(
      { seriesId: series.id, originalStartAt: new Date('2026-10-06T09:00:00Z') },
      'this',
      { location: 'Room 2' },
    );
    searchService.indexEvents([eventService.getById(series.id), row]);
    const ids = (query: string) =>
      searchService.search({ query, entityType: ['event'] }).map(({ entity }) => entity.id);
    // the same text: the series stands for it
    expect(ids('Standup')).toEqual([series.id]);

    // a description of its own: a result of its own
    searchService.indexEvent(eventService.updateEvent(row.id, { description: 'Demo day' }));
    expect(ids('Demo')).toEqual([row.id]);
    expect(ids('Standup').sort()).toEqual([series.id, row.id].sort());
  });
});

describe('SearchService — indexNote', () => {
  it('indexes the note title even when the file body is empty', async () => {
    const note = await noteService.createNote({ title: 'Untitled Note Alpha' });
    await searchService.indexNote(note);

    const results = searchService.search({ query: 'Alpha', entityType: [] });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ entity: { id: note.id }, entityType: 'note', body: '' });
  });

  it('reads the backing file and strips markdown formatting from the body', async () => {
    const note = await noteService.createNote({ title: 'Recipe' });
    const updated = await noteService.updateNoteContent(
      note.id,
      '# Heading\n\nSome **bold** casserole instructions.',
    );

    await searchService.indexNote(updated);

    const results = searchService.search({ query: 'casserole', entityType: [] });
    expect(results).toHaveLength(1);
    expect(results[0].entity.id).toBe(note.id);
    expect(results[0].body).not.toContain('**');
    expect(results[0].body).not.toContain('#');
  });

  it('re-indexing replaces the previous entry instead of duplicating it', async () => {
    const note = await noteService.createNote({ title: 'Draft' });
    await searchService.indexNote(note);
    await noteService.updateNoteContent(note.id, 'finalized content');
    const updated = noteService.getById(note.id);
    await searchService.indexNote(updated);

    const results = searchService.search({ query: 'Draft', entityType: [] });
    expect(results).toHaveLength(1);
    expect(results[0].body).toContain('finalized content');
  });
});

describe('SearchService — indexNoteContent', () => {
  it('indexes the given markdown with its formatting stripped, without reading the file', async () => {
    const note = await noteService.createNote({ title: 'Recipe' });
    // the file is still empty: the body comes from the content passed in
    searchService.indexNoteContent(note, '# Heading\n\nSome **bold** casserole instructions.');

    const results = searchService.search({ query: 'casserole', entityType: ['note'] });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      entity: { id: note.id },
      entityType: 'note',
      title: 'Recipe',
    });
    expect(results[0].body).not.toContain('**');
    expect(results[0].body).not.toContain('#');
  });

  it('replaces the previous entry instead of duplicating it', async () => {
    const note = await noteService.createNote({ title: 'Draft' });
    searchService.indexNoteContent(note, 'first');
    searchService.indexNoteContent(note, 'second');

    const results = searchService.search({ query: 'Draft', entityType: [] });
    expect(results).toHaveLength(1);
    expect(results[0].body).toBe('second');
  });
});

describe('SearchService — indexCreatedTask and indexCreatedNote', () => {
  it('index a new row, and a later edit replaces that entry rather than adding one', async () => {
    const task = taskService.createTask({ title: 'Quarterly report', dueDate: TOMORROW_DAY });
    searchService.indexCreatedTask(task);
    searchService.indexTask({ ...task, description: 'revenue figures' });
    expect(searchService.search({ query: 'Quarterly', entityType: ['task'] })).toEqual([
      expect.objectContaining({
        entity: expect.objectContaining({ id: task.id }),
        body: 'revenue figures',
      }),
    ]);

    const note = await noteService.createNote({ title: 'Retro' });
    searchService.indexCreatedNote(note, '# What went **well**');
    expect(searchService.search({ query: 'well', entityType: ['note'] })).toEqual([
      expect.objectContaining({ entity: expect.objectContaining({ id: note.id }), title: 'Retro' }),
    ]);
    searchService.indexNoteContent(note, 'replaced');
    expect(searchService.search({ query: 'Retro', entityType: ['note'] })).toEqual([
      expect.objectContaining({ body: 'replaced' }),
    ]);
  });
});

// search_index_entries holds each entry's rowid by entity id, which every write finds its entry
// through (FTS5 can't index entity_id): the two tables must name the same rows
describe('SearchService — the index and its map of rowids', () => {
  const client = () => (db as unknown as { $client: import('better-sqlite3').Database }).$client;
  const entries = () =>
    client()
      .prepare(`SELECT rowid AS rowId, entity_id AS entityId FROM search_index ORDER BY rowid`)
      .all();
  const mapped = () =>
    client()
      .prepare(
        `SELECT row_id AS rowId, entity_id AS entityId FROM search_index_entries ORDER BY row_id`,
      )
      .all();

  it('stay in step through every kind of write', async () => {
    const first = taskService.createTask({ title: 'First', dueDate: TOMORROW_DAY });
    const second = taskService.createTask({ title: 'Second', dueDate: TOMORROW_DAY });
    const project = projectService.createProject({ title: 'Project', dueDate: TOMORROW_DAY });
    const note = await noteService.createNote({ title: 'Note' });

    searchService.indexCreatedTask(first);
    searchService.indexCreatedTask(first);
    searchService.indexTasks([first, second, { ...second, title: 'Second, renamed' }]);
    searchService.indexProject(project);
    searchService.indexCreatedNote(note, 'body');
    searchService.indexNoteContent(note, 'another body');
    searchService.updateIndexedTitle(note.id, 'Renamed');
    expect(entries()).toHaveLength(4);
    expect(mapped()).toEqual(entries());
    expect(searchService.search({ query: 'renamed', entityType: [] })).toHaveLength(2);

    searchService.removeFromIndex([first.id, project.id, generateId('task')]);
    expect(entries()).toHaveLength(2);
    expect(mapped()).toEqual(entries());
  });

  it('a rebuild drops an entry the map lost track of', async () => {
    const task = taskService.createTask({ title: 'Kept', dueDate: TOMORROW_DAY });
    searchService.indexTask(task);
    client().exec(
      `INSERT INTO search_index (title, body, key, entity_id, entity_type) VALUES ('Stray', '', '', 'tsk_stray', 'task')`,
    );

    await searchService.rebuild();

    expect(entries()).toHaveLength(1);
    expect(mapped()).toEqual(entries());
    expect(searchService.search({ query: 'Stray', entityType: [] })).toEqual([]);
  });

  it('writes a batch larger than one statement holds', () => {
    const many = Array.from({ length: 2_500 }, (_, i) =>
      taskService.createTask({ title: `Batch ${i}`, dueDate: TOMORROW_DAY }),
    );
    searchService.indexTasks(many);
    searchService.indexTasks(many);
    expect(entries()).toHaveLength(2_500);
    expect(mapped()).toEqual(entries());

    searchService.removeFromIndex(many.map((task) => task.id));
    expect(entries()).toEqual([]);
    expect(mapped()).toEqual([]);
  });
});

describe('SearchService — updateIndexedTitle', () => {
  it('changes the title and keeps the body', async () => {
    const note = await noteService.createNote({ title: 'Old' });
    searchService.indexNoteContent(note, 'kept body');

    searchService.updateIndexedTitle(note.id, 'New');

    expect(searchService.search({ query: 'Old', entityType: [] })).toEqual([]);
    expect(searchService.search({ query: 'New', entityType: [] })).toMatchObject([
      { entity: { id: note.id }, body: 'kept body' },
    ]);
  });

  it('ignores an entity with no entry', () => {
    searchService.updateIndexedTitle(generateId('note'), 'Nothing');

    expect(searchService.search({ query: 'Nothing', entityType: [] })).toEqual([]);
  });
});

describe('SearchService — search', () => {
  beforeEach(async () => {
    const task = taskService.createTask({
      title: 'Widget sprint planning',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const project = projectService.createProject({
      title: 'Widget launch',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexProject(project);

    const event = eventService.createEvent({
      title: 'Widget kickoff meeting',
      startAt: TOMORROW,
      endAt: TOMORROW,
    });
    searchService.indexEvent(event);
  });

  it('returns matches across all entity types when no filter is given', () => {
    const results = searchService.search({ query: 'Widget', entityType: [] });
    expect(results).toHaveLength(3);
  });

  it('filters results down to the requested entity types', () => {
    const results = searchService.search({ query: 'Widget', entityType: ['task'] });
    expect(results).toHaveLength(1);
    expect(results[0].entityType).toBe('task');
  });

  it('respects the limit option', () => {
    const results = searchService.search({ query: 'Widget', entityType: [], limit: 1 });
    expect(results).toHaveLength(1);
  });

  it('returns an empty array for a blank query', () => {
    expect(searchService.search({ query: '   ', entityType: [] })).toEqual([]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(searchService.search({ query: 'nonexistentterm', entityType: [] })).toEqual([]);
  });

  it('matches on a prefix of an indexed term', () => {
    const results = searchService.search({ query: 'Widg', entityType: [] });
    expect(results).toHaveLength(3);
  });

  it('returns an empty body snippet when there is no content', () => {
    // the 'Widget sprint planning' task from the outer beforeEach has no description
    const results = searchService.search({ query: 'Widget', entityType: ['task'] });
    expect(results[0].body).toBe('');
  });
});

describe('SearchService — the entities found', () => {
  it('gives a task as the task list returns it, as it is now', () => {
    const project = projectService.createProject({ title: 'Launch', dueDate: TOMORROW_DAY });
    // a subtask takes its parent's project
    const parent = taskService.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const task = taskService.createSubtask(parent.id, { title: 'Widget task' });
    searchService.indexTask(task);
    taskService.updateStatus(task.id, TaskStatus.IN_PROGRESS);

    expect(searchService.search({ query: 'widget', entityType: [] })).toMatchObject([
      {
        entityType: 'task',
        entity: {
          id: task.id,
          status: TaskStatus.IN_PROGRESS,
          parentTaskId: parent.id,
          parentTask: { id: parent.id, title: 'Parent' },
          project: { id: project.id, title: 'Launch' },
          external: null,
        },
      },
    ]);
  });

  it('gives a project with its colour and task counts, as the projects list does', () => {
    const coloured = projectService.createProject({
      title: 'Widget red',
      dueDate: TOMORROW_DAY,
      color: '#ff0000',
    });
    taskService.createTask({ title: 'Its task', dueDate: TOMORROW_DAY, projectId: coloured.id });
    searchService.indexProjects([coloured]);

    expect(searchService.search({ query: 'widget', entityType: ['project'] })).toMatchObject([
      {
        entityType: 'project',
        entity: { id: coloured.id, color: '#ff0000', stats: { totalTasks: 1 } },
      },
    ]);
  });

  it('gives a note and an event as their lists do', async () => {
    const note = await noteService.createNote({ title: 'Widget note' });
    searchService.indexNoteContent(note, '');
    const event = eventService.createEvent({
      title: 'Widget review',
      startAt: TOMORROW,
      endAt: TOMORROW,
      color: '#0000ff',
    });
    searchService.indexEvent(event);

    const results = searchService.search({ query: 'widget', entityType: [] });
    expect(results.find(({ entityType }) => entityType === 'note')).toMatchObject({
      entity: { id: note.id, title: 'Widget note', project: null, link: null },
    });
    expect(results.find(({ entityType }) => entityType === 'event')).toMatchObject({
      entity: { id: event.id, startAt: TOMORROW, color: '#0000ff', exdates: [] },
    });
  });

  it('leaves out an entry whose row is gone or archived', () => {
    // deleted without its entry: this service alone doesn't hear of the delete
    const gone = taskService.createTask({ title: 'Widget gone', dueDate: TOMORROW_DAY });
    const archived = taskService.createTask({ title: 'Widget archived', dueDate: TOMORROW_DAY });
    const kept = taskService.createTask({ title: 'Widget kept', dueDate: TOMORROW_DAY });
    searchService.indexTasks([gone, archived, kept]);
    db.delete(tasks).where(eq(tasks.id, gone.id)).run();
    db.update(tasks).set({ archivedAt: new Date() }).where(eq(tasks.id, archived.id)).run();

    expect(
      searchService.search({ query: 'widget', entityType: [] }).map(({ entity }) => entity.id),
    ).toEqual([kept.id]);
  });

  it("gives a synced task's provider link, and null for a local one", () => {
    const synced = taskService.createTask({ title: 'Widget synced', dueDate: TOMORROW_DAY });
    const local = taskService.createTask({ title: 'Widget local', dueDate: TOMORROW_DAY });
    searchService.indexTasks([synced, local]);
    const integrationId = db
      .insert(integrations)
      .values({
        provider: Provider.LINEAR,
        authType: AuthType.API_KEY,
        accountId: 'org:user',
        accountLabel: 'Ada',
        credentials: Buffer.from('ciphertext'),
      })
      .returning()
      .get().id;
    const sourceId = db
      .insert(externalSources)
      .values({ integrationId, sourceType: SourceType.TASKS })
      .returning()
      .get().id;
    db.insert(externalLinks)
      .values({
        sourceId,
        provider: Provider.LINEAR,
        externalId: 'issue-1',
        externalKey: 'ENG-124',
        externalUrl: 'https://linear.app/acme/issue/ENG-124',
        externalUpdatedAt: TOMORROW,
        lastSyncedAt: TOMORROW,
        taskId: synced.id,
      })
      .run();

    const results = searchService.search({ query: 'widget', entityType: ['task'] });
    expect(results.find(({ entity }) => entity.id === synced.id)).toMatchObject({
      entity: { external: { provider: Provider.LINEAR, state: LinkState.SYNCED, key: 'ENG-124' } },
    });
    expect(results.find(({ entity }) => entity.id === local.id)).toMatchObject({
      entity: { external: null },
    });
  });

  it('keeps the best-first order across types, and the limit', () => {
    const inBody = taskService.createTask({
      title: 'Body match',
      description: 'about the widget',
      dueDate: TOMORROW_DAY,
    });
    const inTitle = projectService.createProject({ title: 'Widget', dueDate: TOMORROW_DAY });
    searchService.indexTask(inBody);
    searchService.indexProject(inTitle);

    // the title weighs ten times the body (bm25 in search)
    expect(
      searchService.search({ query: 'widget', entityType: [] }).map(({ entity }) => entity.id),
    ).toEqual([inTitle.id, inBody.id]);
    expect(searchService.search({ query: 'widget', entityType: [], limit: 1 })).toMatchObject([
      { entityType: 'project', entity: { id: inTitle.id } },
    ]);
  });

  it('reads many matches of a type at once', () => {
    const created = Array.from({ length: 600 }, (_, i) =>
      taskService.createTask({ title: `Widget ${i}`, dueDate: TOMORROW_DAY }),
    );
    searchService.indexTasks(created);
    taskService.updateStatus(created[599].id, TaskStatus.COMPLETED);

    const results = searchService.search({ query: 'widget', entityType: ['task'] });
    expect(results).toHaveLength(600);
    expect(results.find(({ entity }) => entity.id === created[599].id)).toMatchObject({
      entity: { status: TaskStatus.COMPLETED },
    });
  });
});

describe('SearchService — what a picker leaves out', () => {
  const START = new Date('2026-06-02T14:00:00.000Z');
  const week = (n: number) => new Date(START.getTime() + n * 7 * 86_400_000);
  const find = (options: { exclude?: SearchExclude; limit?: number } = {}) =>
    searchService
      .search({ query: 'sync', entityType: [], ...options })
      .map(({ entity }) => entity.id)
      .sort();

  const event = (title: string, recurrenceRule?: string) => {
    const made = eventService.createEvent({
      title,
      startAt: START,
      endAt: new Date(START.getTime() + 1_800_000),
      timeZone: 'UTC',
      recurrenceRule,
    });
    searchService.indexEvent(made);
    return made;
  };
  const task = (options: Parameters<TaskService['createTask']>[0]) => {
    const made = taskService.createTask(options);
    searchService.indexTask(made);
    return made;
  };

  it('linkedFrom note drops the tasks and single events with a note, and keeps a series', async () => {
    const free = task({ title: 'sync free' });
    const noted = task({ title: 'sync noted' });
    const oneOff = event('sync one-off');
    const freeOneOff = event('sync another');
    const series = event('sync weekly', 'RRULE:FREQ=WEEKLY');
    const [taken, open] = [1, 2].map((n) => {
      const ref = { seriesId: series.id, originalStartAt: week(n) };
      const row = eventService.updateOccurrence(ref, 'this', { title: `sync renamed ${n}` });
      searchService.indexEvent(row);
      return row;
    });
    await noteService.createNote({ linkedTaskId: noted.id });
    await noteService.createNote({ linkedEventId: oneOff.id });
    // the renamed meeting's note names it by its series
    await noteService.createNote({ linkedEventId: taken.id });
    const trashed = await noteService.createNote({ linkedTaskId: free.id });
    new ArchiveService(db).archiveNote(trashed.id);

    expect(find({ exclude: { linkedFrom: ['note'] } })).toEqual(
      [free.id, freeOneOff.id, series.id, open.id].sort(),
    );
    // ⌘K, "@" and a task's Link to ask for neither, and find them all
    expect(find()).toEqual(
      [free.id, noted.id, oneOff.id, freeOneOff.id, series.id, taken.id, open.id].sort(),
    );
  });

  it('linksTo drops the notes and tasks with a link to any of the kinds', async () => {
    const oneOff = event('Demo');
    const plainNote = await noteService.createNote({ title: 'sync plain' });
    const eventNote = await noteService.createNote({
      title: 'sync event',
      linkedEventId: oneOff.id,
    });
    const plain = task({ title: 'sync plain task' });
    const taskNote = await noteService.createNote({ title: 'sync task', linkedTaskId: plain.id });
    for (const note of [plainNote, eventNote, taskNote]) await searchService.indexNote(note);
    const fromNote = task({ title: 'sync from note', linkedNoteId: plainNote.id });
    const fromEvent = task({ title: 'sync from event', linkedEventId: oneOff.id });

    const all = [plainNote, eventNote, plain, taskNote, fromNote, fromEvent];
    const without = (...left: { id: string }[]) =>
      all
        .filter((item) => !left.includes(item))
        .map(({ id }) => id)
        .sort();
    const findNotLinkingTo = (...linksTo: SearchLinkTarget[]) => find({ exclude: { linksTo } });
    expect(findNotLinkingTo('event')).toEqual(without(eventNote, fromEvent));
    expect(findNotLinkingTo('task')).toEqual(without(taskNote));
    expect(findNotLinkingTo('note')).toEqual(without(fromNote));
    expect(findNotLinkingTo('event', 'task', 'note')).toEqual([plainNote.id, plain.id].sort());
    // none given leaves nothing out
    expect(findNotLinkingTo()).toEqual(without());
  });

  it('leaves them out before the limit, so they take none of its rows', async () => {
    const free = task({ title: 'A long title about the weekly sync that ranks below the others' });
    for (let i = 0; i < 3; i++) {
      await noteService.createNote({ linkedTaskId: task({ title: 'sync' }).id });
    }
    expect(find({ limit: 1 })).not.toEqual([free.id]);
    expect(find({ limit: 1, exclude: { linkedFrom: ['note'] } })).toEqual([free.id]);
  });
});

describe('SearchService — the meetings of a series', () => {
  // Tuesdays at 14:00 UTC, from 2 June 2026
  const START = new Date('2026-06-02T14:00:00.000Z');
  const HOUR = 3_600_000;
  const week = (n: number, hours = 0) =>
    new Date(START.getTime() + n * 7 * 24 * HOUR + hours * HOUR);
  // searched on the 23rd: from the week before it to four weeks after, weeks 2 (the 16th) to 6
  // (14 July)
  const NOW = new Date('2026-06-23T12:00:00.000Z');
  beforeEach(() => {
    searchService = new SearchService(db, workspacePath, () => NOW);
  });
  const meeting = (n: number, startAt = week(n)) => ({ originalStart: week(n), startAt });

  const weekly = (
    fields: Partial<Parameters<EventService['createEvent']>[0]> = {},
  ): ReturnType<EventService['createEvent']> => {
    const made = eventService.createEvent({
      title: 'sync',
      startAt: START,
      endAt: new Date(START.getTime() + HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
      ...fields,
    });
    searchService.indexEvent(made);
    return made;
  };
  const edit = (seriesId: EventId, n: number, updates: { title?: string; startAt?: Date }) => {
    const row = eventService.updateOccurrence(
      { seriesId, originalStartAt: week(n) },
      'this',
      updates.startAt ? { ...updates, endAt: new Date(updates.startAt.getTime() + HOUR) } : updates,
    );
    searchService.indexEvent(row);
    return row;
  };
  const noteOn = (linkedEventId: EventId, n: number) =>
    noteService.createNote({ linkedEventId, linkedEventOriginalStart: week(n) });
  // sync's word that an event is gone from its provider, kept for what links to it
  const markRemoved = (eventId: EventId) => {
    const integrationId = db
      .insert(integrations)
      .values({
        provider: Provider.GOOGLE_CALENDAR,
        authType: AuthType.OAUTH,
        accountId: 'ada',
        accountLabel: 'Ada',
        credentials: Buffer.from('ciphertext'),
      })
      .returning()
      .get().id;
    const sourceId = db
      .insert(externalSources)
      .values({ integrationId, sourceType: SourceType.EVENTS })
      .returning()
      .get().id;
    db.insert(externalLinks)
      .values({
        sourceId,
        provider: Provider.GOOGLE_CALENDAR,
        externalId: 'gone',
        externalUrl: 'https://calendar.google.com/event?eid=gone',
        externalUpdatedAt: START,
        lastSyncedAt: START,
        state: LinkState.REMOVED,
        eventId,
      })
      .run();
  };
  const find = (options: { exclude?: SearchExclude; limit?: number } = {}) =>
    searchService.search({
      query: 'sync',
      entityType: ['event'],
      withMeetings: true,
      ...options,
    }) as SearchResult<'event'>[];

  it('gives a series its meetings around now, and only when asked for them', () => {
    const series = weekly();
    const [found] = find();
    expect(found.entity.id).toBe(series.id);
    expect(found.meetings).toEqual([2, 3, 4, 5, 6].map((n) => meeting(n)));
    expect(found.excludedMeetings).toBeUndefined();

    const [plain] = searchService.search({ query: 'sync', entityType: [] });
    expect(plain).not.toHaveProperty('meetings');
  });

  it('gives a moved override its new time, in time order, and leaves out a cancelled one', () => {
    const series = weekly();
    // week 3's after week 4's; week 7's into the range; week 6's out of it
    edit(series.id, 3, { startAt: week(4, 24) });
    edit(series.id, 7, { startAt: week(6, 48) });
    edit(series.id, 6, { startAt: week(9, 5) });
    eventService.deleteOccurrence({ seriesId: series.id, originalStartAt: week(5) }, 'this');
    expect(find()[0].meetings).toEqual([
      meeting(2),
      meeting(4),
      meeting(3, week(4, 24)),
      meeting(7, week(6, 48)),
    ]);
  });

  it('leaves an override that reads differently to its own result, which has no meetings', () => {
    const series = weekly();
    const renamed = edit(series.id, 3, { title: 'sync, quarterly' });
    const results = find();
    const resultOf = (id: EventId) => results.find(({ entity }) => entity.id === id);
    expect(resultOf(series.id)?.meetings).toEqual([2, 4, 5, 6].map((n) => meeting(n)));
    expect(resultOf(renamed.id)).toBeDefined();
    expect(resultOf(renamed.id)).not.toHaveProperty('meetings');
  });

  it('leaves out an override sync removed, as the calendar does', () => {
    const series = weekly();
    const moved = edit(series.id, 3, { startAt: week(3, 2) });
    expect(find()[0].meetings).toContainEqual(meeting(3, week(3, 2)));
    markRemoved(moved.id);
    expect(find()[0].meetings).toEqual([2, 4, 5, 6].map((n) => meeting(n)));
  });

  it("gives an all-day series' meetings by their days", () => {
    weekly({ allDay: true, startDate: toDateString(START), endDate: undefined });
    const [found] = find();
    expect(found.meetings?.[0]).toEqual({
      originalStart: '2026-06-16',
      startAt: fromDateString(parseDateString('2026-06-16')),
    });
  });

  it('expands a series on a hidden calendar too', () => {
    const calendar = new CalendarService(db).list()[0];
    weekly();
    new CalendarService(db).setVisible(calendar.id, false);
    expect(find()[0].meetings).toHaveLength(5);
  });

  it('takes one row of the limit and one of the count for a series, however many it has', () => {
    weekly();
    weekly({ recurrenceRule: 'RRULE:FREQ=DAILY' });
    eventService.createEvent({ title: 'other', startAt: START, endAt: START });
    expect(find({ limit: 2 })).toHaveLength(2);
    expect(searchService.counts('sync').event).toBe(2);
  });

  it('drops the meetings with a note, not counting one in the trash', async () => {
    const series = weekly();
    edit(series.id, 4, { startAt: week(4, 2) });
    await noteOn(series.id, 2);
    await noteOn(series.id, 4);
    const trashed = await noteOn(series.id, 5);
    new ArchiveService(db).archiveNote(trashed.id);

    const [found] = find({ exclude: { linkedFrom: ['note'] } });
    expect(found.meetings).toEqual([3, 5, 6].map((n) => meeting(n)));
    expect(found.excludedMeetings?.inRange).toBe(true);
    // without the exclusion, all of them
    expect(find()[0].meetings).toHaveLength(5);
  });

  it('tells a series whose meetings there are all taken from one with none there', async () => {
    const taken = weekly({ recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=4' });
    await noteOn(taken.id, 2);
    await noteOn(taken.id, 3);
    const ended = weekly({ recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=2' });
    // the last it has, which a picker would fall back to
    await noteOn(ended.id, 1);

    const results = find({ exclude: { linkedFrom: ['note'] } });
    const resultOf = (id: EventId) => results.find(({ entity }) => entity.id === id);
    expect(resultOf(taken.id)).toMatchObject({
      meetings: [],
      excludedMeetings: { inRange: true, originalStarts: [week(2), week(3)] },
    });
    expect(resultOf(ended.id)).toMatchObject({
      meetings: [],
      excludedMeetings: { inRange: false, originalStarts: [week(1)] },
    });
  });
});

describe('SearchService — counts', () => {
  it('counts every match of each type, past any limit search would apply', async () => {
    const created = Array.from({ length: 250 }, (_, i) =>
      taskService.createTask({ title: `Widget ${i}`, dueDate: TOMORROW_DAY }),
    );
    searchService.indexTasks(created);
    searchService.indexProject(
      projectService.createProject({ title: 'Widget', dueDate: TOMORROW_DAY }),
    );
    const note = await noteService.createNote({ title: 'Widget notes' });
    searchService.indexNoteContent(note, 'about the widget');
    searchService.indexTask(taskService.createTask({ title: 'Other', dueDate: TOMORROW_DAY }));

    expect(searchService.counts('widget')).toEqual({ task: 250, note: 1, project: 1, event: 0 });
  });

  it('agrees with what search returns with no limit', () => {
    searchService.indexTask(taskService.createTask({ title: 'Widget a', dueDate: TOMORROW_DAY }));
    searchService.indexEvent(
      eventService.createEvent({ title: 'Widget b', startAt: TOMORROW, endAt: TOMORROW }),
    );
    const results = searchService.search({ query: 'wid', entityType: [] });
    const counts = searchService.counts('wid');
    expect(counts.task + counts.event).toBe(results.length);
    expect(counts).toMatchObject({ task: 1, event: 1 });
  });

  it('counts nothing for a blank query or one with no matches', () => {
    searchService.indexTask(taskService.createTask({ title: 'Widget', dueDate: TOMORROW_DAY }));
    const none = { task: 0, note: 0, project: 0, event: 0 };
    expect(searchService.counts('   ')).toEqual(none);
    expect(searchService.counts('nonexistentterm')).toEqual(none);
  });
});

describe('SearchService — search highlighting', () => {
  it('highlights the matched term found in the body', async () => {
    const task = taskService.createTask({
      title: 'Task with a description',
      description: 'This paragraph mentions gadget somewhere in the middle of it.',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const results = searchService.search({ query: 'gadget', entityType: ['task'] });
    expect(results).toHaveLength(1);
    expect(results[0].body).toContain('<b>gadget</b>');
  });

  it('highlights the matched term found in the title', async () => {
    const task = taskService.createTask({
      title: 'Investigate the gadget recall',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const results = searchService.search({ query: 'gadget', entityType: ['task'] });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Investigate the <b>gadget</b> recall');
  });

  it('highlights every occurrence of the matched term in the title', async () => {
    const project = projectService.createProject({
      title: 'Widget planning for the widget launch',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexProject(project);

    const results = searchService.search({ query: 'widget', entityType: ['project'] });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('<b>Widget</b> planning for the <b>widget</b> launch');
  });

  it('highlights the full matched word in the title for a prefix query', async () => {
    const event = eventService.createEvent({
      title: 'Widget kickoff meeting',
      startAt: TOMORROW,
      endAt: TOMORROW,
    });
    searchService.indexEvent(event);

    // 'Widg' is short enough to be treated as a prefix query (see toFtsQuery)
    const results = searchService.search({ query: 'Widg', entityType: ['event'] });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('<b>Widget</b> kickoff meeting');
  });

  it('highlights the matched term in the title for a note', async () => {
    const note = await noteService.createNote({ title: 'Casserole recipe notes' });
    await searchService.indexNote(note);

    const results = searchService.search({ query: 'casserole', entityType: ['note'] });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('<b>Casserole</b> recipe notes');
  });

  it('truncates a long body into a snippet with an ellipsis around the match', async () => {
    const words = Array.from({ length: 40 }, (_, i) => `filler${i}`);
    words.splice(20, 0, 'gizmo');
    const description = words.join(' ');

    const project = projectService.createProject({
      title: 'Long body project',
      description,
      dueDate: TOMORROW_DAY,
    });
    searchService.indexProject(project);

    const results = searchService.search({ query: 'gizmo', entityType: ['project'] });
    expect(results).toHaveLength(1);
    expect(results[0].body).toContain('<b>gizmo</b>');
    expect(results[0].body).toContain('…');
    expect(results[0].body.length).toBeLessThan(description.length);
  });

  it('highlights the matched term for a note indexed from its file content', async () => {
    const note = await noteService.createNote({ title: 'Recipe' });
    const updated = await noteService.updateNoteContent(
      note.id,
      '# Heading\n\nSome **bold** casserole instructions.',
    );
    await searchService.indexNote(updated);

    const results = searchService.search({ query: 'casserole', entityType: ['note'] });
    expect(results).toHaveLength(1);
    expect(results[0].body).toContain('<b>casserole</b>');
  });
});

describe('SearchService — special characters', () => {
  it('finds and highlights a title containing "++" (e.g. C++)', async () => {
    const task = taskService.createTask({ title: 'Learn C++ properly', dueDate: TOMORROW_DAY });
    searchService.indexTask(task);

    const results = searchService.search({ query: 'C++', entityType: ['task'] });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Learn <b>C++</b> properly');
  });

  it('finds and highlights a title containing "#" (e.g. C#)', async () => {
    const project = projectService.createProject({
      title: 'C# style guide',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexProject(project);

    const results = searchService.search({ query: 'C#', entityType: ['project'] });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('<b>C#</b> style guide');
  });

  it('finds and highlights a body containing an underscored identifier', async () => {
    const task = taskService.createTask({
      title: 'Rename a variable',
      description: 'Rename snake_case to camelCase throughout the module.',
      dueDate: TOMORROW_DAY,
    });
    searchService.indexTask(task);

    const results = searchService.search({ query: 'snake_case', entityType: ['task'] });
    expect(results).toHaveLength(1);
    expect(results[0].body).toContain('<b>snake_case</b>');
  });

  it('does not conflate two different symbol-suffixed terms (C++ vs C#)', async () => {
    const cpp = taskService.createTask({ title: 'Learn C++', dueDate: TOMORROW_DAY });
    const csharp = taskService.createTask({ title: 'Learn C#', dueDate: TOMORROW_DAY });
    searchService.indexTasks([cpp, csharp]);

    const results = searchService.search({ query: 'C++', entityType: ['task'] });
    expect(results).toHaveLength(1);
    expect(results[0].entity.id).toBe(cpp.id);
  });
});
