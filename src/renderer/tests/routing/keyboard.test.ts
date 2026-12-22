import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { FakeMain, workspace } from './fake-main';
import { eventually, startApp, stopApps } from './harness';

// The keyboard layer as the app mounts it: the default keymap's app-wide keys in a workspace.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

function key(key: string, options: KeyboardEventInit = {}) {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  );
}

async function onWorkHome() {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  const app = startApp(main, { url: `/app/${WORK}/home` });
  await eventually(() => expect(app.text()).toContain('Work recents.list'));
  return app;
}

describe('the app-wide keys', () => {
  it('go to a page with G and a letter', async () => {
    const app = await onWorkHome();
    key('g');
    key('t');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    key('g');
    key('n');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes`));
    for (const [letter, page] of [
      ['i', 'settings/integrations'],
      ['s', 'settings/general'],
      ['x', 'trash'],
    ]) {
      key('g');
      key(letter);
      await eventually(() => expect(app.path()).toBe(`/app/${WORK}/${page}`));
    }
  });

  it('leave what had focus when going to a page, so no focus ring is left behind', async () => {
    const app = await onWorkHome();
    // what stays mounted across pages: the title bar's search field, focused by a click on it
    const search = app.container.querySelector<HTMLElement>('[data-testid="title-bar-search"]')!;
    search.focus();
    expect(document.activeElement).toBe(search);
    key('g');
    key('t');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    expect(document.activeElement).toBe(document.body);
  });

  it('show the shortcuts with ?, listing the keys that work', async () => {
    await onWorkHome();
    key('?', { shiftKey: true });
    await eventually(() => expect(document.body.textContent).toContain('Keyboard shortcuts'));
    expect(document.body.textContent).toContain('Go to Tasks');
    expect(document.body.textContent).toContain('Search');
    expect(document.body.textContent).toContain('New note');
  });

  it('step back and forward through the history with ⌘[ and ⌘]', async () => {
    const app = await onWorkHome();
    key('g');
    key('t');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    key('[', { metaKey: true });
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/home`));
    key(']', { metaKey: true });
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    // with nowhere further to go, the key does nothing
    key(']', { metaKey: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(app.path()).toBe(`/app/${WORK}/tasks`);
  });

  it('open New project with ⇧P', async () => {
    await onWorkHome();
    key('P', { shiftKey: true });
    // the sidebar's drawer is a dialog too: the one named New project
    await eventually(() =>
      expect(document.querySelector('[role="dialog"][aria-label="New project"]')).not.toBeNull(),
    );
  });

  it('toggle the sidebar with ⌘\\', async () => {
    await onWorkHome();
    // the test window is compact, where the sidebar rests hidden: ⌘\ opens it as a drawer
    // the drawer is kept mounted while closed, so a peek opens at once
    const drawer = () => document.querySelector('[aria-label="Sidebar"][data-open]');
    expect(drawer()).toBeNull();
    key('\\', { metaKey: true });
    await eventually(() => expect(drawer()).not.toBeNull());
  });
});
