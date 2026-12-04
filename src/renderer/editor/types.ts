import type { ComponentType } from 'react';
import type { TaskStatus, OriginalStart } from '@common/types';
import type { Swatch } from '@renderer/components';

// What the editor gets from the app. The editor never imports IPC, React Query or the router: a
// page renders WorkspaceRichTextEditor (src/renderer/shared/components), which passes the app's;
// Storybook and tests pass their own.

export type EditorEntityType = 'task' | 'project' | 'note' | 'event';

// what "@" can mention, as the design system's MentionMenu shows it (a project link written in a
// note still shows as a pill)
export type MentionType = 'task' | 'note' | 'event';

export const MENTION_TYPES: readonly MentionType[] = ['task', 'note', 'event'];

export const EDITOR_ENTITY_TYPES: readonly EditorEntityType[] = [
  'task',
  'project',
  'note',
  'event',
];

// An entity as a pill or the "@" menu shows it. `color` is a project's or event's colour: a swatch
// name, or a CSS colour already checked with hexColorSchema; `status` is a task's, for its icon;
// `startAt` an event's start, to open it on its day. For one occurrence of a series
// (docs/calendar/occurrence-links.md, "Mentions"): `originalStart` names it in its series, `id`
// being the series' (in a pill, the instance's own: its override's row, or the series), and
// `cancelled` says it is no longer on the calendar (`notInSeries` too: because its series' time or
// repeat changed, not because it was cancelled). In the "@" menu, `meta` is the quiet text on
// the right of its row: an event's day ("Tue, Jun 23"), a task's due date, when a note changed.
export interface EditorEntity {
  type: EditorEntityType;
  id: string;
  title: string;
  color?: Swatch | string;
  status?: TaskStatus;
  startAt?: Date | null;
  originalStart?: OriginalStart | null;
  cancelled?: boolean;
  notInSeries?: boolean;
  meta?: string;
}

// What an entity link's pill is given: RichTextEditor's `entityPill` draws one per link, finding
// the entity and drawing it with the editor's EditorEntityPill.
export interface EntityLinkPillProps {
  type: EditorEntityType;
  id: string;
  // the label stored in the markdown, shown until the entity is found and once it is gone
  label: string;
  // an event link's occurrence of a series, from its third segment; null names the event alone
  originalStart?: OriginalStart | null;
}

export type EntityLinkPill = ComponentType<EntityLinkPillProps>;

// The actions the editor can't take itself, called from TipTap and ProseMirror as much as from
// React.
export interface EditorHost {
  // the tasks, notes and events matching what was typed after "@", best first
  searchEntities?: (query: string, types: MentionType[]) => Promise<EditorEntity[]>;
  // a click on an entity pill, with its entity once the pill has loaded it, and the occurrence its
  // link names (an event link's start), if any
  onOpenEntity?: (
    type: EditorEntityType,
    id: string,
    entity?: EditorEntity,
    originalStart?: OriginalStart | null,
  ) => void;
  // a click on a link or image that safeExternalUrl accepted; the app passes it to
  // Workspace.openUrl, which checks again (docs/security/untrusted-content.md)
  onOpenUrl?: (url: string) => void;
  // Turn into task, from the format toolbar: makes a task with this title and gives it back to be
  // linked in place of the selected text; null when it couldn't (the host says why). Without it
  // the toolbar has no Turn into task.
  createTask?: (title: string) => Promise<EditorEntity | null>;
  // the slash menu's Task: opens the app's New task dialog, its title filled in with the line's
  // text when there is some. The task is only made, not linked in the text. Without it the slash
  // menu has no Task.
  openNewTask?: (title?: string) => void;
}
