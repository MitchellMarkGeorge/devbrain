import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { NoteId, WorkspaceId } from '@common/ids';
import { TaskStatus, type NoteListItem, type SearchResult } from '@common/types';
import { queryClient } from '@renderer/ipc';
import { noteContentQuery } from '@renderer/features/notes/api/queries';
import { FakeMain, workspace } from './fake-main';
import { fakeCalendar, fakeEvent, FakeCalendar } from './fake-calendar';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, menuItem, rightClick, startApp, stopApps } from './harness';
import { parseDateString } from '@common/dates';

// The note page (/app/$workspaceId/notes/$noteId) over a fake main's notes: the title, pills,
// the body saved as it's typed, its tasks, and the "…" menu.

const WORK = 'wsp_work' as WorkspaceId;
const NOTE = 'nte_adr' as NoteId;

afterEach(() => stopApps());

const PROJECT = fakeProject('prj_auth', 'Auth Overhaul');
const LINKED = fakeTask('tsk_pkce', 'Implement PKCE flow', {
  status: TaskStatus.IN_PROGRESS,
  linkedNoteId: NOTE,
});
const OTHER = fakeTask('tsk_audit', 'Audit token storage');

function notePage(
  content = 'The implicit flow leaks tokens.',
  id: string = NOTE,
  note: Partial<NoteListItem> = {},
  before: (main: FakeMain) => void = () => {},
) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  const store = new FakeTasks(
    [{ ...LINKED }, { ...OTHER }],
    [PROJECT],
    [
      fakeNote(NOTE, 'Architecture ADR #4', {
        projectId: PROJECT.id,
        project: { id: PROJECT.id, title: PROJECT.title, color: PROJECT.color },
        ...note,
      }),
    ],
  );
  store.contents.set(NOTE, content);
  main.taskStores.set(WORK, store);
  before(main);
  const app = startApp(main, { url: `/app/${WORK}/notes/${id}` });
  return { main, app, store };
}

// the markdown of each save, in order
const savedTexts = (main: FakeMain) =>
  main.callsTo('notes.updateContent').map((call) => (call.input as { content: string }).content);

const editorOf = (container: HTMLElement) =>
  (
    container.querySelector('[role="textbox"][aria-label="Note"]') as HTMLElement & {
      editor: Editor;
    }
  ).editor;

// opens the Tasks popover from its pill; resolves to the list of its rows
async function openTasks(): Promise<HTMLElement> {
  const pill = () => document.querySelector('[data-testid="note-tasks-pill"]');
  await eventually(() => expect(pill()).not.toBeNull());
  click(pill());
  const list = () =>
    document.querySelector<HTMLElement>('[data-testid="note-tasks"] [data-task-id]');
  await eventually(() => expect(list()).not.toBeNull());
  return list()!.closest<HTMLElement>('[data-testid="note-tasks"]')!;
}

// whether `text` was on the page in the frame `testId` first appeared in
function firstFrameHas(container: HTMLElement, testId: string, text: string) {
  let seen: boolean | undefined;
  const observer = new MutationObserver(() => {
    const page = container.querySelector(`[data-testid="${testId}"]`);
    if (page && seen === undefined) seen = (page.textContent ?? '').includes(text);
  });
  observer.observe(container, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    return seen;
  };
}

describe('the note page', () => {
  it('shows the note, its pills, its body and its tasks, and records the view', async () => {
    const { main, app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    const page = app.container.querySelector('[data-testid="note-page"]')!;
    expect(page.querySelector('[aria-label="Title"]')!.textContent).toBe('Architecture ADR #4');
    // the page's heading holds the title's field, so the heading is named by the title
    const heading = page.querySelector('h1')!;
    expect(heading.querySelector('[role="textbox"][aria-label="Title"]')).not.toBeNull();
    expect(heading.hasAttribute('aria-label')).toBe(false);
    expect(heading.textContent).toBe('Architecture ADR #4');
    expect(page.textContent).toContain('Edited');
    await eventually(() => expect(page.textContent).toContain('0/1'));
    // its tasks are in the pill's popover, not under the editor
    expect(page.querySelector('[data-testid="note-tasks"]')).toBeNull();
    expect((await openTasks()).textContent).toContain('Implement PKCE flow');
    expect(main.callsTo('recents.recordView').map((call) => call.input)).toEqual([{ id: NOTE }]);
    expect(main.callsTo('tasks.list').at(-1)!.input).toMatchObject({ filter: { noteId: NOTE } });
  });

  it('says when it was edited, then its pills: the project first, its tasks as a progress pill', async () => {
    const { app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    const page = app.container.querySelector('[data-testid="note-page"]')!;
    expect(page.querySelector('[data-testid="note-meta"]')!.textContent).toMatch(/^Edited \S/);
    // the project's pill is in the row under the title, first
    const title = page.querySelector('[aria-label="Title"]')!;
    const project = byText(page, 'button', 'Auth Overhaul')!;
    expect(title.compareDocumentPosition(project) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(project.parentElement!.firstElementChild).toBe(project);
    // its one task, in progress: none of one done
    const tasks = () => page.querySelector<HTMLElement>('[data-testid="note-tasks-pill"]');
    await eventually(() => expect(tasks()?.textContent).toBe('0/1'));
    expect(tasks()!.getAttribute('aria-label')).toBe('Tasks, 0 of 1 done');
  });

  it('links a task, or the note itself, from “+ Link”', async () => {
    const { app } = notePage(undefined, NOTE, {}, (main) => {
      // no task made from it: no tasks pill, "+ Link" offers New and Link
      main.routes.set('tasks.list', () => [{ items: [], nextCursor: null }, []]);
    });
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    const page = app.container.querySelector('[data-testid="note-page"]')!;
    expect(page.querySelector('[data-testid="note-tasks-pill"]')).toBeNull();
    click(byText(page, 'button', 'Link'));
    await eventually(() =>
      expect(
        byText(document.body, '[role="menuitem"]', 'New task linked to this note'),
      ).not.toBeNull(),
    );
    expect(byText(document.body, '[role="menuitem"]', 'Link existing task')).not.toBeNull();
    expect(byText(document.body, '[role="menuitem"]', 'Link to')).not.toBeNull();
  });

  it("names the note's project from the note, though no picker lists it (completed)", async () => {
    const { app } = notePage(undefined, NOTE, {}, (main) =>
      // the pickers' list holds open projects only
      main.routes.set('projects.list', () => [{ items: [], nextCursor: null }, []]),
    );
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="note-page"]')?.textContent).toContain(
        'Auth Overhaul',
      ),
    );
  });

  it('shows not-found for a note that doesn’t exist, or an id of no note', async () => {
    const missing = notePage(undefined, 'nte_gone');
    await eventually(() => expect(missing.app.text()).toContain('There’s nothing here'));
    // "Go home" is Home, never the workspace's last page, which this page can be
    expect(byText(missing.app.container, 'a', 'Go home')?.getAttribute('href')).toMatch(
      new RegExp(`/app/${WORK}/home$`),
    );
    stopApps();
    const wrong = notePage(undefined, 'tsk_pkce');
    await eventually(() => expect(wrong.app.text()).toContain('There’s nothing here'));
  });

  it('renames the note as its title is left', async () => {
    const { main, app } = notePage();
    await eventually(() =>
      expect(app.container.querySelector('[aria-label="Title"]')).not.toBeNull(),
    );
    const title = app.container.querySelector<HTMLElement>('[aria-label="Title"]')!;
    title.focus();
    title.textContent = 'ADR #4: PKCE';
    title.dispatchEvent(new FocusEvent('blur'));
    title.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await eventually(() =>
      expect(main.callsTo('notes.update').map((call) => call.input)).toEqual([
        { id: NOTE, title: 'ADR #4: PKCE' },
      ]),
    );
  });

  it('saves the body as it is typed, without reading it back', async () => {
    const { main, app, store } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    const editor = editorOf(app.container);
    const reads = main.callsTo('notes.readContent').length;

    editor.chain().focus('end').insertContent(' one').run();
    await eventually(() => expect(savedTexts(main)).toEqual(['Draft one']));
    editor.chain().focus('end').insertContent(' two').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(savedTexts(main)).toEqual(['Draft one', 'Draft one two']));
    // each save reports the note, which refetches the note's rows, never its markdown: the save
    // wrote it to the cache
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(main.callsTo('notes.readContent')).toHaveLength(reads);
    expect(editor.getMarkdown()).toBe('Draft one two');
    expect(store.contents.get(NOTE)).toBe('Draft one two');
    expect(queryClient.getQueryData(noteContentQuery(NOTE).queryKey)).toBe('Draft one two');
  });

  it('keeps what was typed when a read of the file answers after a save', async () => {
    const { main, app, store } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    const editor = editorOf(app.container);
    const reads = main.callsTo('notes.readContent').length;

    // the markdown is read (nothing in the app reads it again today), and the answer held back
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    main.routes.set('notes.readContent', async () => {
      const read = store.contents.get(NOTE);
      await answered;
      return [read, []];
    });
    void queryClient.invalidateQueries();
    await eventually(() => expect(main.callsTo('notes.readContent')).toHaveLength(reads + 1));

    editor.chain().focus('end').insertContent(' one').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(savedTexts(main)).toEqual(['Draft one']));
    // once the page has drawn the save's text, the read answers "Draft", older than the save: the
    // save cancelled it
    await new Promise((resolve) => setTimeout(resolve, 20));
    answer();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Draft one');
  });

  // the save's timer would fire after main had closed this workspace for the other
  it('saves what is typed to this workspace before a switch opens another', async () => {
    const HOME = 'wsp_home' as WorkspaceId;
    const { main, app } = notePage('Draft', NOTE, {}, (fake) => {
      fake.workspaces.push(workspace(HOME, 'Home'));
    });
    await eventually(() => expect(app.text()).toContain('Draft'));
    editorOf(app.container).chain().focus('end').insertContent(' one').run();

    await app.router.navigate({ to: '/app/$workspaceId', params: { workspaceId: HOME } });

    await eventually(() => expect(main.callsTo('workspaces.open')).toHaveLength(1));
    const order = main.calls
      .filter(({ path }) => path === 'notes.updateContent' || path === 'workspaces.open')
      .map(({ path, open }) => `${path} in ${open}`);
    expect(order).toEqual([`notes.updateContent in ${WORK}`, `workspaces.open in ${WORK}`]);
    expect(savedTexts(main)).toEqual(['Draft one']);
  });

  it('shows the latest save when the note is opened again', async () => {
    const { main, app } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    const reads = main.callsTo('notes.readContent').length;
    // the save is still on its way when the note is opened again
    const release = main.hold('notes.updateContent');
    editorOf(app.container).chain().focus('end').insertContent(' one').run();

    // leaving saves what is pending
    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: WORK } });
    await eventually(() => expect(main.callsTo('notes.updateContent')).toHaveLength(1));
    await app.router.navigate({
      to: '/app/$workspaceId/notes/$noteId',
      params: { workspaceId: WORK, noteId: NOTE },
    });
    await eventually(() => expect(editorOf(app.container).getMarkdown()).toBe('Draft one'));
    release();
    expect(main.callsTo('notes.readContent')).toHaveLength(reads);
  });

  it('takes a change made elsewhere (the file edited on disk)', async () => {
    const { app, store } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    store.contents.set(NOTE, 'Edited in another app');
    await queryClient.invalidateQueries();
    await eventually(() =>
      expect(editorOf(app.container).getMarkdown()).toBe('Edited in another app'),
    );
  });

  it('takes a change made elsewhere back to a text it saved earlier', async () => {
    const { main, app, store } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    const editor = editorOf(app.container);

    editor.chain().focus('end').insertContent(' one').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(savedTexts(main)).toEqual(['Draft one']));
    editor.chain().focus('end').insertContent(' two').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(savedTexts(main)).toEqual(['Draft one', 'Draft one two']));
    await new Promise((resolve) => setTimeout(resolve, 50));

    // the file reverted on disk to the first save: a change from elsewhere, though the editor
    // saved that very text before
    store.contents.set(NOTE, 'Draft one');
    await queryClient.invalidateQueries();
    await eventually(() => expect(editor.getMarkdown()).toBe('Draft one'));
  });

  it('saves what is still pending when the window loses focus', async () => {
    const { main, app } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    editorOf(app.container).chain().focus('end').insertContent('!').run();
    window.dispatchEvent(new Event('blur'));
    await eventually(() => expect(main.callsTo('notes.updateContent')).toHaveLength(1));
  });

  it('never offers the note itself on "@", as nothing mentions itself', async () => {
    const { app } = notePage(undefined, NOTE, {}, (main) => {
      const found = (id: string, title: string) =>
        ({
          entityType: 'note',
          entity: { id, title, color: null },
          title,
          body: '',
          key: null,
          rank: -1,
        }) as unknown as SearchResult;
      main.searchResults = [found(NOTE, 'Architecture ADR #4'), found('nte_other', 'ADR #5')];
    });
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    editorOf(app.container).chain().focus('end').insertContent(' @adr').run();
    let menu: Element | null = null;
    await eventually(() => {
      menu = document.querySelector('[aria-label="Mention"]');
      expect(menu?.textContent ?? '').toContain('ADR #5');
    });
    expect(menu!.textContent).not.toContain('Architecture ADR #4');
  });

  it('says when a note on "@" last changed, counted from now, and names one without a title', async () => {
    const { app } = notePage('Draft', NOTE, {}, (main) => {
      main.searchResults = [
        {
          entityType: 'note',
          // changed two hours ago, whatever the time of day
          entity: { id: 'nte_other', title: '', updatedAt: new Date(Date.now() - 2 * 3_600_000) },
          title: '',
          body: '',
          key: null,
          rank: -1,
        } as unknown as SearchResult,
      ];
    });
    await eventually(() => expect(app.text()).toContain('Draft'));
    editorOf(app.container).chain().focus('end').insertContent(' @cool').run();
    await eventually(() =>
      expect(document.querySelector('[aria-label="Mention"] [role="option"]')?.textContent).toBe(
        'Untitled2h ago',
      ),
    );
  });

  it('creates a note from "@" in the note\'s project, and links it where it was typed', async () => {
    const { main, app } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    const editor = editorOf(app.container);
    editor.chain().focus('end').insertContent(' @New idea').run();
    // nothing matches, so the row is the only one
    await eventually(() =>
      expect(byText(document.body, '[role="option"]', 'Create note “New idea”')).not.toBeNull(),
    );
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    await eventually(() => expect(main.callsTo('notes.create')).toHaveLength(1));
    expect(main.callsTo('notes.create')[0].input).toEqual({
      title: 'New idea',
      projectId: PROJECT.id,
    });
    await eventually(() =>
      expect(editor.getMarkdown()).toMatch(/^Draft \[New idea\]\(devbrain:\/\/note\/nte_new\d+\)$/),
    );
  });

  it('opens New task on "/task", connected to the note and its project', async () => {
    const { main, app } = notePage('Draft');
    await eventually(() => expect(app.text()).toContain('Draft'));
    const editor = editorOf(app.container);
    editor.chain().focus('end').insertContent(' /task').run();
    await eventually(() => expect(byText(document.body, '[role="option"]', 'Task')).not.toBeNull());
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    // the line's text is the title; the note keeps its text, less the "/task"
    const title = () => document.querySelector<HTMLInputElement>('input[aria-label="Title"]');
    await eventually(() => expect(title()?.value).toBe('Draft'));
    expect(editor.getMarkdown()).toBe('Draft');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(title()!, 'Write the docs');
    title()!.dispatchEvent(new Event('input', { bubbles: true }));
    click(byText(document.body, 'button', 'Create task'));
    await eventually(() => expect(main.callsTo('tasks.create')).toHaveLength(1));
    expect(main.callsTo('tasks.create')[0].input).toMatchObject({
      title: 'Write the docs',
      projectId: PROJECT.id,
      linkedNoteId: NOTE,
    });
    // made, not linked in the text
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Draft');
  });

  it('shows the current title of a task its pills link to', async () => {
    const { app } = notePage(`See [Old title](devbrain://task/${OTHER.id})`);
    await eventually(() => expect(app.text()).toContain('Audit token storage'));
    expect(app.text()).not.toContain('Old title');
  });

  it('shows the note’s file in Finder from the menu', async () => {
    const { main, app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    click(document.querySelector('[aria-label="More actions"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Show in Finder')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Show in Finder'));
    await eventually(() =>
      expect(main.callsTo('notes.showInFolder').map((call) => call.input)).toEqual([{ id: NOTE }]),
    );
  });

  it('duplicates the note from the menu and opens the copy', async () => {
    const { main, app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    click(document.querySelector('[aria-label="More actions"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Duplicate')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Duplicate'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/nte_new2`));
    await eventually(() => expect(app.text()).toContain('Copy of Architecture ADR #4'));
    expect(main.callsTo('notes.duplicate').map((call) => call.input)).toEqual([{ id: NOTE }]);
  });

  it('copies the note as Markdown from the menu and says so', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    click(document.querySelector('[aria-label="More actions"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Copy as Markdown')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Copy as Markdown'));
    await eventually(() =>
      expect(writeText).toHaveBeenCalledWith(
        '# Architecture ADR #4\n\nThe implicit flow leaks tokens.\n',
      ),
    );
    await eventually(() => expect(document.body.textContent).toContain('Copied'));
  });

  it('moves the note to the trash and goes back to the notes', async () => {
    const { main, app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    click(document.querySelector('[aria-label="More actions"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Move to trash')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Move to trash'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes`));
    expect(main.callsTo('archive.archiveNote').map((call) => call.input)).toEqual([{ id: NOTE }]);
  });

  it('goes to the notes from the trash, not back to the note with a sheet it showed', async () => {
    const { app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    // from the tasks, to the note, where a task's sheet was shown and closed
    await app.router.navigate({ href: `/app/${WORK}/tasks` });
    await app.router.navigate({ href: `/app/${WORK}/notes/${NOTE}` });
    await app.router.navigate({ href: `/app/${WORK}/notes/${NOTE}?sheet=tsk_pkce` });
    await app.router.navigate({ href: `/app/${WORK}/notes/${NOTE}` });
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    click(document.querySelector('[aria-label="More actions"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Move to trash')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Move to trash'));
    // not one step back, which is the note again, in the trash, with the sheet open
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes`));
  });

  it('moves the note to the trash with ⌘⌫, the key its Move to trash shows', async () => {
    const { main, app } = notePage();
    await eventually(() => expect(app.text()).toContain('The implicit flow leaks tokens.'));
    click(document.querySelector('[aria-label="More actions"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Move to trash')?.textContent).toBe(
        'Move to trash⌘⌫',
      ),
    );
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await eventually(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Backspace',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes`));
    expect(main.callsTo('archive.archiveNote').map((call) => call.input)).toEqual([{ id: NOTE }]);
  });

  it('links an existing task from “+ Link”, the popover having New alone', async () => {
    const { main, app } = notePage();
    const list = await openTasks();
    const popup = list.closest('[role="dialog"]')!;
    expect(byText(popup, 'button', 'New')).not.toBeNull();
    expect(byText(popup, 'button', 'Link')).toBeNull();
    const page = app.container.querySelector('[data-testid="note-page"]')!;
    click(byText(page, 'button', 'Link'));
    const linkExisting = () => byText(document.body, '[role="menuitem"]', 'Link existing task');
    await eventually(() => expect(linkExisting()).not.toBeNull());
    click(linkExisting());
    const audit = () => byText(document.body, '[role="menuitem"]', 'Audit token storage');
    await eventually(() => expect(audit()).not.toBeNull());
    // the task already made from the note isn't offered again
    expect(byText(document.body, '[role="menuitem"]', 'Implement PKCE flow')).toBeNull();
    click(audit());
    await eventually(() =>
      expect(main.callsTo('tasks.updateLinks').map((call) => call.input)).toEqual([
        { id: OTHER.id, linkedNoteId: NOTE },
      ]),
    );
  });

  it('loads the task it links to before it draws, so its pill is there on the first frame', async () => {
    const { main, app } = notePage(undefined, NOTE, { linkedTaskId: OTHER.id });
    // read within the loader's wait (a local read is: nothing is held), so the page draws with it
    const seen = firstFrameHas(app.container, 'note-page', 'Audit token storage');
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="note-page"]')).not.toBeNull(),
    );
    expect(seen()).toBe(true);
    expect(main.callsTo('tasks.get').length).toBeGreaterThan(0);
  });

  it('loads the tasks made from it before it draws, so their pill is on the first frame', async () => {
    const { main, app } = notePage(undefined, NOTE, {});
    const pill = firstFrameHas(app.container, 'note-page', '0/1');
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="note-page"]')).not.toBeNull(),
    );
    expect(pill()).toBe(true);
    expect(main.callsTo('tasks.list').length).toBeGreaterThan(0);
  });

  it('opens a task’s menu on a right-click of its row, the row itself being the right-click area', async () => {
    const { main } = notePage();
    const list = await openTasks();
    const row = list.querySelector('[data-task-id="tsk_pkce"]')!;
    rightClick(row);
    const favorite = await menuItem('Favorite');
    // the trigger is the row, not a wrapper of its own around it
    expect(row.hasAttribute('data-popup-open')).toBe(true);
    click(favorite);
    await eventually(() =>
      expect(main.callsTo('tasks.setFavorite').map((call) => call.input)).toEqual([
        { id: 'tsk_pkce', favorite: true },
      ]),
    );
  });

  it('changes a task’s status from its row in the popover', async () => {
    const { main } = notePage();
    const list = await openTasks();
    click(list.querySelector('[data-task-id="tsk_pkce"] button[aria-label^="Status"]'));
    let completed: HTMLElement | null = null;
    await eventually(() => {
      completed = byText(document.body, '[role="menuitemradio"]', 'Completed');
      expect(completed).not.toBeNull();
    });
    click(completed);
    await eventually(() =>
      expect(main.callsTo('tasks.updateStatus').map((call) => call.input)).toEqual([
        { id: 'tsk_pkce', status: TaskStatus.COMPLETED },
      ]),
    );
  });

  it('opens a task made from it in the sheet beside the page, closing the popover, and Back closes it', async () => {
    const { app } = notePage();
    const list = await openTasks();
    const row = list.querySelector('[data-task-id="tsk_pkce"]')!;
    // the row is no button holding its status button: its title is the button that opens it,
    // and the status button is beside it
    expect(row.getAttribute('role')).toBeNull();
    const open = byText(row, 'button', 'Implement PKCE flow')!;
    expect(open.contains(row.querySelector('button[aria-label^="Status"]'))).toBe(false);
    click(open);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/${NOTE}?sheet=tsk_pkce`));
    await eventually(() =>
      expect(
        document.querySelector<HTMLInputElement>(
          '[data-testid="task-sheet"] textarea[aria-label="Title"]',
        )?.value,
      ).toBe('Implement PKCE flow'),
    );
    await eventually(() =>
      expect(
        document.querySelector('[data-testid="note-tasks-pill"]')?.hasAttribute('data-popup-open'),
      ).toBe(false),
    );
    // still on the note
    expect(app.container.querySelector('[data-testid="note-page"]')).not.toBeNull();
    app.router.history.back();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/${NOTE}`));
    // × closes it with an entry of its own, as on the board: Back shows the task again
    app.router.history.forward();
    const close = () =>
      document.querySelector<HTMLElement>('[data-testid="task-sheet"] button[aria-label="Close"]');
    await eventually(() => expect(close()).not.toBeNull());
    const entries = app.router.history.length;
    click(close());
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/${NOTE}`));
    expect(app.router.history.length).toBe(entries + 1);
    app.router.history.back();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes/${NOTE}?sheet=tsk_pkce`));
  });
});

// docs/calendar/occurrence-links.md, "Mentions": a note's link to one occurrence of a series
describe('a link to one occurrence in a note', () => {
  const START = new Date(2026, 5, 22, 9);
  const occurrence = new Date(2026, 5, 24, 9);
  const basic = (at: Date) =>
    at
      .toISOString()
      .replace(/\.\d{3}Z$/, 'Z')
      .replace(/[-:]/g, '');
  const withStandup =
    (exdates: Date[] = []) =>
    (main: FakeMain) =>
      main.calendarStores.set(
        WORK,
        new FakeCalendar(
          [fakeCalendar('cal_work', 'Work', { isPrimary: true })],
          [
            fakeEvent('evt_standup', 'Daily Standup', START, {
              recurrenceRule: 'RRULE:FREQ=DAILY',
              exdates,
            }),
          ],
        ),
      );
  const pillOf = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-entity-type="event"] button');

  it('names the occurrence by its day and opens it, read by its series and start', async () => {
    const { main, app } = notePage(
      `Agenda for [Standup](devbrain://event/evt_standup/${basic(occurrence)})`,
      NOTE,
      {},
      withStandup(),
    );
    await eventually(() => expect(pillOf(app.container)?.textContent).toBe('Daily StandupJun 24'));
    expect(main.callsTo('events.getInstance').at(-1)?.input).toEqual({
      eventId: 'evt_standup',
      originalStart: occurrence,
    });
    click(pillOf(app.container));
    await eventually(() => {
      const search = new URL(app.path(), 'http://x').searchParams;
      expect(search.get('sheet')).toBe('evt_standup');
      expect(search.get('originalStart')).toBe(occurrence.toISOString());
      expect(search.get('date')).toBe('2026-06-24');
    });
  });

  describe('of an all-day series, west of UTC', () => {
    // an all-day occurrence is identified by its day: `…/20260624` in the link
    const originalTz = process.env.TZ;
    beforeEach(() => {
      process.env.TZ = 'America/Los_Angeles';
    });
    afterEach(() => {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    });
    const localDay = (day: number) => new Date(2026, 5, day);
    const withFocusDays = (main: FakeMain) =>
      main.calendarStores.set(
        WORK,
        new FakeCalendar(
          [fakeCalendar('cal_work', 'Work', { isPrimary: true })],
          [
            fakeEvent('evt_focus', 'Focus day', localDay(22), {
              endAt: localDay(23),
              allDay: true,
              startDate: parseDateString('2026-06-22'),
              endDate: parseDateString('2026-06-23'),
              recurrenceRule: 'RRULE:FREQ=DAILY',
            }),
          ],
        ),
      );
    const opened = (app: { path(): string }) => new URL(app.path(), 'http://x').searchParams;

    it('shows the day on its pill and opens it on that day', async () => {
      const { app } = notePage(
        '[Focus](devbrain://event/evt_focus/20260624)',
        NOTE,
        {},
        withFocusDays,
      );
      await eventually(() => expect(pillOf(app.container)?.textContent).toBe('Focus dayJun 24'));
      click(pillOf(app.container));
      await eventually(() => {
        expect(opened(app).get('sheet')).toBe('evt_focus');
        expect(opened(app).get('originalStart')).toBe('2026-06-24');
        expect(opened(app).get('date')).toBe('2026-06-24');
      });
    });

    it('reads a link written as the day’s local midnight, before days had a form, as that day', async () => {
      const { app } = notePage(
        `[Focus](devbrain://event/evt_focus/${basic(localDay(24))})`,
        NOTE,
        {},
        withFocusDays,
      );
      await eventually(() => expect(pillOf(app.container)?.textContent).toBe('Focus dayJun 24'));
      expect(pillOf(app.container)?.hasAttribute('data-cancelled')).toBe(false);
      click(pillOf(app.container));
      await eventually(() => {
        expect(opened(app).get('date')).toBe('2026-06-24');
        expect(opened(app).get('originalStart')).toBe('2026-06-24');
      });
    });
  });

  it('shows a cancelled occurrence as cancelled', async () => {
    const { app } = notePage(
      `[Standup](devbrain://event/evt_standup/${basic(occurrence)})`,
      NOTE,
      {},
      withStandup([occurrence]),
    );
    await eventually(() => expect(pillOf(app.container)?.textContent).toBe('Daily StandupJun 24'));
    expect(pillOf(app.container)?.hasAttribute('data-cancelled')).toBe(true);
  });
});
