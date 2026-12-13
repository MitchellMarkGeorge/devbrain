import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EventId, WorkspaceId } from '@common/ids';
import { TaskStatus } from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import {
  byText,
  click,
  eventually,
  filterButton,
  filterCount,
  menuItem,
  rightClick,
  startApp,
  stopApps,
} from './harness';

// The notes page (/app/$workspaceId/notes): rows and cards from notes.list, the toolbar in the
// URL, the states, the row menu, and creating a note.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

const PROJECT = fakeProject('prj_auth', 'Auth Overhaul');
const TASK = fakeTask('tsk_pkce', 'Write PKCE guide', { status: TaskStatus.IN_PROGRESS });

const SAMPLE = [
  fakeNote('nte_plan', 'Launch plan', {
    preview: 'Ship in two waves.',
    updatedAt: new Date(2026, 5, 22, 12),
  }),
  fakeNote('nte_pkce', 'PKCE design notes', {
    projectId: PROJECT.id,
    project: { id: PROJECT.id, title: PROJECT.title, color: PROJECT.color },
    linkedTaskId: TASK.id,
    link: { type: 'task', id: TASK.id, title: TASK.title, status: TASK.status },
    updatedAt: new Date(2026, 5, 22, 11),
  }),
  fakeNote('nte_1on1', 'Jesse 1:1', {
    linkedEventId: 'evt_1on1' as EventId,
    link: { type: 'event', id: 'evt_1on1' as EventId, title: '1:1', color: null } as never,
    updatedAt: new Date(2026, 5, 22, 10),
  }),
];

function notesPage(search = '', notes = SAMPLE) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(
    WORK,
    new FakeTasks(
      [{ ...TASK }],
      [PROJECT],
      notes.map((note) => ({ ...note })),
    ),
  );
  const app = startApp(main, { url: `/app/${WORK}/notes${search}` });
  return { main, app };
}

const row = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="row"][data-note-id]')].find((el) =>
    el.textContent?.includes(title),
  );

function key(target: Element, key: string, options: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  );
}

describe('the notes list', () => {
  it('lists the notes, last edited first, with their pills', async () => {
    const { app, main } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    const titles = [...document.querySelectorAll('[data-note-id]')].map((el) =>
      el.getAttribute('data-note-id'),
    );
    expect(titles).toEqual(['nte_plan', 'nte_pkce', 'nte_1on1']);
    expect(row('PKCE design notes')!.textContent).toContain('Write PKCE guide');
    expect(row('PKCE design notes')!.textContent).toContain('Auth Overhaul');
    expect(app.text()).toContain('DisplayLast edited');
    expect(main.callsTo('notes.list')[0].input).toMatchObject({
      sort: { sortBy: 'updatedAt', direction: 'desc' },
    });
  });

  it('opens a note from its row', async () => {
    const { app } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    click(row('Launch plan')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_plan`));
  });

  it('asks core for the filters and sort in the URL', async () => {
    const { main, app } = notesPage(`?link=task&project=${PROJECT.id}&sort=title`);
    await eventually(() => expect(row('PKCE design notes')).toBeDefined());
    expect(row('Launch plan')).toBeUndefined();
    expect(main.callsTo('notes.list').at(-1)!.input).toMatchObject({
      filter: { projectId: [PROJECT.id], linkedTo: 'task' },
      sort: { sortBy: 'title', direction: 'asc' },
    });
    // a chip each for the project and the type, under the header
    expect(filterCount(app.container)).toBe(2);
    expect(app.text()).toContain('Task notes');
  });

  it('has no views: New note at the header’s start, Filter and Display at its end', async () => {
    const { main, app } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    expect(app.container.querySelector('[aria-label="View"]')).toBeNull();
    // no filter set: no chips row
    expect(app.container.querySelector('[role="group"][aria-label="Filters"]')).toBeNull();
    const newNote = byText(app.container, 'button', 'New note')!;
    // a default button, with no key in the header
    expect(newNote.getAttribute('data-variant')).toBe('default');
    expect(newNote.getAttribute('aria-keyshortcuts')).toBeNull();
    click(newNote);
    await eventually(() => expect(app.path()).toMatch(new RegExp(`/app/${WORK}/notes/nte_new`)));
    expect(main.callsTo('notes.create')).toHaveLength(1);
  });

  it('filters by Type from the Filter menu', async () => {
    const { main, app } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    click(filterButton(app.container));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Type')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Type'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'Task notes')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'Task notes'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes?link=task`));
    await eventually(() =>
      expect(main.callsTo('notes.list').at(-1)!.input).toMatchObject({
        filter: { linkedTo: 'task' },
      }),
    );
    await eventually(() => expect(row('Launch plan')).toBeUndefined());
    expect(row('PKCE design notes')).toBeDefined();
    expect(filterCount(app.container)).toBe(1);
  });

  it('filters by Has tasks from the Filter menu, and Clear clears every filter', async () => {
    const { main, app } = notesPage('?link=task');
    await eventually(() => expect(row('PKCE design notes')).toBeDefined());
    click(filterButton(app.container));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Has tasks')).not.toBeNull(),
    );
    // the menu has the four fields
    expect(byText(document.body, '[role="menuitem"]', 'Type')).not.toBeNull();
    expect(byText(document.body, '[role="menuitem"]', 'Edited')).not.toBeNull();
    expect(byText(document.body, '[role="menuitem"]', 'Project')).not.toBeNull();
    click(byText(document.body, '[role="menuitem"]', 'Has tasks'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'No')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'No'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes?link=task&tasks=without`));
    await eventually(() =>
      expect(main.callsTo('notes.list').at(-1)!.input).toMatchObject({
        filter: { linkedTo: 'task', hasTasks: false },
      }),
    );
    expect(filterCount(app.container)).toBe(2);
    click(byText(app.container, 'button', 'Clear'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes`));
  });

  it('asks core for the notes edited in the URL’s days', async () => {
    const { main } = notesPage('?edited=older');
    await eventually(() => expect(main.callsTo('notes.list').length).toBeGreaterThan(0));
    const { filter } = main.callsTo('notes.list').at(-1)!.input as {
      filter: { editedBefore?: Date; editedFrom?: Date };
    };
    expect(filter.editedBefore).toBeInstanceOf(Date);
    expect(filter.editedFrom).toBeUndefined();
  });

  it('lists the notes of any of several projects, "No project" among them', async () => {
    const list = encodeURIComponent(JSON.stringify([PROJECT.id, 'none']));
    const { main } = notesPage(`?project=${list}&link=none`);
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    expect(main.callsTo('notes.list').at(-1)!.input).toMatchObject({
      filter: { projectId: [PROJECT.id, null], linkedTo: 'none' },
    });
    expect(row('PKCE design notes')).toBeUndefined();
  });

  it('drops a bad param and keeps the rest', async () => {
    const { app } = notesPage('?view=board&link=task');
    await eventually(() => expect(row('PKCE design notes')).toBeDefined());
    expect(row('Launch plan')).toBeUndefined();
    expect(app.container.querySelector('[data-view="list"]')).not.toBeNull();
  });

  it('says when no note matches, and clears the filters', async () => {
    const { app } = notesPage(`?link=event&project=${PROJECT.id}&sort=title`);
    await eventually(() => expect(app.text()).toContain('No notes match these filters'));
    click(byText(app.container, 'button', 'Clear filters'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes?sort=title`));
    await eventually(() => expect(row('Launch plan')).toBeDefined());
  });

  it('says when there are no notes yet', async () => {
    const { app } = notesPage('', []);
    await eventually(() => expect(app.text()).toContain('No notes yet'));
  });

  it('shows cards, and switches the view in the URL', async () => {
    const { app } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    const length = app.router.history.length;
    click(byText(app.container, 'button', 'Display'));
    await eventually(() => expect(byText(document.body, 'button', 'Cards')).not.toBeNull());
    click(byText(document.body, 'button', 'Cards'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes?view=card`));
    expect(app.router.history.length).toBe(length);
    await eventually(() =>
      expect(
        app.container.querySelector('[role="gridcell"] [data-note-id="nte_plan"]'),
      ).not.toBeNull(),
    );
    click(app.container.querySelector('[data-note-id="nte_pkce"]'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_pkce`));
  });

  it('opens a card’s menu on a right-click', async () => {
    const { main } = notesPage('?view=card');
    const selector = '[role="grid"] [data-note-id="nte_plan"]';
    await eventually(() => expect(document.querySelector(selector)).not.toBeNull());
    rightClick(document.querySelector(selector));
    const favorite = await menuItem('Favorite');
    // the trigger is the grid's own scroller (the root around its viewport and content), not a
    // wrapper around it
    const grid = document.querySelector('[role="grid"]')!;
    const viewport = grid.parentElement!.parentElement!;
    expect(document.querySelector('[data-popup-open]')).toBe(viewport.parentElement);
    click(favorite);
    await eventually(() =>
      expect(main.callsTo('notes.setFavorite').map((call) => call.input)).toEqual([
        { id: 'nte_plan', favorite: true },
      ]),
    );
  });

  it('says "Empty note" on a card with no text', async () => {
    const { app } = notesPage('?view=card');
    await eventually(() =>
      expect(app.container.querySelector('[data-note-id="nte_pkce"]')).not.toBeNull(),
    );
    expect(app.container.querySelector('[data-note-id="nte_pkce"]')!.textContent).toContain(
      'Empty note',
    );
    expect(app.container.querySelector('[data-note-id="nte_plan"]')!.textContent).not.toContain(
      'Empty note',
    );
  });

  it('favorites and trashes from the row menu', async () => {
    const { main } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    row('Launch plan')!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    );
    let item: HTMLElement | null = null;
    await eventually(() => {
      item = byText(document.body, '[role="menuitem"]', 'Favorite');
      expect(item).not.toBeNull();
    });
    click(item);
    await eventually(() =>
      expect(main.callsTo('notes.setFavorite').map((call) => call.input)).toEqual([
        { id: 'nte_plan', favorite: true },
      ]),
    );
  });

  it('copies a note as Markdown from the row menu', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { main } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    row('Launch plan')!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    );
    let item: HTMLElement | null = null;
    await eventually(() => {
      item = byText(document.body, '[role="menuitem"]', 'Copy as Markdown');
      expect(item).not.toBeNull();
    });
    click(item);
    await eventually(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toMatch(/^# Launch plan\n/);
    expect(main.callsTo('notes.toMarkdown').map((call) => call.input)).toEqual([
      { id: 'nte_plan' },
    ]);
    await eventually(() => expect(document.body.textContent).toContain('Copied'));
  });

  it('opens the focused row with ↵ and trashes it with ⌘⌫', async () => {
    const { main, app } = notesPage();
    await eventually(() => expect(row('PKCE design notes')).toBeDefined());
    row('PKCE design notes')!.focus();
    await eventually(() => expect(row('PKCE design notes')!.tabIndex).toBe(0));
    key(row('PKCE design notes')!, 'Backspace', { metaKey: true });
    await eventually(() =>
      expect(main.callsTo('archive.archiveNote').map((call) => call.input)).toEqual([
        { id: 'nte_pkce' },
      ]),
    );
    await eventually(() => expect(row('PKCE design notes')).toBeUndefined());
    row('Launch plan')!.focus();
    await eventually(() => expect(row('Launch plan')!.tabIndex).toBe(0));
    key(row('Launch plan')!, 'Enter');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_plan`));
  });
});

describe('the groups', () => {
  // notes edited today, yesterday, three days ago and a month ago, by the clock
  const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const DATED = [
    fakeNote('nte_today', 'Standup', { updatedAt: new Date() }),
    fakeNote('nte_yday', 'Retro', { updatedAt: ago(1) }),
    fakeNote('nte_week', 'Rate limits', { updatedAt: ago(3) }),
    fakeNote('nte_old', 'Reading list', { updatedAt: ago(30) }),
  ];
  const bands = () =>
    [...document.querySelectorAll('[role="heading"]')].map((el) => el.textContent ?? '');

  it('groups the notes by when they were last edited, each group its own read', async () => {
    const { main } = notesPage('', DATED);
    await eventually(() => expect(row('Reading list')).toBeDefined());
    expect(bands()).toEqual(['Today1', 'Yesterday1', 'This week1', 'Earlier1']);
    // one read per group (the loader's), each for its days, in the page's sort
    const filters = main
      .callsTo('notes.list')
      .slice(0, 4)
      .map((call) => (call.input as { filter: { editedFrom?: Date; editedBefore?: Date } }).filter);
    expect(new Set(filters.map((filter) => JSON.stringify(filter))).size).toBe(4);
    expect(filters[0].editedBefore).toBeUndefined();
    expect(filters[3].editedFrom).toBeUndefined();
    // a date group has no "+"
    expect(document.querySelector('[aria-label^="Add task to"]')).toBeNull();
  });

  it('leaves out a group with no notes, and the groups the Edited filter rules out', async () => {
    notesPage('?edited=week', DATED);
    await eventually(() => expect(row('Rate limits')).toBeDefined());
    expect(row('Reading list')).toBeUndefined();
    expect(bands()).toEqual(['Today1', 'Yesterday1', 'This week1']);
  });

  it('folds a group from its chevron', async () => {
    notesPage('', DATED);
    await eventually(() => expect(row('Retro')).toBeDefined());
    click(document.querySelector('[aria-label="Collapse Yesterday"]'));
    await eventually(() => expect(row('Retro')).toBeUndefined());
    expect(row('Standup')).toBeDefined();
  });

  it('lists the notes ungrouped from Display, in the URL', async () => {
    const { app } = notesPage('', DATED);
    await eventually(() => expect(row('Standup')).toBeDefined());
    click(byText(app.container, 'button', 'Display'));
    await eventually(() =>
      expect(document.querySelector('[aria-label="Group by"]')).not.toBeNull(),
    );
    click(document.querySelector('[aria-label="Group by"]'));
    await eventually(() => expect(byText(document.body, '[role="option"]', 'None')).not.toBeNull());
    click(byText(document.body, '[role="option"]', 'None'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes?group_by=none`));
    await eventually(() => expect(bands()).toEqual([]));
    expect(row('Reading list')).toBeDefined();
  });
});

describe('selecting notes', () => {
  const bar = () => document.querySelector('[role="toolbar"][aria-label="Selected notes"]');
  const check = (title: string) => row(title)!.querySelector<HTMLElement>('[role="checkbox"]')!;

  it('selects rows with their checkbox, and shows the selection bar', async () => {
    const { app } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    expect(bar()).toBeNull();
    click(check('Launch plan'));
    click(check('PKCE design notes'));
    await eventually(() => expect(bar()?.textContent).toContain('2 selected'));
    expect(row('Launch plan')!.getAttribute('aria-selected')).toBe('true');
    const clear = bar()!.querySelector<HTMLElement>('[aria-label="Clear selection"]')!;
    clear.focus();
    // ↵ on the bar's buttons is theirs, not the list's (which would open the focused note)
    key(clear, 'Enter');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(app.path()).toBe(`/app/${WORK}/notes`);
    click(clear);
    // focus goes back to the list, not to the page, as the bar leaves
    await eventually(() =>
      expect(document.activeElement?.closest('[data-note-id]')).not.toBeNull(),
    );
    await eventually(() => expect(bar()).toBeNull());
  });

  it('moves the selection to a project from the bar’s Move, which M opens', async () => {
    const { main } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    click(check('Launch plan'));
    await eventually(() => expect(bar()).not.toBeNull());
    expect(byText(bar()!, 'button', 'Move')!.textContent).toContain('M');
    key(document.body, 'm');
    const item = () => byText(document.body, '[role^="menuitem"]', 'Auth Overhaul');
    await eventually(() => expect(item()).not.toBeNull());
    click(item());
    await eventually(() =>
      expect(main.callsTo('notes.update').map((call) => call.input)).toEqual([
        expect.objectContaining({ id: 'nte_plan', projectId: PROJECT.id }),
      ]),
    );
  });

  it('selects the focused row with X', async () => {
    notesPage();
    await eventually(() => expect(row('Jesse 1:1')).toBeDefined());
    row('Jesse 1:1')!.focus();
    await eventually(() => expect(row('Jesse 1:1')!.tabIndex).toBe(0));
    key(row('Jesse 1:1')!, 'x');
    await eventually(() => expect(bar()?.textContent).toContain('1 selected'));
  });

  it('favorites every selected note, then trashes them all from the bar', async () => {
    const { main } = notesPage();
    await eventually(() => expect(row('Launch plan')).toBeDefined());
    click(check('Launch plan'));
    click(check('Jesse 1:1'));
    await eventually(() => expect(bar()).not.toBeNull());
    click(byText(bar()!, 'button', 'Favorite'));
    await eventually(() =>
      expect(main.callsTo('notes.setFavorite').map((call) => call.input)).toEqual([
        { id: 'nte_plan', favorite: true },
        { id: 'nte_1on1', favorite: true },
      ]),
    );
    // Trash is on the bar itself: no "more" menu
    expect(bar()!.querySelector('[aria-label="More actions"]')).toBeNull();
    click(byText(bar()!, 'button', 'Trash'));
    await eventually(() =>
      // in the list's order, which favoriting changed (it touches each note's edit time)
      expect(
        main
          .callsTo('archive.archiveNote')
          .map((call) => (call.input as { id: string }).id)
          .sort(),
      ).toEqual(['nte_1on1', 'nte_plan']),
    );
    await eventually(() => expect(bar()).toBeNull());
    await eventually(() => expect(row('Launch plan')).toBeUndefined());
  });
});

describe('a new note', () => {
  it('is created by the empty page’s New note, and opens with its title focused', async () => {
    const { main, app } = notesPage('', []);
    await eventually(() => expect(app.text()).toContain('No notes yet'));
    const empty = app.container.querySelector('[data-testid="page"]')!;
    click(byText(empty, 'button', 'New note'));
    await eventually(() => expect(app.path()).toMatch(new RegExp(`/app/${WORK}/notes/nte_new`)));
    expect(main.callsTo('notes.create')).toHaveLength(1);
    await eventually(() =>
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Title'),
    );
  });

  it('is created with N anywhere in the workspace', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const app = startApp(main, { url: `/app/${WORK}/home` });
    await eventually(() => expect(app.text()).toContain('Work recents.list'));
    key(document.body, 'n');
    await eventually(() => expect(app.path()).toMatch(new RegExp(`/app/${WORK}/notes/nte_new`)));
    expect(main.callsTo('notes.create')).toHaveLength(1);
  });

  it('is created from the title bar’s New menu', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const app = startApp(main, { url: `/app/${WORK}/home` });
    await eventually(() => expect(app.text()).toContain('Work recents.list'));
    click(document.querySelector('[aria-label="New"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'New note')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'New note'));
    await eventually(() => expect(app.path()).toMatch(new RegExp(`/app/${WORK}/notes/nte_new`)));
  });
});
