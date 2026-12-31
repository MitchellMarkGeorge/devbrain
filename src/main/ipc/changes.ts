import { AsyncLocalStorage } from 'node:async_hooks';
import type { ChangedEntity } from '@common/ipc/changes';
import type { WorkspaceId } from '@common/ids';
import type { AppEventName, AppEvents } from '@common/ipc/app-events';
import type { AppChange, AppScope, Change, OpenWorkspace } from '@main/core';
import type { ArchiveChange } from '@main/core/archive';
import type { FavoriteChange } from '@main/core/favorites';
import type { IntegrationChange } from '@main/core/integrations';
import type { ProjectChange } from '@main/core/projects';
import type { TaskChange } from '@main/core/tasks';
import type { SyncChange, SyncProgress } from '@main/core/sync';
import { currentWorkspace, type WorkspaceChange } from '@main/core/workspace';

// Sends an event to the app's windows, skipping `skipWindow` when given: the window a mutation came
// from, which has these changes in its response already. The tracker never sees a window:
// src/main/index.ts sends through webContents.
export type SendToWindows = <K extends AppEventName>(
  name: K,
  payload: AppEvents[K],
  skipWindow?: unknown,
) => void;

// An IPC mutation the tracker is running, found through the async context of the code that runs it.
interface RunningMutation {
  // set once it has answered: what it left running (a sync run after a connect) changes rows in
  // the background from then on
  answered: boolean;
  addEntities(entities: ChangedEntity[]): void;
}

/**
 * Turns what core's services change into the entities the renderer refetches for
 * (docs/ipc/change-propagation-research.md). It listens to the open workspace's changes, following a
 * switch.
 *
 * - A change made while an IPC mutation runs goes in that mutation's `changed`, so the renderer
 *   refetches before the mutation settles. Once it has answered, the other windows get the same
 *   entities as a `db.changes` event.
 * - A change made outside any mutation (sync, work a mutation left running) is a background
 *   change. The entities of every background change in one turn of the event loop go out
 *   together as one `db.changes`, so the several events of one write (a sync page that writes
 *   tasks and projects) refetch once.
 * - For a status UI, it also sends what integrations and sync report as deltas, at once and to
 *   every window: `sync.progress` per committed page, `integrations.changed` per integration
 *   change, and `sources.changed` when a source is switched on or off or a run records how it
 *   ended. Ids and status only, never credentials.
 */
export class ChangeTracker {
  private readonly runningMutation = new AsyncLocalStorage<RunningMutation>();
  // The entities changed in the background during this turn of the event loop, batched to go out
  // together as one `db.changes` at its end.
  private readonly backgroundBatch = new Set<ChangedEntity>();
  // the batch's send, scheduled by the first background change of the turn
  private scheduledBatchSend: NodeJS.Immediate | null = null;
  private stopWatching: (() => void) | null = null;

  constructor(private readonly sendToWindows: SendToWindows) {}

  /** Follows the app's settings and workspaces from now on. Returns the function that stops. */
  watch(app: Pick<AppScope, 'open' | 'changes'>): () => void {
    this.stopWatching?.();
    const current = currentWorkspace(app);
    let stopListeningToWorkspace = current ? this.listenToWorkspace(current) : () => {};
    // which workspace is open, and which is opening, as workspace.changed says
    let open: WorkspaceId | null = current?.scope.info.id ?? null;
    let opening: WorkspaceId | null = null;
    const followWorkspace = (change: WorkspaceChange) => {
      switch (change.type) {
        case 'created':
        case 'updated':
        case 'imported':
          return;
        case 'opening':
          opening = change.workspaceId;
          break;
        case 'closed':
          stopListeningToWorkspace();
          stopListeningToWorkspace = () => {};
          open = null;
          break;
        case 'opened':
          stopListeningToWorkspace();
          stopListeningToWorkspace = this.listenToWorkspace(change.workspace);
          open = change.workspace.scope.info.id;
          opening = null;
          break;
        case 'openFailed':
          opening = null;
          break;
      }
      // to every window, the one that switched too: this event alone says which workspace is
      // open, and which is opening
      this.sendToWindows('workspace.changed', { id: open, opening });
    };
    // the workspaces, and the settings, from Settings or the menu
    const unsubscribe = app.changes.add((change) => {
      this.recordChange(...entitiesOfAppChange(change));
      if (change.area === 'workspace') followWorkspace(change);
    });
    this.stopWatching = () => {
      unsubscribe();
      stopListeningToWorkspace();
      this.stopWatching = null;
    };
    return this.stopWatching;
  }

  /**
   * Follows the app's update service from now on: each change of its state refetches what reads
   * it (`updates.state`). Returns the function that stops.
   */
  watchUpdates(updates: { onChange(listener: () => void): () => void }): () => void {
    return updates.onChange(() => this.recordChange('update'));
  }

  /**
   * Runs one IPC mutation from `window`, giving `onChange` the entities core changes while it runs.
   * Once it has settled, the other windows get those entities as a `db.changes` event.
   */
  async trackMutation<T>(
    window: unknown,
    onChange: (entities: ChangedEntity[]) => void,
    run: () => Promise<T>,
  ): Promise<T> {
    const changedEntities = new Set<ChangedEntity>();
    const mutation: RunningMutation = {
      answered: false,
      addEntities: (entities) => {
        entities.forEach((entity) => changedEntities.add(entity));
        onChange(entities);
      },
    };
    try {
      return await this.runningMutation.run(mutation, run);
    } finally {
      mutation.answered = true;
      if (changedEntities.size > 0) {
        this.sendToWindows('db.changes', { entities: [...changedEntities] }, window);
      }
    }
  }

  // to the running mutation's response, or to this turn's background batch
  private recordChange(...entities: ChangedEntity[]): void {
    if (entities.length === 0) return;
    const mutation = this.currentMutation();
    if (mutation) {
      mutation.addEntities(entities);
      return;
    }
    entities.forEach((entity) => this.backgroundBatch.add(entity));
    this.scheduledBatchSend ??= setImmediate(() => this.sendBackgroundBatch());
  }

  // sends the turn's batch as one `db.changes`, and starts the next batch empty
  private sendBackgroundBatch(): void {
    this.scheduledBatchSend = null;
    if (this.backgroundBatch.size === 0) return;
    const entities = [...this.backgroundBatch];
    this.backgroundBatch.clear();
    this.sendToWindows('db.changes', { entities });
  }

  // the mutation the calling code runs for, until it has answered
  private currentMutation(): RunningMutation | undefined {
    const mutation = this.runningMutation.getStore();
    return mutation && !mutation.answered ? mutation : undefined;
  }

  // listens to what changes rows of `workspace`, all of it on its scope's stream; returns the
  // function that stops
  private listenToWorkspace(workspace: OpenWorkspace): () => void {
    return workspace.scope.changes.add((change) => {
      this.recordChange(...entitiesOfChange(change));
      if (change.area === 'integration') this.sendIntegrationStatus(change);
      if (change.area === 'sync') this.sendSyncStatus(change);
    });
  }

  // The status deltas, for a status UI: sent at once to every window, the one whose mutation
  // caused them too, beside the entities the change maps to. A source switched on or off is also a
  // change of its own row.
  private sendIntegrationStatus(change: IntegrationChange): void {
    const { integrationId, type } = change;
    this.sendToWindows('integrations.changed', { integrationId, type });
    if (change.type === 'source_changed') {
      this.sendToWindows('sources.changed', { sourceId: change.sourceId });
    }
  }

  // a run's status deltas, sent as sendIntegrationStatus does: how far it has got after each page it
  // committed, and that its source changed: it is running once a run started, and has another last
  // sync, error or retry time once it ended
  private sendSyncStatus(change: SyncChange): void {
    if (change.type === 'progress') {
      this.sendToWindows('sync.progress', syncProgressEvent(change));
    } else {
      this.sendToWindows('sources.changed', { sourceId: change.sourceId });
    }
  }
}

// a committed page as the status UI shows it: how far the run has got, not what it wrote
export function syncProgressEvent({
  sourceId,
  phase,
  itemsApplied,
}: SyncProgress): AppEvents['sync.progress'] {
  return { sourceId, phase, itemsApplied };
}

// what a change on the app's scope changed, by the area it came from
export function entitiesOfAppChange(change: AppChange): ChangedEntity[] {
  switch (change.area) {
    case 'settings':
      return ['settings'];
    case 'workspace':
      // the registry changed: the workspace list refetches; for a new, renamed or recoloured
      // workspace, nothing else did
      return ['workspace'];
  }
}

// what a change on a workspace's scope changed, by the area it came from
export function entitiesOfChange(change: Change): ChangedEntity[] {
  switch (change.area) {
    case 'archive':
      return entitiesOfArchiveChange(change);
    case 'calendar':
      return ['calendar'];
    case 'event': {
      if (change.type !== 'links_changed') return ['event'];
      // the links an event write moved or cleared are the notes' and tasks'; the event rows of the
      // write come in its other changes
      const entities: ChangedEntity[] = [];
      if (change.noteIds.length > 0) entities.push('note');
      if (change.taskIds.length > 0) entities.push('task');
      return entities;
    }
    case 'favorite':
      return [FAVORITE_ENTITIES[change.entityType]];
    case 'integration':
      // a disconnect also deletes or detaches the items it mirrored
      return change.type === 'disconnected'
        ? ['integration', 'externalSource', ...change.changed]
        : ['integration', 'externalSource'];
    case 'mention':
      // what links to the targets changed; their rows themselves didn't
      return change.targetIds.length > 0 ? ['mention'] : [];
    case 'note': {
      if (change.type !== 'deleted') return ['note'];
      // a task note's task, or the tasks made from the note
      const tasksChanged = change.linkedTaskId !== null || change.unlinkedTaskIds.length > 0;
      return tasksChanged ? ['note', 'task'] : ['note'];
    }
    case 'project':
      return entitiesOfProjectChange(change);
    case 'recent':
      return ['recent'];
    case 'reminder':
      // what is about to start, for main to show; it changes no rows
      return [];
    case 'sync':
      // a page's own rows, or the source's: that it is running, or how its last run went
      return change.type === 'progress' ? change.summary.changed : ['externalSource'];
    case 'task':
      return entitiesOfTaskChange(change);
    case 'taskLink':
      // keeping copies local changes only the offer to reattach them, which reads the tasks' links
      return change.type === 'kept_local' ? ['task'] : ['task', ...change.changed];
    case 'timeBlock':
      return ['timeBlock'];
  }
}

// A delete also changes the rows that pointed at what it removed: a deleted task's notes lose their
// link, a deleted project's tasks and notes their project, a deleted note's tasks their link (or
// their task note).
function entitiesOfTaskChange(change: TaskChange): ChangedEntity[] {
  // a conversion made a project and may have moved the task's note to it
  if (change.type === 'converted')
    return change.note ? ['task', 'project', 'note'] : ['task', 'project'];
  if (change.type !== 'deleted' || change.unlinkedNoteIds.length === 0) return ['task'];
  return ['task', 'note'];
}

function entitiesOfProjectChange(change: ProjectChange): ChangedEntity[] {
  const entities: ChangedEntity[] = ['project'];
  if (change.type !== 'deleted') return entities;
  if (change.unfiledTaskIds.length > 0) entities.push('task');
  if (change.unfiledNoteIds.length > 0) entities.push('note');
  return entities;
}

// an emptied trash also changes the rows left that lost a link to what it deleted
function entitiesOfArchiveChange(change: ArchiveChange): ChangedEntity[] {
  const { taskIds, projectIds, noteIds } = change;
  const tasksChanged =
    taskIds.length > 0 || (change.type === 'emptied' && change.unlinkedTaskIds.length > 0);
  const notesChanged =
    noteIds.length > 0 || (change.type === 'emptied' && change.unlinkedNoteIds.length > 0);
  const entities: ChangedEntity[] = [];
  if (tasksChanged) entities.push('task');
  if (projectIds.length > 0) entities.push('project');
  if (notesChanged) entities.push('note');
  return entities;
}

// the kind of row a favorite is a column of
const FAVORITE_ENTITIES = {
  tasks: 'task',
  projects: 'project',
  notes: 'note',
  events: 'event',
} as const satisfies Record<FavoriteChange['entityType'], ChangedEntity>;
