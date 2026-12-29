import { AsyncLocalStorage } from 'node:async_hooks';
import type { ChangedEntity } from '@common/ipc/changes';
import type { WorkspaceId } from '@common/ids';
import type { AppEventName, AppEvents } from '@common/ipc/app-events';
import type { Change, DevBrain, Workspace } from '@main/core';
import type { ArchiveChange } from '@main/core/archive/service';
import type { EventChange } from '@main/core/events/service';
import type { FavoriteChange } from '@main/core/favorites/service';
import type { TaskLinkChange } from '@main/core/integrations/detach';
import type { IntegrationChange } from '@main/core/integrations/service';
import type { MentionChange } from '@main/core/mentions/service';
import type { NoteChange } from '@main/core/notes/service';
import type { ProjectChange } from '@main/core/projects/service';
import type { TaskChange } from '@main/core/tasks/service';
import type { SyncProgress } from '@main/core/sync/types';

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
 * (docs/ipc/change-propagation-research.md). It listens to every service of the open workspace,
 * following a switch.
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

  /** Follows `devBrain`'s settings and workspaces from now on. Returns the function that stops. */
  watch(devBrain: Pick<DevBrain, 'currentWorkspace' | 'workspaces' | 'settings'>): () => void {
    this.stopWatching?.();
    const current = devBrain.currentWorkspace;
    let stopListeningToWorkspace = current ? this.listenToWorkspace(current) : () => {};
    // which workspace is open, and which is opening, as workspace.changed says
    let open: WorkspaceId | null = current?.info.id ?? null;
    let opening: WorkspaceId | null = null;
    const unsubscribe = devBrain.workspaces.onChange((change) => {
      // the registry changed: the workspace list refetches; for a new, renamed or recoloured
      // workspace, nothing else did
      this.recordChange('workspace');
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
          open = change.workspace.info.id;
          opening = null;
          break;
        case 'openFailed':
          opening = null;
          break;
      }
      // to every window, the one that switched too: this event alone says which workspace is
      // open, and which is opening
      this.sendToWindows('workspace.changed', { id: open, opening });
    });
    // the app's settings, from Settings or the menu
    const unsubscribeSettings = devBrain.settings.onChange(() => this.recordChange('settings'));
    this.stopWatching = () => {
      unsubscribe();
      unsubscribeSettings();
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

  // listens to every service of `workspace` that changes rows; returns the function that stops
  private listenToWorkspace(workspace: Workspace): () => void {
    const { sync } = workspace;
    const unsubscribes = [
      workspace.tasks.onChange((change) => this.recordChange(...entitiesOfTaskChange(change))),
      workspace.projects.onChange((change) =>
        this.recordChange(...entitiesOfProjectChange(change)),
      ),
      workspace.notes.onChange((change) => this.recordChange(...entitiesOfNoteChange(change))),
      workspace.events.onChange((change) => this.recordChange(...entitiesOfEventChange(change))),
      // the areas that are functions send their changes on the scope
      workspace.scope.changes.add((change) => this.recordChange(...entitiesOfChange(change))),
      workspace.timeBlocks.onChange(() => this.recordChange('timeBlock')),
      workspace.archive.onChange((change) => this.recordChange(...entitiesOfArchiveChange(change))),
      workspace.favorites.onChange((change) => this.recordChange(entityOfFavoriteChange(change))),
      workspace.recents.onChange(() => this.recordChange('recent')),
      workspace.mentions.onChange((change) =>
        this.recordChange(...entitiesOfMentionChange(change)),
      ),
      workspace.detach.onChange((change) => this.recordChange(...entitiesOfTaskLinkChange(change))),
      workspace.integrations.onChange((change) => {
        this.recordChange(...entitiesOfIntegrationChange(change));
        this.sendIntegrationStatus(change);
      }),
      // each committed page, with what it wrote
      sync.onProgress((progress) => {
        this.recordChange(...progress.summary.changed);
        this.sendToWindows('sync.progress', syncProgressEvent(progress));
      }),
      // a source's run started: its status now says it is running
      sync.onRunStarted(({ sourceId }) => {
        this.recordChange('externalSource');
        this.sendToWindows('sources.changed', { sourceId });
      }),
      // how a source's run ended: its last sync, error and retry time
      sync.onStatus(({ sourceId }) => {
        this.recordChange('externalSource');
        this.sendToWindows('sources.changed', { sourceId });
      }),
    ];
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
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
}

// a committed page as the status UI shows it: how far the run has got, not what it wrote
export function syncProgressEvent({
  sourceId,
  phase,
  itemsApplied,
}: SyncProgress): AppEvents['sync.progress'] {
  return { sourceId, phase, itemsApplied };
}

// what a change on a workspace's scope changed, by the area it came from
export function entitiesOfChange(change: Change): ChangedEntity[] {
  switch (change.area) {
    case 'calendar':
      return ['calendar'];
  }
}

// A delete also changes the rows that pointed at what it removed: a deleted task's notes lose their
// link, a deleted project's tasks and notes their project, a deleted note's tasks their link (or
// their task note).
export function entitiesOfTaskChange(change: TaskChange): ChangedEntity[] {
  // a conversion made a project and may have moved the task's note to it
  if (change.type === 'converted')
    return change.note ? ['task', 'project', 'note'] : ['task', 'project'];
  if (change.type !== 'deleted' || change.unlinkedNoteIds.length === 0) return ['task'];
  return ['task', 'note'];
}

// Links an event write moved or cleared are the notes' and tasks': their services announce them
// too (Workspace), and the event rows of the write come in its other changes.
export function entitiesOfEventChange(change: EventChange): ChangedEntity[] {
  if (change.type !== 'links_changed') return ['event'];
  const entities: ChangedEntity[] = [];
  if (change.noteIds.length > 0) entities.push('note');
  if (change.taskIds.length > 0) entities.push('task');
  return entities;
}

export function entitiesOfProjectChange(change: ProjectChange): ChangedEntity[] {
  const entities: ChangedEntity[] = ['project'];
  if (change.type !== 'deleted') return entities;
  if (change.unfiledTaskIds.length > 0) entities.push('task');
  if (change.unfiledNoteIds.length > 0) entities.push('note');
  return entities;
}

export function entitiesOfNoteChange(change: NoteChange): ChangedEntity[] {
  if (change.type !== 'deleted') return ['note'];
  // a task note's task, or the tasks made from the note
  const tasksChanged = change.linkedTaskId !== null || change.unlinkedTaskIds.length > 0;
  return tasksChanged ? ['note', 'task'] : ['note'];
}

// an emptied trash also changes the rows left that lost a link to what it deleted
export function entitiesOfArchiveChange(change: ArchiveChange): ChangedEntity[] {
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

// what links to the targets changed; their rows themselves didn't
export function entitiesOfMentionChange(change: MentionChange): ChangedEntity[] {
  return change.targetIds.length > 0 ? ['mention'] : [];
}

const FAVORITE_ENTITIES = {
  tasks: 'task',
  projects: 'project',
  notes: 'note',
  events: 'event',
} as const satisfies Record<FavoriteChange['entityType'], ChangedEntity>;

export function entityOfFavoriteChange(change: FavoriteChange): ChangedEntity {
  return FAVORITE_ENTITIES[change.entityType];
}

export function entitiesOfTaskLinkChange(change: TaskLinkChange): ChangedEntity[] {
  // only the offer to reattach them changed, which reads the tasks' links
  if (change.type === 'kept_local') return ['task'];
  return ['task', ...change.changed];
}

export function entitiesOfIntegrationChange(change: IntegrationChange): ChangedEntity[] {
  const entities: ChangedEntity[] = ['integration', 'externalSource'];
  if (change.type === 'disconnected') entities.push(...change.changed);
  return entities;
}
