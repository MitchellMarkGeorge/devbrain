import type { EventId } from '@common/ids';
import type { Event, Note, Project, Task } from '@common/types';
import { stripMarkdown } from '../shared/markdown';
import type { IndexEntity } from './types';

// what each entity type puts in the index; tables' rows and the services' types both fit
export function taskEntity(
  task: Pick<Task, 'id' | 'title' | 'description'>,
  key: string,
): IndexEntity {
  return {
    title: task.title,
    body: task.description ?? '',
    key,
    entityId: task.id,
    entityType: 'task',
  };
}

export function projectEntity(project: Pick<Project, 'id' | 'title' | 'description'>): IndexEntity {
  return {
    title: project.title,
    body: project.description ?? '',
    key: '',
    entityId: project.id,
    entityType: 'project',
  };
}

export function eventEntity(event: Pick<Event, 'id' | 'title' | 'description'>): IndexEntity {
  return {
    title: event.title,
    body: event.description ?? '',
    key: '',
    entityId: event.id,
    entityType: 'event',
  };
}

// `content` is the note's markdown: the index holds its text, without the formatting
export function noteEntity(note: Pick<Note, 'id' | 'title'>, content: string): IndexEntity {
  return {
    title: note.title,
    body: stripMarkdown(content.trim()),
    key: '',
    entityId: note.id,
    entityType: 'note',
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
export function sameText(a: EventText, b: EventText): boolean {
  return a.title === b.title && (a.description ?? '') === (b.description ?? '');
}
