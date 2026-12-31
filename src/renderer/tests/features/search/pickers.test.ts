import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { DateTime } from 'luxon';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { QueryClientProvider } from '@tanstack/react-query';
import type { WorkspaceId } from '@common/ids';
import {
  LinkState,
  ProjectStatus,
  Provider,
  TaskStatus,
  type ExternalRef,
  type SearchResult,
} from '@common/types';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@renderer/components';
import { nameWorkspaceOfCalls, queryClient } from '@renderer/ipc';
import {
  NoteLinkItems,
  TaskPickerItems,
} from '@renderer/features/notes/components/menus/NoteMenus';
import {
  PickerSearchFilter,
  usePickerSearch,
} from '@renderer/features/search/components/picker-search';
import {
  TaskLinkPicker,
  TaskParentPicker,
} from '@renderer/features/tasks/components/detail/TaskLinkPicker';
import { ProjectItems } from '@renderer/features/tasks/components/menus/TaskMenus';
import { useProjectFilterField } from '@renderer/features/tasks/hooks/use-project-options';
import { WorkspaceApiProvider } from '@renderer/shared/hooks/use-workspace-api';
import { click, eventually } from '../../routing/harness';
import { FakeMain, workspace } from '../../routing/fake-main';

// The pickers of events, notes and tasks list what they loaded until something is typed, then
// ask search.search for their type: each match carries the entity it found, as that entity's list
// returns it, with core's highlighted title. Project pickers list the first page of open projects
// and search for the rest the same way.

const WORK = 'wsp_work' as WorkspaceId;

let main: FakeMain;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  main = new FakeMain([workspace(WORK, 'Work')], WORK);
  window.ipcBridge = main.bridge();
  nameWorkspaceOfCalls(() => WORK);
  queryClient.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  root.unmount();
  container.remove();
  document.body.innerHTML = '';
  delete window.ipcBridge;
  nameWorkspaceOfCalls(() => null);
});

const render = (element: ReactElement) =>
  root.render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(WorkspaceApiProvider, { workspaceId: WORK } as never, element),
    ),
  );

// a menu of its own, as the Notes pages' pickers are drawn
const inMenu = (items: ReactElement) =>
  createElement(
    PickerSearchFilter,
    null,
    createElement(
      DropdownMenu,
      { open: true },
      createElement(DropdownMenuTrigger, { render: createElement('button') }),
      createElement(DropdownMenuContent, null, items),
    ),
  );

const itemElements = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
const items = () => itemElements().map((item) => item.textContent?.trim());
const item = (text: string) =>
  itemElements().find((element) => element.textContent?.trim().startsWith(text)) ?? null;
const emptyText = () => document.querySelector('[role="status"]')?.textContent ?? null;

// types into the search row, once the menu is open
async function type(label: string, text: string) {
  const input = () => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  await eventually(() => expect(input()).not.toBeNull());
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input()!, text);
  input()!.dispatchEvent(new Event('input', { bubbles: true }));
}

const synced: ExternalRef = {
  provider: Provider.LINEAR,
  state: LinkState.SYNCED,
  key: 'ENG-1',
  url: 'https://linear.app/acme/issue/ENG-1',
  statusLabel: null,
  priorityLabel: null,
  lastSyncedAt: new Date('2026-11-01T00:00:00Z'),
};

// a task as tasks.list and tasks.search return it, with what the pickers read
function taskRow(id: string, title: string, fields: Record<string, unknown> = {}) {
  return {
    id,
    title,
    status: TaskStatus.NOT_STARTED,
    parentTaskId: null,
    dueDate: null,
    external: null,
    ...fields,
  };
}

const answer = (path: string, data: unknown) => main.routes.set(path, () => [data, []]);

// a match as search.search answers it: the entity found, and its highlighted title (the entity's
// title with the first word in bold, unless given)
function found(
  entityType: SearchResult['entityType'],
  entity: { title: string } & Record<string, unknown>,
  title = entity.title.replace(/^(\S+)/, '<b>$1</b>'),
): SearchResult {
  return { entityType, entity, title, body: '', key: null, rank: -1 } as unknown as SearchResult;
}
const foundTasks = (...rows: ReturnType<typeof taskRow>[]) => rows.map((row) => found('task', row));
const inputsTo = (path: string) => main.callsTo(path).map(({ input }) => input);

describe('Make subtask of ›', () => {
  const SELF = 'tsk_self';

  const open = (onPick = vi.fn()) => {
    render(
      createElement(TaskParentPicker, {
        taskId: SELF as never,
        onPick,
        open: true,
        trigger: createElement('button', null, 'Make subtask of'),
      }),
    );
    return onPick;
  };

  beforeEach(() => {
    answer('tasks.list', { items: [taskRow('tsk_loaded', 'Loaded parent')], nextCursor: 'more' });
  });

  it('lists its loaded tasks while nothing is typed, searching nothing', async () => {
    open();
    await eventually(() => expect(items()).toEqual(['Loaded parent']));
    expect(inputsTo('search.search')).toEqual([]);
  });

  it('searches every task once typing pauses, and picks what it found', async () => {
    main.searchResults = foundTasks(taskRow('tsk_far', 'Far away parent'));
    const onPick = open();
    await eventually(() => expect(items()).toEqual(['Loaded parent']));
    await type('Search tasks', 'par');
    await type('Search tasks', 'parent');
    await eventually(() => expect(items()).toEqual(['Far away parent']));
    // debounced, and only tasks
    expect(inputsTo('search.search')).toEqual([
      { query: 'parent', entityType: ['task'], limit: 50 },
    ]);
    // the match in bold, as core highlighted it
    expect(item('Far away parent')?.querySelector('b')?.textContent).toBe('Far');
    click(item('Far away parent'));
    expect(onPick).toHaveBeenCalledWith('tsk_far');
  });

  it('leaves out the task, subtasks, closed tasks and synced tasks it finds', async () => {
    main.searchResults = foundTasks(
      taskRow('tsk_far', 'Far away parent'),
      taskRow(SELF, 'This parent'),
      taskRow('tsk_sub', 'Subtask parent', { parentTaskId: 'tsk_far' }),
      taskRow('tsk_done', 'Done parent', { status: TaskStatus.COMPLETED }),
      taskRow('tsk_cancelled', 'Canceled parent', { status: TaskStatus.CANCELLED }),
      taskRow('tsk_synced', 'Synced parent', { external: synced }),
    );
    open();
    await type('Search tasks', 'parent');
    await eventually(() => expect(inputsTo('search.search')).toHaveLength(1));
    await eventually(() => expect(items()).toEqual(['Far away parent']));
  });

  it("draws markup in a title that is not search's as text", async () => {
    main.searchResults = [
      found('task', taskRow('tsk_1', '<img src=x> bold'), '&lt;img src=x&gt; <b>bold</b>'),
      found('task', taskRow('tsk_2', 'raw'), '<img src=x onerror=alert(1)> <b>raw</b>'),
    ];
    open();
    await type('Search tasks', 'b');
    await eventually(() => expect(items()).toHaveLength(2));
    const [escaped, raw] = itemElements();
    expect(escaped.textContent).toContain('<img src=x> bold');
    expect(escaped.querySelector('b')?.textContent).toBe('bold');
    expect(raw.textContent).toContain('<img src=x onerror=alert(1)> raw');
    expect(raw.querySelector('b')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
  });

  it('says "Searching…" until search answers, and only then that nothing matches', async () => {
    answer('tasks.list', { items: [], nextCursor: null });
    const release = main.hold('search.search');
    open();
    await type('Search tasks', 'zzz');
    await eventually(() => expect(inputsTo('search.search')).toHaveLength(1));
    expect(emptyText()).toBe('Searching…');
    release();
    await eventually(() => expect(emptyText()).toBe('No tasks match'));
  });

  it('keeps the loaded tasks on screen until the first search answers', async () => {
    main.searchResults = foundTasks(taskRow('tsk_far', 'Far away parent'));
    const release = main.hold('search.search');
    open();
    await eventually(() => expect(items()).toEqual(['Loaded parent']));
    await type('Search tasks', 'far');
    await eventually(() => expect(inputsTo('search.search')).toHaveLength(1));
    expect(items()).toEqual(['Loaded parent']);
    release();
    await eventually(() => expect(items()).toEqual(['Far away parent']));
  });
});

describe("Link to › (a task's)", () => {
  it('draws a searched event as a loaded one, with its date, at any date', async () => {
    answer('events.listMeetings', []);
    answer('notes.list', { items: [], nextCursor: null });
    const lastYear = new Date(2025, 2, 4, 9);
    main.searchResults = [
      found('event', {
        id: 'evt_old',
        title: 'Old review',
        startAt: lastYear,
        endAt: lastYear,
        color: null,
      }),
      found('note', { id: 'nte_old', title: 'Old notes', project: null }),
    ];
    const onPick = vi.fn();
    render(
      createElement(TaskLinkPicker, {
        task: { linkedEventId: null, linkedNoteId: null },
        onPick,
        open: true,
        trigger: createElement('button', null, 'Link to'),
      }),
    );
    await type('Search events and notes', 'old');
    await eventually(() => expect(items()).toHaveLength(2));
    expect(item('Old review')?.textContent).toMatch(/Mar 4/);
    expect(item('Old notes')).not.toBeNull();
    click(item('Old review'));
    expect(onPick).toHaveBeenCalledWith({
      linkedEventId: 'evt_old',
      linkedEventOriginalStart: lastYear,
    });
  });
});

describe('Link to › meetings', () => {
  // a weekly 30-minute 1:1 at 9:00, on today's weekday, from three weeks ago
  const today = new Date();
  const at = (days: number, hour = 9) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, hour);
  // the day as the picker words it: "Fri, Jan 1", or "Jan 1, 2027" outside this year, so the
  // test holds whatever today is, a week from a new year included
  const day = (date: Date) => {
    const shown = DateTime.fromJSDate(date);
    return shown.year === DateTime.fromJSDate(today).year
      ? shown.toFormat('ccc, LLL d')
      : shown.toFormat('LLL d, yyyy');
  };
  const event = (fields: { id: string; title: string } & Record<string, unknown>) => ({
    allDay: false,
    startDate: null,
    endDate: null,
    timeZone: null,
    recurrenceRule: null,
    seriesId: null,
    originalStartAt: null,
    exdates: [],
    overrideStarts: [],
    color: null,
    ...fields,
  });
  const series = event({
    id: 'evt_1on1',
    title: 'Weekly 1:1',
    startAt: at(-21),
    endAt: new Date(at(-21).getTime() + 30 * 60_000),
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
    // next week's is cancelled; the one in two weeks has a row, moved a day and an hour later
    exdates: [at(7), at(14)],
    overrideStarts: [at(14)],
  });
  const moved = event({
    id: 'evt_1on1_moved',
    title: 'Weekly 1:1 – review',
    startAt: at(15, 10),
    endAt: at(15, 11),
    seriesId: 'evt_1on1',
    originalStartAt: at(14),
  });
  const oneOff = event({
    id: 'evt_review',
    title: 'Design Review',
    startAt: at(1, 14),
    endAt: at(1, 15),
    originalStartAt: at(1, 13),
  });

  // what core lists: the series' own meetings, then each other event's one
  const meeting = (days: number, startAt = at(days)) => ({ originalStart: at(days), startAt });
  const LISTED = [
    { event: series, meetings: [meeting(-7), meeting(0), meeting(21)] },
    { event: moved, meetings: [meeting(14, at(15, 10))] },
    { event: oneOff, meetings: [{ originalStart: at(1, 13), startAt: at(1, 14) }] },
  ];
  // the series as a search finds it, with these meetings
  const foundSeries = (fields: Partial<SearchResult<'event'>> = {}, event = series) =>
    ({ ...found('event', event), meetings: LISTED[0].meetings, ...fields }) as SearchResult;

  function renderPicker(onPick = vi.fn()) {
    answer('events.listMeetings', LISTED);
    answer('notes.list', { items: [], nextCursor: null });
    render(
      createElement(TaskLinkPicker, {
        task: { linkedEventId: null, linkedNoteId: null },
        onPick,
        open: true,
        trigger: createElement('button', null, 'Link to'),
      }),
    );
    return onPick;
  }

  it('lists the meetings of the last week and the next four, each with its day', async () => {
    renderPicker();
    await eventually(() => expect(items()).toHaveLength(5));
    // in time order; the moved meeting at its own time, the cancelled one left out
    expect(items()).toEqual([
      `Weekly 1:1${day(at(-7))}`,
      `Weekly 1:1${day(at(0))}`,
      `Design Review${day(at(1))}`,
      `Weekly 1:1 – review${day(at(15))}`,
      `Weekly 1:1${day(at(21))}`,
    ]);
  });

  it('links the meeting picked, always with its original start', async () => {
    const onPick = renderPicker();
    await eventually(() => expect(items()).toHaveLength(5));
    click(itemElements()[1]);
    expect(onPick).toHaveBeenLastCalledWith({
      linkedEventId: 'evt_1on1',
      linkedEventOriginalStart: at(0),
    });
    // a meeting's row: its series and original start
    click(item('Weekly 1:1 – review'));
    expect(onPick).toHaveBeenLastCalledWith({
      linkedEventId: 'evt_1on1',
      linkedEventOriginalStart: at(14),
    });
    // a one-off: itself and its original start
    click(item('Design Review'));
    expect(onPick).toHaveBeenLastCalledWith({
      linkedEventId: 'evt_review',
      linkedEventOriginalStart: at(1, 13),
    });
  });

  it("lists the same meetings in a note's Link", async () => {
    answer('events.listMeetings', LISTED);
    answer('tasks.list', { items: [], nextCursor: null });
    const onPick = vi.fn();
    render(
      inMenu(
        createElement(NoteLinkItems, {
          note: { linkedEventId: null, linkedTaskId: null },
          onPick,
        }),
      ),
    );
    await eventually(() => expect(items()).toHaveLength(5));
    expect(items()[3]).toBe(`Weekly 1:1 – review${day(at(15))}`);
    click(itemElements()[4]);
    expect(onPick).toHaveBeenLastCalledWith({
      linkedEventId: 'evt_1on1',
      linkedEventOriginalStart: at(21),
    });
  });

  it('expands a series search found into its meetings, the one Enter picks first', async () => {
    const onPick = renderPicker();
    main.searchResults = [foundSeries()];
    await type('Search events and notes', 'weekly');
    // today's, then the others in time order
    await eventually(() =>
      expect(items()).toEqual([
        `Weekly 1:1${day(at(0))}`,
        `Weekly 1:1${day(at(-7))}`,
        `Weekly 1:1${day(at(21))}`,
      ]),
    );
    expect(inputsTo('search.search')).toContainEqual({
      query: 'weekly',
      entityType: ['event'],
      limit: 50,
      withMeetings: true,
    });
    expect(itemElements()[2].querySelector('b')?.textContent).toBe('Weekly');
    click(itemElements()[2]);
    expect(onPick).toHaveBeenLastCalledWith({
      linkedEventId: 'evt_1on1',
      linkedEventOriginalStart: at(21),
    });
  });

  it('lists a found series with no meeting around now once, at its latest', async () => {
    renderPicker();
    const ended = event({
      id: 'evt_ended',
      title: 'Weekly standup',
      startAt: at(-70),
      endAt: at(-70, 10),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=2',
    });
    main.searchResults = [foundSeries({ meetings: [] }, ended)];
    await type('Search events and notes', 'weekly');
    await eventually(() => expect(items()).toEqual([`Weekly standup${day(at(-63))}`]));
  });

  it("leaves the meetings and tasks that have a note out of a note's Link", async () => {
    // core leaves out the meetings with a note: today's, the moved one, and the one-off
    const free = [meeting(-7), meeting(21)];
    answer('events.listMeetings', [{ event: series, meetings: free }]);
    answer('tasks.list', { items: [taskRow('tsk_free', 'Free task')], nextCursor: null });
    render(
      inMenu(
        createElement(NoteLinkItems, {
          note: { linkedEventId: null, linkedTaskId: null },
          onPick: vi.fn(),
        }),
      ),
    );
    await eventually(() =>
      expect(items()).toEqual([
        `Weekly 1:1${day(at(-7))}`,
        `Weekly 1:1${day(at(21))}`,
        'Free task',
      ]),
    );
    // core leaves out the tasks, before the limit
    expect(inputsTo('tasks.list')).toEqual([
      expect.objectContaining({ filter: { hasTaskNote: false, excludeClosed: true } }),
    ]);
    expect(inputsTo('events.listMeetings')).toEqual([
      expect.objectContaining({ exclude: { linkedFrom: ['note'] } }),
    ]);
    main.searchResults = [
      foundSeries({
        meetings: free,
        excludedMeetings: { inRange: true, originalStarts: [at(0), at(14)] },
      }),
    ];
    await type('Search events and tasks', 'weekly');
    await eventually(() =>
      expect(items()).toEqual([`Weekly 1:1${day(at(-7))}`, `Weekly 1:1${day(at(21))}`]),
    );
    const searches = inputsTo('search.search');
    expect(searches).toHaveLength(2);
    for (const input of searches)
      expect(input).toMatchObject({ exclude: { linkedFrom: ['note'] } });
  });

  it('offers a found series no meeting further away when those around now are all taken', async () => {
    answer('events.listMeetings', []);
    answer('tasks.list', { items: [], nextCursor: null });
    const ended = event({
      id: 'evt_ended',
      title: 'Weekly standup',
      startAt: at(-70),
      endAt: at(-70, 10),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=2',
    });
    const none = (originalStarts: Date[]) => ({
      meetings: [],
      excludedMeetings: { inRange: false, originalStarts },
    });
    main.searchResults = [
      // every one around now has a note; its last before then doesn't
      foundSeries({
        meetings: [],
        excludedMeetings: { inRange: true, originalStarts: [at(-7), at(0), at(21)] },
      }),
      // none around now: its last, unless that one has a note
      foundSeries(none([at(-70)]), ended),
      foundSeries(none([at(-63)]), { ...ended, id: 'evt_taken', title: 'Weekly taken' }),
    ];
    render(
      inMenu(
        createElement(NoteLinkItems, {
          note: { linkedEventId: null, linkedTaskId: null },
          onPick: vi.fn(),
        }),
      ),
    );
    await type('Search events and tasks', 'weekly');
    await eventually(() => expect(items()).toEqual([`Weekly standup${day(at(-63))}`]));
  });

  it("hides no meeting with a note from a task's Link to", async () => {
    renderPicker();
    main.searchResults = [foundSeries()];
    await type('Search events and notes', 'weekly');
    await eventually(() => expect(inputsTo('search.search')).toHaveLength(2));
    for (const input of inputsTo('search.search')) {
      expect((input as { exclude?: unknown }).exclude).toBeUndefined();
    }
    for (const input of inputsTo('events.listMeetings')) {
      expect(input).not.toHaveProperty('exclude');
    }
  });
});

describe("Link existing task › (a note's)", () => {
  it('asks for tasks linked to nothing, and leaves out closed ones and local subtasks, and keeps a synced subtask', async () => {
    answer('tasks.list', {
      items: [
        taskRow('tsk_loaded', 'Loaded task'),
        taskRow('tsk_loaded_sub', 'Loaded subtask', { parentTaskId: 'tsk_loaded' }),
      ],
      nextCursor: null,
    });
    main.searchResults = foundTasks(
      taskRow('tsk_far', 'Far task'),
      taskRow('tsk_done', 'Done task', { status: TaskStatus.COMPLETED }),
      taskRow('tsk_sub', 'Local subtask', { parentTaskId: 'tsk_far' }),
      taskRow('tsk_synced_sub', 'Synced subtask', { parentTaskId: 'tsk_x', external: synced }),
    );
    render(inMenu(createElement(TaskPickerItems, { onPick: vi.fn() })));
    await eventually(() => expect(items()).toEqual(['Loaded task']));
    await type('Search tasks', 'task');
    await eventually(() => expect(items()).toEqual(['Far task', 'Synced subtask']));
    expect(inputsTo('tasks.list')).toEqual([
      expect.objectContaining({ filter: { noteId: null, eventId: null, excludeClosed: true } }),
    ]);
    expect(inputsTo('search.search')).toEqual([
      { query: 'task', entityType: ['task'], limit: 50, exclude: { linksTo: ['event', 'note'] } },
    ]);
  });
});

describe('the project picker', () => {
  const projectRow = (id: string, title: string, status = ProjectStatus.ACTIVE) => ({
    id,
    title,
    color: null,
    status,
  });
  const open = (onPick = vi.fn()) => {
    render(inMenu(createElement(ProjectItems, { projectId: null, onPick })));
    return onPick;
  };

  it('lists the first page of open projects, never the pages after it', async () => {
    main.routes.set('projects.list', () => [
      { items: [projectRow('prj_1', 'First page project')], nextCursor: 'page2' },
      [],
    ]);
    open();
    await eventually(() => expect(items()).toEqual(['First page project', 'No project']));
    expect(inputsTo('projects.list')).toEqual([{ filter: { excludeCompleted: true }, limit: 50 }]);
    expect(inputsTo('search.search')).toEqual([]);
  });

  it('searches every project as typed, leaving out completed ones, and picks what it found', async () => {
    main.routes.set('projects.list', () => [
      { items: [projectRow('prj_1', 'First page project')], nextCursor: 'page2' },
      [],
    ]);
    main.searchResults = [
      found('project', projectRow('prj_far', 'Far away project')),
      found('project', projectRow('prj_done', 'Done project', ProjectStatus.COMPLETED)),
    ];
    const onPick = open();
    await eventually(() => expect(items()).toContain('First page project'));
    await type('Search projects', 'project');
    await eventually(() => expect(items()).toEqual(['Far away project', 'No project']));
    expect(inputsTo('search.search')).toEqual([
      { query: 'project', entityType: ['project'], limit: 50 },
    ]);
    click(item('Far away project'));
    expect(onPick).toHaveBeenCalledWith('prj_far');
  });

  it('a list filter names its chosen projects from their own reads, then reads only the one added', async () => {
    const rows: Record<string, ReturnType<typeof projectRow>> = {
      prj_far: projectRow('prj_far', 'Far away project'),
      prj_done: projectRow('prj_done', 'Done project', ProjectStatus.COMPLETED),
      prj_next: projectRow('prj_next', 'Next project'),
    };
    main.routes.set('projects.list', () => [
      { items: [projectRow('prj_1', 'First page project')], nextCursor: 'page2' },
      [],
    ]);
    main.routes.set('projects.get', (input) => [rows[(input as { id: string }).id], []]);
    // the filter's options, as the toolbar draws them
    function Options({ value }: { value: string[] }) {
      const field = useProjectFilterField(value, vi.fn());
      return createElement(
        'ul',
        null,
        field.options.map((option) => createElement('li', { key: option.value }, option.label)),
      );
    }
    const labels = () => [...container.querySelectorAll('li')].map((li) => li.textContent);
    render(createElement(Options, { value: ['prj_far', 'prj_done', 'none'] }));
    // beyond the first page, and completed, yet named
    await eventually(() =>
      expect(labels()).toEqual([
        'Far away project',
        'Done project',
        'First page project',
        'No project',
      ]),
    );
    // its first page holds every project, completed ones too
    expect(inputsTo('projects.list')).toEqual([{ limit: 50 }]);
    render(createElement(Options, { value: ['prj_far', 'prj_done', 'prj_next'] }));
    await eventually(() => expect(labels()[2]).toBe('Next project'));
    expect(inputsTo('projects.get')).toEqual([
      { id: 'prj_far' },
      { id: 'prj_done' },
      { id: 'prj_next' },
    ]);
  });

  it('a list filter finds completed projects too, as their tasks are still there', async () => {
    main.routes.set('projects.list', () => [
      { items: [projectRow('prj_1', 'First page project')], nextCursor: 'page2' },
      [],
    ]);
    main.searchResults = [
      found('project', projectRow('prj_growth', 'Growth project', ProjectStatus.COMPLETED)),
    ];
    function Filter() {
      const field = useProjectFilterField([], vi.fn());
      return createElement(
        'div',
        null,
        createElement('input', {
          'aria-label': 'Search projects',
          value: field.query,
          onChange: (event: { target: { value: string } }) =>
            field.onQueryChange?.(event.target.value),
        }),
        createElement(
          'ul',
          null,
          field.options.map((option) => createElement('li', { key: option.value }, option.label)),
        ),
      );
    }
    render(createElement(Filter));
    const labels = () => [...container.querySelectorAll('li')].map((li) => li.textContent);
    await eventually(() => expect(labels()).toContain('First page project'));
    await type('Search projects', 'Growth');
    await eventually(() => expect(labels()).toEqual(['Growth project', 'No project']));
  });
});

describe('usePickerSearch', () => {
  it('throws outside a PickerSearchFilter, where it would never search', () => {
    function Rows() {
      usePickerSearch(['note']);
      return null;
    }
    expect(() => renderToString(createElement(Rows))).toThrow(
      'usePickerSearch needs a PickerSearchFilter around its menu',
    );
  });
});
