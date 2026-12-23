import { TaskStatus } from '@common/types';
import { EditorEntityPill } from './EntityPillView';
import type { EditorEntity, EditorHost, EntityLinkPillProps } from './types';

/**
 * A stand-in workspace for the editor in Storybook: these entities, searched by title by "@",
 * drawn by their pills, and added to by Turn into task and the "@" menu's Create note. Every story's EditorHostProvider holds it
 * (.storybook/preview.tsx), so a component that shows an editor (a create dialog's description)
 * acts as in the app; a click on a pill or a link opens nothing.
 */

export const STORY_ENTITIES: EditorEntity[] = [
  {
    type: 'task',
    id: 'tsk_1',
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
  },
  {
    type: 'task',
    id: 'tsk_2',
    title: 'Write PKCE migration guide',
    status: TaskStatus.NOT_STARTED,
  },
  { type: 'task', id: 'tsk_3', title: 'Rotate the signing keys', status: TaskStatus.COMPLETED },
  { type: 'project', id: 'prj_1', title: 'Auth rewrite', color: '#3b82f6' },
  { type: 'note', id: 'nte_1', title: 'Auth0 call notes' },
  { type: 'event', id: 'evt_1', title: 'Security review', color: '#ec4899' },
];

// a plain lookup in place of the app's React Query: an id it doesn't hold is gone
export function StoryEntityPill(props: EntityLinkPillProps) {
  const entity = STORY_ENTITIES.find((entry) => entry.type === props.type && entry.id === props.id);
  return <EditorEntityPill {...props} entity={entity ?? null} />;
}

export const storyEditorHost: EditorHost = {
  async searchEntities(query, types) {
    const q = query.toLowerCase();
    return STORY_ENTITIES.filter(
      (entity) =>
        (types as string[]).includes(entity.type) && entity.title.toLowerCase().includes(q),
    );
  },
  // the "@" menu's Create note: a note held only by the story, so its pill finds it
  async createNote(title) {
    const note: EditorEntity = { type: 'note', id: `nte_story${STORY_ENTITIES.length}`, title };
    STORY_ENTITIES.push(note);
    return note;
  },
  // Turn into task: a task held only by the story, so its pill finds it
  async createTask(title) {
    const task: EditorEntity = {
      type: 'task',
      id: `tsk_story${STORY_ENTITIES.length}`,
      title,
      status: TaskStatus.NOT_STARTED,
    };
    STORY_ENTITIES.push(task);
    return task;
  },
};
