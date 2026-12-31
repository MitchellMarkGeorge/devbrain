import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import {
  LinkState,
  Provider,
  TaskStatus,
  type ExternalRef,
  type SearchResult,
} from '@common/types';
import { queryClient, createWorkspaceApi } from '@renderer/ipc';
import { FakeMain, workspace } from './fake-main';
import { fakeEvent } from './fake-calendar';
import { eventually, startApp, stopApps } from './harness';

// ⌘K search as the app mounts it: opened by ⌘K or the sidebar's button, over the fake main's
// search.search and recents.list.
//
// search.search and search.counts answer separately, in either order, so a test that checks the
// counts waits for them (or holds them), rather than assuming they landed with the results.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

function key(key: string, options: KeyboardEventInit = {}) {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  );
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Search"]');
const input = () => dialog()?.querySelector<HTMLInputElement>('input[aria-label="Search"]') ?? null;
const options = () => [...(dialog()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
const optionTexts = () => options().map((option) => option.textContent);
const filterButton = (label: string) =>
  [...(dialog()?.querySelectorAll<HTMLElement>('[aria-label="Result type"] button') ?? [])].find(
    (button) => button.textContent?.startsWith(label),
  );

// what search.counts answered for `query`, once it has
const countsOf = (query: string) =>
  queryClient.getQueryData(createWorkspaceApi(WORK).trpc.search.counts.queryKey({ query }));

function type(text: string) {
  const field = input();
  if (!field) throw new Error('No search input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

const linear: ExternalRef = {
  provider: Provider.LINEAR,
  state: LinkState.SYNCED,
  key: 'ENG-124',
  url: 'https://linear.app/acme/issue/ENG-124',
  statusLabel: null,
  priorityLabel: null,
  lastSyncedAt: new Date('2026-11-01T00:00:00Z'),
};

// a match as search.search answers it: the highlighted title and body, and the entity it found
// with what ⌘K reads of it
function result(
  id: string,
  fields: {
    entityType?: SearchResult['entityType'];
    title?: string;
    body?: string;
    key?: string;
    entity?: Record<string, unknown>;
  } = {},
): SearchResult {
  return {
    entityType: fields.entityType ?? 'task',
    entity: {
      id,
      title: '',
      status: TaskStatus.NOT_STARTED,
      color: null,
      external: null,
      ...fields.entity,
    },
    title: fields.title ?? '',
    body: fields.body ?? '',
    key: fields.key ?? null,
    rank: -1,
  } as unknown as SearchResult;
}

const RESULTS: SearchResult[] = [
  result('tsk_1', {
    title: 'Implement OAuth2 <b>PKCE</b> flow',
    entity: { status: TaskStatus.IN_PROGRESS, external: linear },
  }),
  result('tsk_2', { title: 'Write <b>PKCE</b> guide' }),
  result('nte_1', {
    entityType: 'note',
    title: '&lt;img src=x onerror=alert(1)&gt; <b>PKCE</b> notes',
    body: '…a 10-minute code TTL, behind a <b>PKCE</b> flag…',
  }),
  result('prj_1', {
    entityType: 'project',
    title: 'Auth <b>PKCE</b>',
    entity: { color: '#3366ff' },
  }),
];

async function openSearch(results: SearchResult[] = RESULTS) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.searchResults = results;
  const app = startApp(main, { url: `/app/${WORK}/home` });
  await eventually(() => expect(app.text()).toContain('Work recents.list'));
  key('k', { metaKey: true });
  await eventually(() => expect(input()).not.toBeNull());
  return { app, main };
}

describe('⌘K search', () => {
  it('opens with ⌘K on Recent and the Go to commands, with their keys', async () => {
    await openSearch();
    await eventually(() => expect(dialog()?.textContent).toContain('Recent'));
    const texts = optionTexts();
    expect(texts[0]).toContain('Work recents.list');
    expect(texts).toContainEqual(expect.stringContaining('Home'));
    expect(texts.find((text) => text?.startsWith('Tasks'))).toContain('g t');
    expect(dialog()?.textContent).toContain('Go to');
  });

  it("opens from the sidebar's search button", async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const app = startApp(main, { url: `/app/${WORK}/home` });
    await eventually(() => expect(app.text()).toContain('Work recents.list'));
    document.querySelector<HTMLElement>('[data-testid="title-bar-search"]')?.click();
    await eventually(() => expect(input()).not.toBeNull());
  });

  it("lists a type filter's latest while nothing is typed", async () => {
    const { main } = await openSearch();
    await eventually(() => expect(dialog()?.textContent).toContain('Go to'));
    input()?.focus();
    key('Tab');
    await eventually(() => expect(dialog()?.textContent).toContain('Recently updated'));
    expect(main.callsTo('tasks.list').map(({ input }) => input)).toContainEqual({
      sort: { sortBy: 'updatedAt', direction: 'desc' },
      limit: 10,
    });
    expect(dialog()?.textContent).not.toContain('Go to');
    expect(optionTexts()).toEqual([expect.stringContaining('Work')]);

    // Events have no list by update: their latest viewed
    key('Tab', { shiftKey: true });
    key('Tab', { shiftKey: true });
    await eventually(() =>
      expect(main.callsTo('recents.list').map(({ input }) => input)).toContainEqual({
        entityType: 'events',
        limit: 10,
      }),
    );
    // back to All: Recent and Go to
    key('Tab');
    await eventually(() => expect(dialog()?.textContent).toContain('Go to'));
  });

  it('searches once typing settles, and groups the results with counts', async () => {
    const { main } = await openSearch();
    type('p');
    type('pk');
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    await eventually(() => expect(filterButton('All')?.textContent).toBe('All4'));
    // debounced: the words typed in between were never asked for
    expect(main.callsTo('search.search').map(({ input }) => input)).toEqual([
      { query: 'pkce', entityType: [], limit: 200, withMeetings: true },
    ]);
    const text = dialog()?.textContent ?? '';
    expect(text).toMatch(/Tasks2/);
    expect(text).toMatch(/Notes1/);
    expect(text).toMatch(/Projects1/);
    // a synced task's key as its source pill
    expect(optionTexts()[0]).toContain('ENG-124');
  });

  it('counts every match with search.counts, past the 200 a search returns', async () => {
    const { main } = await openSearch();
    main.searchCounts = { task: 300, note: 12, project: 1, event: 0 };
    type('pkce');
    await eventually(() => expect(filterButton('All')?.textContent).toBe('All313'));
    expect(filterButton('Tasks')?.textContent).toBe('Tasks300');
    expect(dialog()?.textContent).toMatch(/Tasks300/);
    expect(main.callsTo('search.counts').map(({ input }) => input)).toEqual([{ query: 'pkce' }]);
  });

  it("searches the selected type's own results", async () => {
    const { main } = await openSearch();
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    key('Tab');
    await eventually(() =>
      expect(main.callsTo('search.search').map(({ input }) => input)).toContainEqual({
        query: 'pkce',
        entityType: ['task'],
        limit: 200,
        withMeetings: true,
      }),
    );
    await eventually(() => expect(optionTexts()).toHaveLength(2));
  });

  it('expands a repeating event into its next meeting and the one before, each opening itself', async () => {
    const now = new Date();
    const at = (days: number) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9);
    const series = fakeEvent('evt_1on1', 'Weekly 1:1', at(-19), {
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const found = result('evt_1on1', {
      entityType: 'event',
      title: '<b>Weekly</b> 1:1',
      entity: { ...series },
    });
    const meetings = [-5, 2, 9, 16, 23].map((days) => ({
      originalStart: at(days),
      startAt: at(days),
    }));
    const { app, main } = await openSearch([{ ...found, meetings } as SearchResult]);
    type('weekly');
    await eventually(() => expect(optionTexts()).toHaveLength(2));
    expect(optionTexts()[0]).toMatch(/^Weekly 1:1In 2 days/);
    expect(optionTexts()[1]).toMatch(/^Weekly 1:15 days ago/);
    // from the search alone
    expect(main.callsTo('search.search').at(-1)?.input).toMatchObject({ withMeetings: true });
    expect(main.callsTo('events.listMeetings')).toEqual([]);
    options()[1].click();
    await eventually(() => expect(app.path()).toContain('/calendar'));
    expect(decodeURIComponent(app.path())).toContain(at(-5).toISOString());
  });

  it('lists a repeating event with no meeting around now once, opening on its last', async () => {
    const now = new Date();
    const at = (days: number) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9);
    const series = fakeEvent('evt_ended', 'Weekly 1:1', at(-70), {
      recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=2',
    });
    const found = result('evt_ended', {
      entityType: 'event',
      title: '<b>Weekly</b> 1:1',
      entity: { ...series },
    });
    const { app } = await openSearch([{ ...found, meetings: [] } as SearchResult]);
    type('weekly');
    await eventually(() => expect(optionTexts()).toHaveLength(1));
    options()[0].click();
    await eventually(() => expect(app.path()).toContain('/calendar'));
    expect(decodeURIComponent(app.path())).toContain(at(-63).toISOString());
  });

  it("keeps the list on screen as the filter switches, until the next one's is read", async () => {
    const { main } = await openSearch();
    await eventually(() => expect(dialog()?.textContent).toContain('Go to'));
    const atRest = optionTexts();
    let release = main.hold('tasks.list');
    input()?.focus();
    key('Tab');
    await eventually(() =>
      expect(filterButton('Tasks')?.getAttribute('aria-pressed')).toBe('true'),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Recent and Go to still, not an empty dialog
    expect(optionTexts()).toEqual(atRest);
    release();
    await eventually(() => expect(dialog()?.textContent).toContain('Recently updated'));
    expect(dialog()?.textContent).not.toContain('Go to');

    // from one type to the next, the same
    const tasks = optionTexts();
    expect(tasks).not.toHaveLength(0);
    release = main.hold('notes.list');
    key('Tab');
    await eventually(() => expect(main.callsTo('notes.list')).not.toHaveLength(0));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(optionTexts()).toEqual(tasks);
    release();
  });

  it("empties the list, claiming nothing, when a type's latest can't be read", async () => {
    const { main } = await openSearch();
    await eventually(() => expect(dialog()?.textContent).toContain('Go to'));
    main.routes.set('tasks.list', () => {
      throw FakeMain.error('internal', 'The database is locked');
    });
    queryClient.removeQueries({ queryKey: createWorkspaceApi(WORK).trpc.tasks.list.pathKey() });
    input()?.focus();
    key('Tab');
    await eventually(() => expect(optionTexts()).toEqual([]));
    expect(dialog()?.textContent).not.toContain('No tasks yet');
  });

  it("keeps one type's results as the filter switches, until the next type's are found", async () => {
    const { main } = await openSearch();
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    key('Tab');
    await eventually(() => expect(optionTexts()).toHaveLength(2));
    const tasks = optionTexts();
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const release = main.hold('search.search');
    key('Tab');
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(3));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(filterButton('Notes')?.getAttribute('aria-pressed')).toBe('true');
    expect(optionTexts()).toEqual(tasks);
    release();
    await eventually(() => expect(optionTexts()).toEqual([expect.stringContaining('notes')]));
  });

  it('says which type has nothing under its filter', async () => {
    await openSearch(RESULTS.filter(({ entityType }) => entityType !== 'task'));
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(2));
    key('Tab');
    await eventually(() => expect(dialog()?.textContent).toContain('No tasks for "pkce"'));
  });

  it('draws escaped text as text and only <b> as markup', async () => {
    await openSearch();
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    const note = options()[2];
    expect(note.textContent).toContain('<img src=x onerror=alert(1)> PKCE notes');
    expect(note.querySelector('img')).toBeNull();
    expect([...note.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['PKCE', 'PKCE']);
  });

  it("draws the part of a task's key the query matched in bold, in its source pill", async () => {
    await openSearch([
      result('tsk_9', {
        title: 'Fix login',
        key: '<b>ENG-124</b>',
        entity: { external: linear },
      }),
    ]);
    type('ENG-12');
    await eventually(() => expect(optionTexts()).toHaveLength(1));
    expect(options()[0].textContent).toContain('ENG-124');
    expect([...options()[0].querySelectorAll('b')].map((b) => b.textContent)).toEqual(['ENG-124']);
  });

  it("draws the task's own key, unbolded, when the highlighted one is another", async () => {
    await openSearch([
      result('tsk_9', { title: 'Fix login', key: '<b>OPS</b>-9', entity: { external: linear } }),
    ]);
    type('OPS');
    await eventually(() => expect(optionTexts()).toHaveLength(1));
    expect(options()[0].textContent).toContain('ENG-124');
    expect(options()[0].querySelector('b')).toBeNull();
  });

  it('draws a title with other markup as text', async () => {
    await openSearch([result('tsk_9', { title: '<img src=x onerror=alert(1)><b>PKCE</b>' })]);
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(1));
    expect(options()[0].querySelector('img, b')).toBeNull();
    expect(options()[0].textContent).toContain('PKCE');
  });

  it('switches the type filter with Tab and ⇧Tab', async () => {
    await openSearch();
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    key('Tab');
    await eventually(() => expect(optionTexts()).toHaveLength(2));
    expect(filterButton('Tasks')?.getAttribute('aria-pressed')).toBe('true');
    key('Tab');
    await eventually(() => expect(optionTexts()).toHaveLength(1));
    expect(optionTexts()[0]).toContain('notes');
    key('Tab', { shiftKey: true });
    key('Tab', { shiftKey: true });
    await eventually(() => expect(optionTexts()).toHaveLength(4));
  });

  it('shows the no-results state with New task', async () => {
    await openSearch([]);
    type('rotation policy');
    await eventually(() =>
      expect(dialog()?.textContent).toContain('No results for "rotation policy"'),
    );
    expect(dialog()?.textContent).toContain('New task "rotation policy"');
    await eventually(() => expect(filterButton('All')?.textContent).toBe('All0'));
  });

  it('says a search failed, apart from finding nothing, and searches again with Retry', async () => {
    const { main } = await openSearch();
    let failing = true;
    main.routes.set('search.search', () => {
      if (failing) throw FakeMain.error('internal', 'The search index is unreadable');
      return [RESULTS, []];
    });
    type('pkce');
    const error = () => dialog()?.querySelector<HTMLElement>('[data-testid="search-error"]');
    await eventually(() => expect(error()?.textContent).toContain("Results couldn't be loaded"));
    expect(dialog()?.textContent).not.toContain('No results');
    // not Recent or Go to either, as if nothing had been typed
    expect(optionTexts()).toEqual([]);

    failing = false;
    const button = () => error()?.querySelector<HTMLButtonElement>('button');
    // a button's label ends with a word joiner
    expect(button()?.textContent).toContain('Retry');
    // the search again waits: the message stays, its button saying it is under way
    const release = main.hold('search.search');
    button()!.click();
    await eventually(() => expect(button()?.textContent).toContain('Retrying…'));
    expect(dialog()?.textContent).not.toContain('Recent');
    expect(button()?.disabled).toBe(true);
    release();
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    expect(error()).toBeFalsy();
  });

  it('keeps Recent and Go to, with no counts, while the first search runs', async () => {
    const { main } = await openSearch();
    await eventually(() => expect(dialog()?.textContent).toContain('Go to'));
    const before = optionTexts();
    const release = main.hold('search.search');
    type('pkce');
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(1));
    // search.counts isn't held: let it answer first, as it can in the app
    await eventually(() => expect(countsOf('pkce')).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(optionTexts()).toEqual(before);
    expect(dialog()?.textContent).toContain('Recent');
    expect(filterButton('All')?.textContent).toBe('All');
    expect(dialog()?.textContent).not.toContain('No results');
    release();
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    expect(filterButton('All')?.textContent).toBe('All4');
  });

  it("keeps the last search's results and counts while the next one runs", async () => {
    const { main } = await openSearch();
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    await eventually(() => expect(filterButton('All')?.textContent).toBe('All4'));
    // the next search, and its counts, wait
    const releaseSearch = main.hold('search.search');
    const releaseCounts = main.hold('search.counts');
    main.searchResults = RESULTS.slice(0, 1);
    type('pkce flow');
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(2));
    await eventually(() => expect(main.callsTo('search.counts')).toHaveLength(2));
    expect(optionTexts()).toHaveLength(4);
    expect(filterButton('All')?.textContent).toBe('All4');
    releaseSearch();
    releaseCounts();
    await eventually(() => expect(optionTexts()).toHaveLength(1));
    await eventually(() => expect(filterButton('All')?.textContent).toBe('All1'));
  });

  it('keeps the no-results state, naming the query searched, while the next search runs', async () => {
    const { main } = await openSearch([]);
    type('rotation');
    await eventually(() => expect(dialog()?.textContent).toContain('No results for "rotation"'));
    const release = main.hold('search.search');
    type('rotation policy');
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(2));
    expect(dialog()?.textContent).toContain('No results for "rotation"');
    release();
    await eventually(() =>
      expect(dialog()?.textContent).toContain('No results for "rotation policy"'),
    );
  });

  it('keeps the last results when the box is emptied and typed in again', async () => {
    const { main } = await openSearch();
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    await eventually(() => expect(filterButton('All')?.textContent).toBe('All4'));
    type('');
    await eventually(() => expect(dialog()?.textContent).toContain('Go to'));
    // Recent and Go to have no counts
    expect(filterButton('All')?.textContent).toBe('All');
    const releaseSearch = main.hold('search.search');
    const releaseCounts = main.hold('search.counts');
    main.searchResults = RESULTS.slice(0, 1);
    type('n');
    // the last search's results, at once, while the new one waits
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    expect(filterButton('All')?.textContent).toBe('All4');
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(2));
    await eventually(() => expect(main.callsTo('search.counts')).toHaveLength(2));
    expect(optionTexts()).toHaveLength(4);
    expect(filterButton('All')?.textContent).toBe('All4');
    releaseSearch();
    releaseCounts();
    await eventually(() => expect(optionTexts()).toHaveLength(1));
  });

  it('opens the highlighted result with ↵, through useOpenEntity', async () => {
    const { app } = await openSearch();
    type('pkce');
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    key('ArrowDown');
    key('Enter');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/tsk_2`));
    await eventually(() => expect(dialog()).toBeNull());
  });

  it('does nothing on ↵ until the search of what is typed has landed', async () => {
    const { app, main } = await openSearch();
    // Recent and Go to are drawn, a row of them highlighted, while the first search runs
    await eventually(() => expect(dialog()?.textContent).toContain('Go to'));
    const release = main.hold('search.search');
    type('pkce');
    // drawn with what was typed, as it is between two real keys
    await new Promise((resolve) => setTimeout(resolve, 0));
    const before = app.path();
    key('Enter');
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(1));
    // nothing opened from the list that was drawn
    expect(dialog()).not.toBeNull();
    expect(app.path()).toBe(before);
    release();
    await eventually(() => expect(optionTexts()).toHaveLength(4));
    // nor once the results are in: that Enter is gone
    expect(dialog()).not.toBeNull();
    expect(app.path()).toBe(before);
    // with them drawn, ↵ opens the first
    key('Enter');
    await eventually(() => expect(dialog()).toBeNull());
    expect(app.path()).toContain(RESULTS[0].entity.id);
  });

  it('runs a Go to command', async () => {
    const { app } = await openSearch();
    await eventually(() => expect(optionTexts()).toContainEqual(expect.stringContaining('Notes')));
    options()
      .find((option) => option.textContent?.startsWith('Notes'))
      ?.click();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes`));
  });
});
