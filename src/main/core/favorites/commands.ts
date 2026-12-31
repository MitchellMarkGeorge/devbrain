import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import type {
  Event,
  FavoritableEntityType,
  FavoritableId,
  Note,
  Project,
  Task,
} from '@common/types';
import { events } from '@main/db/schema/events';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { eq } from 'drizzle-orm';
import { withEventDetails } from '../events/details';
import { withExternalRef } from '../integrations/refs';
import type { WorkspaceScope } from '../scope';
import { NotFoundError } from '../shared/errors';
import { assertRowNotTrashed } from '../shared/trash';

// Favoriting stamps an entity's `favoritedAt`; unfavoriting clears it. Unlike an archive nothing
// cascades: only the entity named is changed.
//
// `favoritedAt` belongs to DevBrain, never to a provider (sync's writes leave it alone), so a synced
// task, project or event can be favorited like a local one. Favoriting leaves `updatedAt` as it
// was: it is not an edit of the entity, and must not move it in the lists sorted by last update.
//
// Each takes the state wanted, so it is idempotent: favoriting a favorite or unfavoriting what is
// not one changes nothing, and announces nothing. Each throws NotFoundError for an unknown id.
//
// An archived task, project or note keeps its favorite, but is left out of listFavorites until it
// is restored. It opens read-only, so favoriting or unfavoriting it throws AlreadyArchivedError
// (docs/deleting.md, "Writes to items in the trash"); its favorite is kept as it was.

// what a favorite command works with
export type FavoriteWrite = Pick<WorkspaceScope, 'db' | 'changes' | 'now'>;

export function setTaskFavorite(ws: FavoriteWrite, id: TaskId, favorite: boolean): Task {
  const existing = ws.db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) throw new NotFoundError(id);
  assertRowNotTrashed(existing);
  const task = stampFavorite(ws, 'tasks', existing, favorite, (stamp) =>
    ws.db.update(tasks).set(stamp).where(eq(tasks.id, id)).returning().get(),
  );
  return withExternalRef(ws.db, task);
}

export function setProjectFavorite(ws: FavoriteWrite, id: ProjectId, favorite: boolean): Project {
  const existing = ws.db.select().from(projects).where(eq(projects.id, id)).get();
  if (!existing) throw new NotFoundError(id);
  assertRowNotTrashed(existing);
  const project = stampFavorite(ws, 'projects', existing, favorite, (stamp) =>
    ws.db.update(projects).set(stamp).where(eq(projects.id, id)).returning().get(),
  );
  return withExternalRef(ws.db, project);
}

export function setNoteFavorite(ws: FavoriteWrite, id: NoteId, favorite: boolean): Note {
  const existing = ws.db.select().from(notes).where(eq(notes.id, id)).get();
  if (!existing) throw new NotFoundError(id);
  assertRowNotTrashed(existing);
  return stampFavorite(ws, 'notes', existing, favorite, (stamp) =>
    ws.db.update(notes).set(stamp).where(eq(notes.id, id)).returning().get(),
  );
}

export function setEventFavorite(ws: FavoriteWrite, id: EventId, favorite: boolean): Event {
  const existing = ws.db.select().from(events).where(eq(events.id, id)).get();
  if (!existing) throw new NotFoundError(id);
  const event = stampFavorite(ws, 'events', existing, favorite, (stamp) =>
    ws.db.update(events).set(stamp).where(eq(events.id, id)).returning().get(),
  );
  return withEventDetails(ws.db, [event])[0];
}

// the columns a favorite writes
interface FavoriteStamp {
  favoritedAt: Date | null;
  updatedAt: Date;
}

// The part the four share: writes the stamp with `write`, which updates the entity's own table, and
// announces it. Returns the row as it now is, or `existing` when it is already as wanted.
function stampFavorite<Row extends FavoriteStamp & { id: FavoritableId }>(
  { changes, now }: Pick<FavoriteWrite, 'changes' | 'now'>,
  entityType: FavoritableEntityType,
  existing: Row,
  favorite: boolean,
  write: (stamp: FavoriteStamp) => Row,
): Row {
  // already as wanted: keep the first favoritedAt and send nothing
  if ((existing.favoritedAt !== null) === favorite) return existing;

  const row = write({
    favoritedAt: favorite ? now() : null,
    // set to what it was, or its $onUpdate would stamp it with now
    updatedAt: existing.updatedAt,
  });
  const { id, favoritedAt } = row;
  if (favoritedAt === null) {
    changes.emit({ area: 'favorite', type: 'unfavorited', entityType, id });
  } else {
    changes.emit({ area: 'favorite', type: 'favorited', entityType, id, favoritedAt });
  }
  return row;
}
