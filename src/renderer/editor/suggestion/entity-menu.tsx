import type { Editor, Range } from '@tiptap/core';
import { formatLinkStart } from '@common/entity-links';
import { TaskStatus } from '@common/types';
import { MentionMenu, type MentionItem } from '@renderer/components/editor/MentionMenu';
import { type SuggestionGroup } from '@renderer/components/editor/SlashMenu';
import { MENTION_TYPES, type EditorEntity, type MentionType } from '../types';
import { createSuggestionMenu } from './suggestion';

/**
 * "@" mentions: typing "@" and a few words searches the workspace through the host and shows the
 * design system's MentionMenu (Tasks, Notes, Events); the chosen one is inserted as an entity pill.
 * A repeating event is offered as its meetings around now, as the host lists them (an entity with
 * an `originalStart`): picking one inserts a link to that meeting, its original start the link's
 * third segment (docs/calendar/occurrence-links.md, "Mentions").
 * The slash menu's "Link to note", "Link to task" and "Mention event" open it for one kind.
 *
 * Where the host can make a note (`createNote`) and notes are among what is searched, a last row
 * offers to create one titled with what was typed; picking it puts the new note's pill where the
 * "@query" was (createNoteFromMention).
 *
 * What is typed stops being a query, and the menu closes leaving it as prose, on a space straight
 * after the "@" ("@ noon") and on a space after a query that found nothing. Where a note can be
 * created the second doesn't apply: its title may have spaces ("@New idea"), so that menu closes
 * on Escape or a click away.
 */

const GROUPS: { kind: MentionType; label: string }[] = [
  { kind: 'task', label: 'Tasks' },
  { kind: 'note', label: 'Notes' },
  { kind: 'event', label: 'Events' },
];

const PER_GROUP = 5;

function toMentionItem(entity: EditorEntity): MentionItem | null {
  const { id, title, meta } = entity;
  switch (entity.type) {
    case 'task':
      return { kind: 'task', id, title, meta, status: entity.status ?? TaskStatus.NOT_STARTED };
    case 'note':
      return { kind: 'note', id, title, meta };
    case 'event':
      return {
        kind: 'event',
        id,
        title,
        meta,
        color: entity.color ?? 'green',
        ...(entity.originalStart && { originalStart: entity.originalStart }),
      };
    default:
      return null;
  }
}

// the results as the menu's groups, in the host's order within each kind
export function mentionGroups(items: MentionItem[]): SuggestionGroup<MentionItem>[] {
  return GROUPS.map(({ kind, label }) => ({
    label,
    items: items.filter((item) => item.kind === kind).slice(0, PER_GROUP),
  }));
}

// what the menu searches: one kind when the slash menu opened it, otherwise all of them
const typesOf = (editor: Editor): readonly MentionType[] =>
  editor.storage.editorHost.mentionTypes ?? MENTION_TYPES;

const KIND_WORDS: Record<MentionType, string> = { task: 'tasks', note: 'notes', event: 'events' };

// the menu's quiet text with nothing to list: what to type before a query, then that it found
// nothing, in the link pickers' words
function emptyText(types: readonly MentionType[], query: string): string {
  const one = types.length === 1 ? KIND_WORDS[types[0]] : null;
  if (!query.trim()) return `Type to search ${one ?? 'tasks, notes and events'}`;
  return one ? `No ${one} match` : 'Nothing matches';
}

const canCreateNote = (editor: Editor) =>
  editor.storage.editorHost.host.createNote !== undefined && typesOf(editor).includes('note');

/**
 * The title of the note the menu offers to create: what is typed, its spaces collapsed. None
 * until a search for a query has answered, and none while the answer on screen is for something
 * else than what is typed now (a query made shorter or replaced): the row would be the only one,
 * and Enter would make a note before the matches for it had arrived. Typing on from a query that
 * was answered keeps the row, so it doesn't blink between keystrokes.
 */
export function noteTitleToCreate(query: string, itemsQuery: string): string | null {
  const title = query.trim().replace(/\s+/g, ' ');
  const answered = itemsQuery.trim().replace(/\s+/g, ' ');
  return title && answered && title.startsWith(answered) ? title : null;
}

/**
 * The "@" menu's Create note: makes a note titled `title` through the host's `createNote`, then
 * puts a link to it (its pill) in place of the "@query" typed (`range`). As Turn into task does
 * (turn-into-task.ts): if the text changed while the note was made, `range` may no longer be the
 * "@query", so the note is kept and nothing is replaced; a host that fails (and says so to the
 * user) leaves the text as it was. Returns whether the link went in.
 */
export async function createNoteFromMention(
  editor: Editor,
  range: Range,
  title: string,
): Promise<boolean> {
  const { createNote } = editor.storage.editorHost.host;
  if (!createNote) return false;
  // compared by reference: every change to the text builds a new document
  const before = editor.state.doc;
  const note = await createNote(title);
  if (!note || editor.isDestroyed || editor.state.doc !== before) return false;
  return editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertEntityLink({ type: 'note', id: note.id, label: note.title })
    .run();
}

// types "@" to open the menu for one kind (the slash menu's "Link to note" and the like)
export function openMention(chain: ReturnType<Editor['chain']>, editor: Editor, type: MentionType) {
  editor.storage.editorHost.mentionTypes = [type];
  chain.insertContent('@').run();
}

export const EntityMenu = createSuggestionMenu<MentionItem>({
  name: 'entityMenu',
  char: '@',
  allowSpaces: true,
  async items(query, editor) {
    const { host } = editor.storage.editorHost;
    if (!host.searchEntities || !query.trim()) return [];
    const entities = await host.searchEntities(query.trim(), [...typesOf(editor)]);
    return entities.map(toMentionItem).filter((item): item is MentionItem => item !== null);
  },
  select(editor, range, item) {
    editor
      .chain()
      .focus()
      .deleteRange(range)
      .insertEntityLink({
        type: item.kind,
        id: item.id,
        label: item.title,
        originalStart:
          item.kind === 'event' && item.originalStart ? formatLinkStart(item.originalStart) : null,
      })
      .run();
  },
  dismiss({ editor, query, items, itemsQuery }) {
    if (/^\s/.test(query)) return true;
    return (
      /\s$/.test(query) &&
      query.trim() !== '' &&
      itemsQuery.trim() === query.trim() &&
      items.length === 0 &&
      !canCreateNote(editor)
    );
  },
  render: ({
    editor,
    query,
    range,
    close,
    itemsQuery,
    items,
    onSelect,
    handleRef,
    id,
    onActiveDescendantChange,
  }) => (
    <MentionMenu
      id={id}
      onActiveDescendantChange={onActiveDescendantChange}
      groups={mentionGroups(items)}
      onSelect={onSelect}
      handleRef={handleRef}
      empty={emptyText(typesOf(editor), itemsQuery)}
      createNote={(canCreateNote(editor) && noteTitleToCreate(query, itemsQuery)) || undefined}
      onCreateNote={(title) => {
        // the menu goes at once and the "@query" stays until the note is made
        close();
        void createNoteFromMention(editor, range, title);
      }}
    />
  ),
  onExit(editor) {
    editor.storage.editorHost.mentionTypes = null;
  },
});
