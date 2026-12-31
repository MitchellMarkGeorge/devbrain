import { defaultWorkspaceSettings } from '@common/types';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NoteId, TaskId, WorkspaceId } from '@common/ids';
import {
  AuthType,
  LinkState,
  Provider,
  SourceType,
  type MentionTargetId,
  type WorkspaceInfo,
} from '@common/types';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { mentions } from '@main/db/schema/mentions';
import { notes as notesTable } from '@main/db/schema/notes';
import { projects as projectsTable } from '@main/db/schema/projects';
import { createEvent, updateEvent } from '../../events';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { eq } from 'drizzle-orm';
import { archiveNote, archiveTask, emptyTrash, restoreNote } from '../../archive';
import { isSearchBuilt } from '../../search';
import { connectNewWorkspace, startIndexes } from '../../workspace/connection';
import type { OpenWorkspace } from '../../scope';
import { holdNoteReads, testAppScope, WORKSPACE_OPTIONS } from '../utils';
import {
  countMentions,
  indexMentions,
  isMentionsBuilt,
  listMentions,
  rebuildMentions,
  type MentionChange,
} from '../../mentions';
import { createTask, deleteTask, updateTask } from '../../tasks';
import { createProject } from '../../projects';
import { createNote, deleteNote, updateNote, updateNoteContent } from '../../notes';

let tmpDir: string;
let workspace: OpenWorkspace;
let changes: MentionChange[];

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-mentions-'));
  const info: WorkspaceInfo = {
    id: 'wsp_mentions' as WorkspaceId,
    name: 'Mentions',
    color: '#000000',
    path: tmpDir,
    createdAt: Date.now(),
    lastOpenedAt: null,
    lastPage: null,
    settings: defaultWorkspaceSettings(),
  };
  workspace = await connectNewWorkspace(testAppScope(), WORKSPACE_OPTIONS, info);
  changes = [];
  workspace.scope.changes.add((change) => {
    if (change.area !== 'mention') return;
    changes.push({ type: change.type, targetIds: change.targetIds });
  });
});

afterEach(async () => {
  await workspace.close();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const link = (type: string, id: string, label = 'it') => `[${label}](devbrain://${type}/${id})`;

// the ids of what mentions `id`, as listed
const mentionsOf = (id: MentionTargetId) =>
  listMentions(workspace.scope, id).map((m) => m.source.id);

describe('mentions', () => {
  it('indexes a note as it is created and saved', async () => {
    const target = createTask(workspace.scope, { title: 'PKCE' });
    const note = await createNote(workspace.scope, {
      title: 'ADR',
      content: `Carried out by ${link('task', target.id)} soon`,
    });
    expect(mentionsOf(target.id)).toEqual([note.id]);
    expect(changes).toEqual([{ type: 'changed', targetIds: [target.id] }]);

    await updateNoteContent(workspace.scope, note.id, 'No links now');
    expect(mentionsOf(target.id)).toEqual([]);
  });

  it('describes the source as its row shows it, most recently changed first', async () => {
    const target = await createNote(workspace.scope, { title: 'ADR' });
    const task = createTask(workspace.scope, {
      title: 'PKCE',
      description: `Follow ${link('note', target.id)}`,
    });
    const project = createProject(workspace.scope, {
      title: 'Auth',
      description: `See ${link('note', target.id)}`,
    });
    const event = createEvent(workspace.scope, {
      title: 'Review',
      startAt: new Date(Date.now() + 3_600_000),
      endAt: new Date(Date.now() + 7_200_000),
    });
    const eventNote = await createNote(workspace.scope, {
      title: 'Review notes',
      linkedEventId: event.id,
      content: `Sign off ${link('note', target.id)} twice ${link('note', target.id)}`,
    });

    // a new row's updatedAt is stamped to the second, so the order is set here
    stampUpdatedAt(tasksTable, task.id, 1_000);
    stampUpdatedAt(projectsTable, project.id, 2_000);
    stampUpdatedAt(notesTable, eventNote.id, 3_000);

    const list = listMentions(workspace.scope, target.id);
    expect(list.map((m) => m.source)).toEqual([
      {
        type: 'note',
        id: eventNote.id,
        title: 'Review notes',
        linkedEventId: event.id,
        linkedEventOriginalStart: event.startAt,
      },
      { type: 'project', id: project.id, title: 'Auth', color: project.color },
      { type: 'task', id: task.id, title: 'PKCE', status: task.status },
    ]);
    expect(countMentions(workspace.scope, target.id)).toBe(3);
  });

  it('re-indexes a description on update, and announces only what changed', () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const task = createTask(workspace.scope, { title: 'Source' });
    changes = [];

    updateTask(workspace.scope, task.id, { description: `Blocked on ${link('task', target.id)}` });
    expect(mentionsOf(target.id)).toEqual([task.id]);
    expect(changes).toEqual([{ type: 'changed', targetIds: [target.id] }]);

    // a change that leaves the description's links as they were announces nothing
    updateTask(workspace.scope, task.id, { title: 'Renamed' });
    expect(changes).toHaveLength(1);
  });

  it("leaves out an item's links to itself", () => {
    const task = createTask(workspace.scope, { title: 'Self' });
    updateTask(workspace.scope, task.id, { description: link('task', task.id) });
    expect(listMentions(workspace.scope, task.id)).toEqual([]);
  });

  it("indexes an event's description, and shows the event as its row does", () => {
    const target = createTask(workspace.scope, { title: 'PKCE' });
    const event = createEvent(workspace.scope, {
      title: 'Review',
      startAt: new Date('2026-06-22T13:00:00Z'),
      endAt: new Date('2026-06-22T14:00:00Z'),
      description: `Walk through ${link('task', target.id)}`,
    });
    expect(listMentions(workspace.scope, target.id)).toEqual([
      expect.objectContaining({
        source: {
          type: 'event',
          id: event.id,
          title: 'Review',
          startAt: event.startAt,
          color: '#10b981',
          originalStart: null,
          cancelled: false,
        },
      }),
    ]);

    updateEvent(workspace.scope, event.id, { description: 'Nothing to see' });
    expect(listMentions(workspace.scope, target.id)).toEqual([]);
  });

  it('ignores the text of a synced item, on save and on rebuild, but not a detached one', async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const synced = createTask(workspace.scope, {
      title: 'ENG-1',
      description: link('task', target.id),
    });
    const detached = createTask(workspace.scope, {
      title: 'ENG-2',
      description: link('task', target.id),
    });
    linkTask(synced.id, LinkState.SYNCED);
    linkTask(detached.id, LinkState.DETACHED);

    // what the workspace does when an item's text may have changed
    indexMentions(workspace.scope, synced.id, synced.description);
    indexMentions(workspace.scope, detached.id, detached.description);
    expect(mentionsOf(target.id)).toEqual([detached.id]);

    clearIndex();
    await rebuildMentions(workspace.scope);
    expect(mentionsOf(target.id)).toEqual([detached.id]);
  });

  it('hides a trashed source until it is restored, without re-indexing', async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const note = await createNote(workspace.scope, { content: link('task', target.id) });

    archiveNote(workspace.scope, note.id);
    expect(mentionsOf(target.id)).toEqual([]);
    restoreNote(workspace.scope, note.id);
    expect(mentionsOf(target.id)).toEqual([note.id]);
  });

  it("drops a deleted item's rows, as source and as target", async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const note = await createNote(workspace.scope, { content: link('task', target.id) });
    const source = createTask(workspace.scope, {
      title: 'Source',
      description: link('note', note.id),
    });

    archiveNote(workspace.scope, note.id);
    await deleteNote(workspace.scope, note.id);
    expect(mentionsOf(target.id)).toEqual([]);
    expect(rowsOf(source.id)).toEqual([]);

    const other = createTask(workspace.scope, {
      title: 'Other',
      description: link('task', target.id),
    });
    archiveTask(workspace.scope, other.id);
    changes = [];
    deleteTask(workspace.scope, other.id);
    expect(mentionsOf(target.id)).toEqual([]);
    expect(changes).toEqual([{ type: 'changed', targetIds: [target.id] }]);
  });

  it('drops the rows of what emptying the trash deletes', async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const source = createTask(workspace.scope, {
      title: 'Source',
      description: link('task', target.id),
    });
    archiveTask(workspace.scope, source.id);
    await emptyTrash(workspace.scope);
    expect(rowsOf(source.id)).toEqual([]);
  });

  it('rebuilds from descriptions and note files, keeping what a save indexed meanwhile', async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const task = createTask(workspace.scope, { title: 'T', description: link('task', target.id) });
    const note = await createNote(workspace.scope, { content: link('task', target.id) });
    const trashed = await createNote(workspace.scope, { content: link('task', target.id) });
    archiveNote(workspace.scope, trashed.id);
    clearIndex();

    const other = createTask(workspace.scope, { title: 'Other' });
    const files = holdNoteReads();
    const rebuilt = rebuildMentions(workspace.scope);
    // saved while the files are read: the rebuild must keep this, not the file it read
    await updateNoteContent(workspace.scope, note.id, `Now ${link('task', other.id)}`);
    files.release();
    expect(await rebuilt).toBe(3);

    expect(mentionsOf(target.id)).toEqual([task.id]);
    expect(mentionsOf(other.id)).toEqual([note.id]);
    // the trashed note was indexed too, so restoring it shows it at once
    restoreNote(workspace.scope, trashed.id);
    expect(countMentions(workspace.scope, target.id)).toBe(2);
  });

  it('keeps the links of a note moved to a project while the first build reads its file', async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const project = createProject(workspace.scope, { title: 'Apollo' });
    const note = await createNote(workspace.scope, { content: link('task', target.id) });
    clearIndex();

    // the row changes and its content doesn't: what was read of it still stands
    const files = holdNoteReads();
    const rebuilt = rebuildMentions(workspace.scope);
    updateNote(workspace.scope, note.id, { projectId: project.id });
    files.release();
    await rebuilt;

    expect(mentionsOf(target.id)).toEqual([note.id]);
  });

  it('keeps out a save that took every link out while the files were read', async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const note = await createNote(workspace.scope, { content: link('task', target.id) });

    const files = holdNoteReads();
    const rebuilt = rebuildMentions(workspace.scope);
    await updateNoteContent(workspace.scope, note.id, 'No links');
    files.release();
    await rebuilt;

    expect(mentionsOf(target.id)).toEqual([]);
  });

  it("doesn't bring back a note deleted while its file is read", async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const note = await createNote(workspace.scope, { content: link('task', target.id) });
    archiveNote(workspace.scope, note.id);

    const files = holdNoteReads();
    const rebuilt = rebuildMentions(workspace.scope);
    await deleteNote(workspace.scope, note.id);
    files.release();

    expect(await rebuilt).toBe(0);
  });

  it('runs one rebuild at a time: a second caller gets the one running', async () => {
    const first = rebuildMentions(workspace.scope);
    expect(rebuildMentions(workspace.scope)).toBe(first);
    await first;
  });

  it('builds the index once, when the workspace starts and it never was', async () => {
    const target = createTask(workspace.scope, { title: 'Target' });
    const note = await createNote(workspace.scope, { content: link('task', target.id) });
    clearIndex();
    expect(isMentionsBuilt(workspace.scope.db)).toBe(false);

    startIndexes(workspace.scope);
    await vi.waitFor(() => expect(isMentionsBuilt(workspace.scope.db)).toBe(true));
    expect(mentionsOf(target.id)).toEqual([note.id]);

    // built: a later start reads nothing, even with no mentions left at all
    clearIndex();
    await vi.waitFor(() => expect(isSearchBuilt(workspace.scope.db)).toBe(true));
    const job = vi.spyOn(workspace.scope.jobs, 'shared');
    startIndexes(workspace.scope);
    expect(job).not.toHaveBeenCalled();
    expect(mentionsOf(target.id)).toEqual([]);
  });
});

function stampUpdatedAt(
  table: typeof tasksTable | typeof projectsTable | typeof notesTable,
  id: string,
  ms: number,
) {
  dbOf(workspace)
    .update(table)
    .set({ updatedAt: new Date(ms) })
    .where(eq(table.id, id as never))
    .run();
}

// drops every mention row; whether the index was built (index_builds) is left as it is
let linkCount = 0;

// links the task to a Linear issue in `state`, as sync or a detach leaves it
function linkTask(taskId: TaskId, state: LinkState) {
  const db = dbOf(workspace);
  const integrationId = db
    .insert(integrations)
    .values({
      provider: Provider.LINEAR,
      authType: AuthType.API_KEY,
      accountId: `org:user${++linkCount}`,
      accountLabel: 'Acme',
      credentials: Buffer.from('ciphertext'),
    })
    .returning()
    .get().id;
  const source = db
    .insert(externalSources)
    .values({ integrationId, sourceType: SourceType.TASKS })
    .returning()
    .get();
  const at = new Date('2026-10-01T12:00:00Z');
  db.insert(externalLinks)
    .values({
      sourceId: source.id,
      provider: Provider.LINEAR,
      externalId: `item-${linkCount}`,
      externalKey: `ENG-${linkCount}`,
      externalUrl: `https://linear.app/acme/issue/ENG-${linkCount}`,
      externalUpdatedAt: at,
      lastSyncedAt: at,
      state,
      taskId,
    })
    .run();
}

function clearIndex() {
  dbOf(workspace).delete(mentions).run();
}

function rowsOf(sourceId: TaskId | NoteId) {
  return dbOf(workspace)
    .select()
    .from(mentions)
    .all()
    .filter((row) => row.mentionedInId === sourceId);
}

// the workspace's database, for checking and clearing the index directly
function dbOf(ws: OpenWorkspace) {
  return ws.scope.db as import('drizzle-orm/better-sqlite3').BetterSQLite3Database;
}
