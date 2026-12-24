import type { EventId, NoteId } from '@common/ids';
import { type Event, type Note, type Project, type Task } from '@common/types';
import type { IndexEntity } from './types';
import { sql, SQL } from 'drizzle-orm';

// Tasks, projects, events and notes as the rows the search index stores.

export function insertQuery(entities: IndexEntity[]): SQL {
  const valueRows = sql.join(
    entities.map(
      ({ title, body, key, entityId, entityType }) =>
        sql`(${title}, ${body}, ${key}, ${entityId}, ${entityType})`,
    ),
    sql.raw(', '),
  );
  return sql`INSERT INTO search_index (title, body, key, entity_id, entity_type) VALUES ${valueRows}`;
}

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

// a note read by withNoteFiles: its title as it is now, its body from its file
export function noteEntity(
  note: Pick<Note, 'id' | 'title'>,
  bodies: Map<NoteId, string>,
): IndexEntity {
  return {
    title: note.title,
    body: bodies.get(note.id)!,
    key: '',
    entityId: note.id,
    entityType: 'note',
  };
}
