import { z } from 'zod';
import { DateTime } from 'luxon';
import { isId, type ProjectId } from '@common/ids';
import { NOTE_LINK_KINDS } from '@common/types';
import type { ipc } from '@renderer/ipc';
import { multiParam } from '@renderer/shared/lib/search-params';
import { sheetParam } from '@renderer/shared/lib/sheet';

// The notes page's search params (docs/renderer/implementation-plan.md, "Search params ›
// /app/notes"): snake case names and values, each `.optional().catch(undefined)`, so a bad value
// drops that one field back to its default rather than failing the page. No default is ever
// written into the URL: a missing param is resolved at render (`resolveNotesSearch`).
//
// The project filter holds several values, "any of these" (`multiParam`): a list in the URL, or
// one value alone, as links from before it could hold several have it. `link` is the Type filter,
// one value: a note is one type.

const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

const projectId = z.custom<ProjectId>((value) => isId('project', value), 'Not a project id');

export const NOTE_VIEWS = ['list', 'card'] as const;
/** How the list groups its notes: by when each was last edited (the default), or not at all. */
export const NOTE_GROUP_BYS = ['edited', 'none'] as const;
export const NOTE_SORTS = ['updated_at', 'created_at', 'title'] as const;
export const LINK_FILTERS = NOTE_LINK_KINDS;
// when a note was last edited: today, in the past 7 or 30 days (today among them), or before those
export const EDITED_FILTERS = ['today', 'week', 'month', 'older'] as const;
// whether tasks were made from the note
export const TASKS_FILTERS = ['with', 'without'] as const;

export const notesSearchSchema = z.object({
  view: optional(z.enum(NOTE_VIEWS)),
  /** the list's grouping: by when each note was last edited when missing */
  group_by: optional(z.enum(NOTE_GROUP_BYS)),
  /** "Last edited" by default */
  sort: optional(z.enum(NOTE_SORTS)),
  dir: optional(z.enum(['asc', 'desc'])),
  /** the notes of any of these projects, `none` being the notes in no project */
  project: multiParam(z.union([projectId, z.literal('none')])),
  /** the Type filter: the notes linked to an event, to a task, or to neither; all when missing */
  link: optional(z.enum(LINK_FILTERS)),
  edited: optional(z.enum(EDITED_FILTERS)),
  /** the notes tasks were made from, or the ones none were */
  tasks: optional(z.enum(TASKS_FILTERS)),
});

export type NotesSearch = z.infer<typeof notesSearchSchema>;

/** What the note page's sheet shows: a task made from the note. */
export const NOTE_PAGE_SHEET_KINDS = ['task'] as const;

/** The note page's search params: the task made from the note that is open in the sheet. */
export const notePageSearchSchema = z.object({ sheet: sheetParam(NOTE_PAGE_SHEET_KINDS) });

export type NotePageSearch = z.infer<typeof notePageSearchSchema>;
export type NoteView = (typeof NOTE_VIEWS)[number];
export type NoteGroupBy = (typeof NOTE_GROUP_BYS)[number];
export type NoteSortParam = (typeof NOTE_SORTS)[number];
export type LinkFilter = (typeof LINK_FILTERS)[number];
export type EditedFilter = (typeof EDITED_FILTERS)[number];
export type TasksFilter = (typeof TASKS_FILTERS)[number];

/** What `notes.list` takes. */
export type NoteListInput = NonNullable<Parameters<typeof ipc.notes.list.query>[0]>;
type NoteFilter = NonNullable<NoteListInput['filter']>;
type NoteSort = NonNullable<NoteListInput['sort']>;

const SORT_BY: Record<NoteSortParam, NoteSort['sortBy']> = {
  updated_at: 'updatedAt',
  created_at: 'createdAt',
  title: 'title',
};

// the newest first for times, A to Z for titles
const DEFAULT_DIRECTION: Record<NoteSortParam, 'asc' | 'desc'> = {
  updated_at: 'desc',
  created_at: 'desc',
  title: 'asc',
};

/**
 * The page's state, every missing param filled in. The project filter is a list, empty when it is
 * not set; `link` is undefined for notes of every type.
 */
export interface ResolvedNotesSearch {
  view: NoteView;
  groupBy: NoteGroupBy;
  sort: NoteSortParam;
  dir: 'asc' | 'desc';
  project: readonly (ProjectId | 'none')[];
  link: LinkFilter | undefined;
  edited: EditedFilter | undefined;
  tasks: TasksFilter | undefined;
}

export function resolveNotesSearch(search: NotesSearch): ResolvedNotesSearch {
  const sort = search.sort ?? 'updated_at';
  return {
    view: search.view ?? 'list',
    groupBy: search.group_by ?? 'edited',
    sort,
    dir: search.dir ?? DEFAULT_DIRECTION[sort],
    project: search.project ?? [],
    link: search.link,
    edited: search.edited,
    tasks: search.tasks,
  };
}

/** Whether a filter narrows the list (the "no results" state offers to clear them). */
export function hasFilters(search: NotesSearch): boolean {
  return (
    search.project !== undefined ||
    search.link !== undefined ||
    search.edited !== undefined ||
    search.tasks !== undefined
  );
}

/** The change that removes every filter, the view, grouping and sort kept: "Clear filters". */
export const CLEAR_FILTERS: Partial<NotesSearch> = {
  project: undefined,
  link: undefined,
  edited: undefined,
  tasks: undefined,
};

/** A span of days a note was last edited in: from a day, before one, or both. */
export type EditedRange = Pick<NoteFilter, 'editedFrom' | 'editedBefore'>;

/** A group of the grouped list: when its notes were last edited. */
export interface NoteGroupDef {
  id: 'today' | 'yesterday' | 'week' | 'earlier';
  label: string;
  /** its days, within the Edited filter's: what its query reads */
  edited: EditedRange;
}

const GROUP_LABELS: Record<NoteGroupDef['id'], string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'This week',
  earlier: 'Earlier',
};

/**
 * The grouped list's groups, on the day `today` falls in (local time): Today, Yesterday, This week
 * (the five days before yesterday, so the three make the Edited filter's past 7 days) and Earlier.
 * Each is its days within the Edited filter's, and a group the filter leaves no day of is left out.
 * Newest first; oldest first when the list is sorted by Last edited, oldest first.
 */
export function noteGroups(resolved: ResolvedNotesSearch, today: Date): NoteGroupDef[] {
  const start = DateTime.fromJSDate(today).startOf('day');
  const day = (days: number) => start.minus({ days }).toJSDate();
  const spans: [NoteGroupDef['id'], EditedRange][] = [
    ['today', { editedFrom: day(0) }],
    ['yesterday', { editedFrom: day(1), editedBefore: day(0) }],
    ['week', { editedFrom: day(6), editedBefore: day(1) }],
    ['earlier', { editedBefore: day(6) }],
  ];
  const outer: EditedRange = resolved.edited ? editedFilter(resolved.edited, today) : {};
  const groups = spans.flatMap(([id, span]): NoteGroupDef[] => {
    const froms = [span.editedFrom, outer.editedFrom].filter((d) => d !== undefined);
    const befores = [span.editedBefore, outer.editedBefore].filter((d) => d !== undefined);
    const from = froms.length ? new Date(Math.max(...froms.map(Number))) : undefined;
    const before = befores.length ? new Date(Math.min(...befores.map(Number))) : undefined;
    if (from && before && from >= before) return [];
    const edited: EditedRange = {};
    if (from) edited.editedFrom = from;
    if (before) edited.editedBefore = before;
    return [{ id, label: GROUP_LABELS[id], edited }];
  });
  return resolved.sort === 'updated_at' && resolved.dir === 'asc' ? groups.reverse() : groups;
}

/** Whether the page draws the grouped list: the list view, grouped by when notes were edited. */
export function isGrouped(resolved: ResolvedNotesSearch): boolean {
  return resolved.view === 'list' && resolved.groupBy === 'edited';
}

/** How many notes a page of `notes.list` asks for. */
export const NOTES_PAGE_SIZE = 100;

/**
 * The `editedFrom`/`editedBefore` filter for an edited bucket, on the day `today` falls in (local
 * time). The past 7 days are today and the six days before it, the past 30 likewise; older is
 * everything before those 30.
 */
export function editedFilter(edited: EditedFilter, today: Date): NoteFilter {
  const start = DateTime.fromJSDate(today).startOf('day');
  switch (edited) {
    case 'today':
      return { editedFrom: start.toJSDate() };
    case 'week':
      return { editedFrom: start.minus({ days: 6 }).toJSDate() };
    case 'month':
      return { editedFrom: start.minus({ days: 29 }).toJSDate() };
    case 'older':
      return { editedBefore: start.minus({ days: 29 }).toJSDate() };
  }
}

/**
 * The page's `notes.list` input, without the cursor; `today` is the day the Edited filter is on.
 * `edited` narrows it further to a group's days (`noteGroups`), within the Edited filter's.
 */
export function noteListInput(
  resolved: ResolvedNotesSearch,
  today: Date,
  edited?: EditedRange,
): NoteListInput {
  const filter: NoteFilter = {};
  if (resolved.project.length > 0) {
    filter.projectId = resolved.project.map((project) => (project === 'none' ? null : project));
  }
  if (resolved.link) filter.linkedTo = resolved.link;
  if (resolved.edited) Object.assign(filter, editedFilter(resolved.edited, today));
  if (edited) Object.assign(filter, edited);
  if (resolved.tasks) filter.hasTasks = resolved.tasks === 'with';
  return {
    filter,
    sort: { sortBy: SORT_BY[resolved.sort], direction: resolved.dir },
    limit: NOTES_PAGE_SIZE,
  };
}
