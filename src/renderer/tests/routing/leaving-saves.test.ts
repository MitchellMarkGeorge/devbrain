import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { WorkspaceId } from '@common/ids';
import { FakeMain, wasRefused, workspace } from './fake-main';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { eventually, startApp, stopApps, type App } from './harness';

// A save made as its page goes reaches the page's own workspace, though the URL names another (or
// none) by then: it is made with the workspace's client (useWorkspaceApi, docs/ipc/design.md, "The
// workspace a call is for").

const WORK = 'wsp_work' as WorkspaceId;
const HOME = 'wsp_home' as WorkspaceId;

afterEach(() => stopApps());

function appOn(page: string) {
  const main = new FakeMain([workspace(WORK, 'Work'), workspace(HOME, 'Home')], WORK);
  const store = new FakeTasks(
    [fakeTask('tsk_a', 'A task', { description: 'Draft' })],
    [fakeProject('prj_a', 'A project', { description: 'Draft' })],
    [fakeNote('nte_a', 'A note')],
  );
  store.contents.set('nte_a' as never, 'Draft');
  main.taskStores.set(WORK, store);
  return { main, app: startApp(main, { url: `/app/${WORK}/${page}` }) };
}

const toHome = (app: App) =>
  app.router.navigate({ to: '/app/$workspaceId/trash', params: { workspaceId: HOME } });
const toCreateWorkspace = (app: App) => app.router.navigate({ to: '/workspaces/new' });

const editorIn = (app: App) =>
  app.container.querySelector<HTMLElement & { editor?: Editor }>('.tiptap[contenteditable="true"]')
    ?.editor;

describe.each([
  ['a switch', toHome],
  ['going to Create workspace', toCreateWorkspace],
])('on %s', (_, leave) => {
  it.each([
    ['a note', 'notes/nte_a', 'notes.updateContent'],
    ["a task's description", 'tasks/tsk_a', 'tasks.update'],
    ["a project's description", 'projects/prj_a', 'projects.update'],
  ])('what was just typed in %s is saved', async (_name, page, route) => {
    const { main, app } = appOn(page);
    await eventually(() => expect(editorIn(app)).toBeDefined());
    editorIn(app)!.chain().focus('end').insertContent(' and more').run();
    expect(main.callsTo(route)).toEqual([]);

    await leave(app);
    await eventually(() => expect(main.callsTo(route)).toHaveLength(1));
    const [save] = main.callsTo(route);
    expect(save).toMatchObject({ workspaceId: WORK, open: WORK });
    expect(JSON.stringify(save.input)).toContain('Draft and more');
    expect(wasRefused(save)).toBe(false);
  });
});

describe('a title left as a switch starts', () => {
  it.each([
    ['a note', 'notes/nte_a', 'notes.update'],
    ['a task', 'tasks/tsk_a', 'tasks.update'],
    ['a project', 'projects/prj_a', 'projects.update'],
    ["a task's sheet", 'tasks?view=board&sheet=tsk_a', 'tasks.update'],
    ["a note's sheet", 'tasks/tsk_a?sheet=nte_a', 'notes.update'],
  ])('is saved for %s', async (_name, page, route) => {
    const { main, app } = appOn(page);
    const title = () =>
      app.container.ownerDocument.querySelector<HTMLElement>(
        page.includes('sheet=')
          ? 'textarea[aria-label="Title"]'
          : '[contenteditable][aria-label="Title"], [contenteditable][aria-label="Name"]',
      );
    await eventually(() => expect(title()).not.toBeNull());
    const field = title()!;
    field.focus();
    if (field instanceof HTMLTextAreaElement) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        field,
        'Renamed',
      );
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    } else field.textContent = 'Renamed';

    // the old workspace is still open, and the URL names the next one, when the browser blurs it
    const release = main.hold('open');
    const navigation = toHome(app);
    await eventually(() => expect(main.events.at(-1)).toEqual({ id: WORK, opening: HOME }));
    field.blur();
    await eventually(() => expect(main.callsTo(route)).toHaveLength(1));
    release();
    await navigation;
    expect(main.callsTo(route)[0]).toMatchObject({
      input: { title: 'Renamed' },
      workspaceId: WORK,
      open: WORK,
    });
  });
});
