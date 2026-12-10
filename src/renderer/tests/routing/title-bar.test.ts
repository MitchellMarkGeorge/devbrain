import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { FakeMain, workspace } from './fake-main';
import { byText, click, eventually, startApp, stopApps } from './harness';

// The window's title bar in a workspace: the search field showing the page's title (and opening
// search), and New's menu. The workspace menu is at the top of the sidebar, not in the title bar.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

async function onWorkHome() {
  const main = new FakeMain([workspace(WORK, 'Work'), workspace('wsp_home', 'Home')], WORK);
  const app = startApp(main, { url: `/app/${WORK}/home` });
  await eventually(() => expect(app.text()).toContain('Work recents.list'));
  return { main, app };
}

const field = () => document.querySelector<HTMLElement>('button[aria-label="Search"]');
const dialogLabelled = (label: string) =>
  document.querySelector(`[role="dialog"][aria-label="${label}"]`);
const menuItem = (text: string) => byText(document.body, '[role="menuitem"]', text);

describe('the title bar', () => {
  it('shows the page’s title in the search field, following the page', async () => {
    const { app } = await onWorkHome();
    await eventually(() => expect(field()?.textContent).toContain('Home'));
    click(byText(app.container, 'nav[aria-label="Main"] a', 'Tasks'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    await eventually(() => expect(field()?.textContent).toContain('Tasks'));
    expect(field()?.textContent).not.toContain('Home');
  });

  it('names the window after the page, following it', async () => {
    const { app } = await onWorkHome();
    await eventually(() => expect(document.title).toBe('Home'));
    click(byText(app.container, 'nav[aria-label="Main"] a', 'Tasks'));
    await eventually(() => expect(document.title).toBe('Tasks'));
  });

  it('names the field’s shortcut for the platform: Meta+K on macOS, Control+K elsewhere', async () => {
    await onWorkHome();
    expect(field()?.getAttribute('aria-keyshortcuts')).toBe('Meta+K');
    stopApps();
    for (const platform of ['windows', 'linux'] as const) {
      const main = new FakeMain([workspace(WORK, 'Work')], WORK);
      const app = startApp(main, { url: `/app/${WORK}/home`, platform });
      await eventually(() => expect(app.text()).toContain('Work recents.list'));
      expect(field()?.getAttribute('aria-keyshortcuts')).toBe('Control+K');
      expect(field()?.textContent).toContain('Ctrl+K');
      stopApps();
    }
  });

  it('opens search from the field', async () => {
    await onWorkHome();
    click(field());
    await eventually(() => expect(dialogLabelled('Search')).not.toBeNull());
  });

  it('opens New task, New note, New project and New event from New, in that order', async () => {
    const { main } = await onWorkHome();
    click(document.querySelector('[aria-label="New"]'));
    await eventually(() => expect(menuItem('New task')).not.toBeNull());
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((item) =>
      item.textContent?.replace(/[cn]$/, ''),
    );
    expect(items).toEqual(['New task', 'New note', 'New project', 'New event']);
    // their keys, as typed: c and n alone, not Shift and the letter
    expect(menuItem('New task')?.textContent).toMatch(/c$/);
    expect(menuItem('New note')?.textContent).toMatch(/n$/);
    click(menuItem('New task'));
    await eventually(() => expect(dialogLabelled('New task')).not.toBeNull());
    expect(main.callsTo('notes.create')).toHaveLength(0);
  });

  it('opens the workspace menu from the workspace at the top of the sidebar', async () => {
    await onWorkHome();
    const sidebar = document.querySelector('nav[aria-label="Main"]')!;
    click(sidebar.querySelector('[aria-label="Workspace: Work"]'));
    await eventually(() => expect(menuItem('New workspace…')).not.toBeNull());
    expect(document.body.textContent).toContain('Home');
  });

  it('keeps the workspace out of the title bar, and search and New out of the sidebar', async () => {
    await onWorkHome();
    const sidebar = document.querySelector('nav[aria-label="Main"]')!;
    expect(document.querySelectorAll('[aria-label^="Workspace:"]')).toHaveLength(1);
    expect(sidebar.querySelector('[aria-label^="Workspace:"]')).not.toBeNull();
    expect(sidebar.querySelector('[aria-label="Search"]')).toBeNull();
    expect(sidebar.querySelector('[aria-label="New"]')).toBeNull();
  });
});
