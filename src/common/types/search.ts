import type { Event, Meeting, OriginalStart } from './events';
import type { NoteListItem } from './notes';
import type { ProjectListItem } from './projects';
import type { TaskListItem } from './tasks';

export type SearchEntityType = 'note' | 'task' | 'project' | 'event';

// What one match is, by type: the entity itself, as its list returns it.
interface SearchEntities {
  task: TaskListItem;
  note: NoteListItem;
  project: ProjectListItem;
  event: Event;
}

// A match for a query, of one type: the entity found, as its list returns it, and where the query
// matched. `title` and `body` are HTML, unlike the text core indexes: escaped, with each match in
// <b>…</b>, the only markup they hold (docs/security/untrusted-content.md). Everything else is
// read from `entity`, as anywhere that entity is drawn.
export type SearchResult<Type extends SearchEntityType = SearchEntityType> = {
  [K in Type]: {
    entityType: K;
    entity: SearchEntities[K];
    // the whole title, highlighted
    title: string;
    // an excerpt of the body around the matches, '…' where it was cut, highlighted
    body: string;
    // a synced task's provider key (ENG-123), highlighted; null for a task with none and other types
    key: string | null;
    rank: number;
    /**
     * A series' meetings around now (`meetingRange`), when the search asks for them
     * (`withMeetings`), in time order: those its
     * result stands for. An override is at its new time, but left out when its title or description
     * differs from the series' (it is a result of its own), as is a cancelled one, and one `exclude`
     * leaves out. A series is one result however many it has, so it takes one of the limit's rows
     * and counts once; the caller picks which to show. Absent from any other result.
     */
    meetings?: K extends 'event' ? Meeting[] : undefined;
    /** With `exclude.linkedFrom` as well, what it left out of the series' meetings. */
    excludedMeetings?: K extends 'event' ? ExcludedMeetings : undefined;
  };
}[Type];

export interface ExcludedMeetings {
  // whether any was in the range: with `meetings` empty, true says every one there is taken, and
  // false that the series has none there
  inRange: boolean;
  // every one, at any date, so a caller offering a meeting outside the range doesn't offer these
  originalStarts: OriginalStart[];
}

// What an item found can link to: a note to an event or a task, a task to an event or a note.
export const SEARCH_LINK_TARGETS = ['event', 'task', 'note'] as const;
export type SearchLinkTarget = (typeof SEARCH_LINK_TARGETS)[number];

// What an item found can be linked from. Tasks link to notes and events too: add 'task' when a
// search needs to leave those out.
export const SEARCH_LINK_SOURCES = ['note'] as const;
export type SearchLinkSource = (typeof SEARCH_LINK_SOURCES)[number];

/**
 * The matches a search leaves out by their links, in either direction, before its limit cuts them,
 * so a picker still gets a full list of what it can offer. A kind that doesn't apply to an item's
 * type (an event links to nothing) leaves it in.
 */
export interface SearchExclude {
  // the items that link to any of these
  linksTo?: SearchLinkTarget[];
  // The items any of these link to, a note in the trash not counting. An event is left out only
  // when it is a single instance (a one-off, or an override found on its own): a series is one match
  // for all its occurrences, and some may have no link. Those that have one are left out of its
  // `meetings` instead.
  linkedFrom?: SearchLinkSource[];
}

// How many entries match a query, of each type: every match, not only the ones a search's limit
// returns. ⌘K's type filter shows them.
export type SearchCounts = Record<SearchEntityType, number>;
