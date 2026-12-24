import type { ChangedEntity } from '@common/ipc/changes';
import type { AppEvents } from '@common/ipc/app-events';
import type { ArchiveChange } from '@main/core/archive/service';
import type { EventChange } from '@main/core/events/service';
import type { FavoriteChange } from '@main/core/favorites/service';
import type { TaskLinkChange } from '@main/core/sync/detach';
import type { IntegrationChange } from '@main/core/integrations/service';
import type { MentionChange } from '@main/core/mentions/service';
import type { NoteChange } from '@main/core/notes/service';
import type { ProjectChange } from '@main/core/projects/service';
import type { TaskChange } from '@main/core/tasks/service';
import type { SyncProgress } from '@main/core/sync/types';

// Core's changes as the entities the renderer refetches for (ChangedEntity, @common/ipc/changes). A new
// core change type gets its mapping here; ChangeTracker (changes.ts) subscribes it.

// a committed page as the status UI shows it: how far the run has got, not what it wrote
export function syncProgressEvent({
  sourceId,
  phase,
  itemsApplied,
}: SyncProgress): AppEvents['sync.progress'] {
  return { sourceId, phase, itemsApplied };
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
