import type { SearchCounts, SearchEntityType, SearchResult } from '@common/types';

// What ⌘K draws from search.search's results: the type filter, its counts, and the groups.

/** The type filter: every type, or one. */
export type SearchFilter = 'all' | SearchEntityType;

/** The filter's items in order, which Tab and ⇧Tab step through. */
export const FILTERS: readonly SearchFilter[] = ['all', 'task', 'note', 'project', 'event'];

/** The groups' labels, in the order "All" shows them (Figma `7170:15331`). */
export const GROUP_LABELS: Record<SearchEntityType, string> = {
  task: 'Tasks',
  note: 'Notes',
  project: 'Projects',
  event: 'Events',
};

const GROUP_ORDER: SearchEntityType[] = ['task', 'note', 'project', 'event'];

/** "All" lists this many of each type; a type's own filter lists every match it has. */
export const PER_GROUP = 5;

export interface ResultGroup {
  type: SearchEntityType;
  label: string;
  /** every match of the type (from search.counts), though the group may list fewer */
  count: number;
  results: SearchResult[];
}

/** `search.counts`' counts, with `all` their total: what each filter's chip shows. */
export function withAll(counts: SearchCounts): Record<SearchFilter, number> {
  return { ...counts, all: counts.task + counts.note + counts.project + counts.event };
}

/**
 * The results as the list's groups, best first within each: a group per type with matches for
 * "All" (PER_GROUP of each), or the one type's group with all of them. A group's count is the
 * type's from `counts` (every match), else how many of the results it has.
 */
export function groupResults(
  results: readonly SearchResult[],
  filter: SearchFilter,
  counts?: SearchCounts | null,
): ResultGroup[] {
  const types = filter === 'all' ? GROUP_ORDER : [filter];
  return types.flatMap((type) => {
    const matches = results.filter(({ entityType }) => entityType === type);
    if (matches.length === 0) return [];
    return [
      {
        type,
        label: GROUP_LABELS[type],
        count: counts?.[type] ?? matches.length,
        results: filter === 'all' ? matches.slice(0, PER_GROUP) : matches,
      },
    ];
  });
}

/** The filter Tab (`step` 1) or ⇧Tab (-1) moves to, wrapping round. */
export function nextFilter(current: SearchFilter, step: 1 | -1): SearchFilter {
  const at = FILTERS.indexOf(current);
  return FILTERS[(at + step + FILTERS.length) % FILTERS.length];
}

// escaped text (no raw <, > or & outside an entity) with <b> and </b> around matches
const SEARCH_HTML = /^(?:[^<>&]|&(?:amp|lt|gt|quot|#39);|<b>|<\/b>)*$/;

/**
 * Whether `html` is what core's search returns: escaped text whose only markup is `<b>` and
 * `</b>` (docs/security/untrusted-content.md). `SearchHighlight` renders nothing else as HTML.
 */
export function isSearchHtml(html: string): boolean {
  return SEARCH_HTML.test(html);
}

/** The occurrence a result is for: its event's title, its day, and its colour for the bar. */
export interface ResultOccurrence {
  title: string;
  day: string;
  /** the event's own colour, or else its calendar's (untrusted: resolve it before drawing) */
  color: string | null;
}

/**
 * The occurrence a note or task found is for: that occurrence's title, day and colour, drawn on the
 * right of its row as the event's bar, then "Weekly 1:1, Jun 16". None for one linked to a one-off
 * event, to something else or to nothing.
 */
export function occurrenceOfResult(
  result: SearchResult,
  formatDate: (date: Date) => string,
): ResultOccurrence | undefined {
  if (result.entityType !== 'note' && result.entityType !== 'task') return undefined;
  const { link } = result.entity;
  if (link?.type !== 'event' || link.originalStart === null) return undefined;
  return { title: link.title, day: formatDate(link.startAt), color: link.color };
}
