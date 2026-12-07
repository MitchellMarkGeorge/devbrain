import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { FakeMain, workspace } from './fake-main';
import { byText, click, eventually, splashOf, startApp, stopApps, watchDom } from './harness';

// Onboarding, creating and adding workspaces, and opens that fail (docs/renderer/routing.md).

const WORK = 'wsp_work' as WorkspaceId;
const HOME = 'wsp_home' as WorkspaceId;

afterEach(() => stopApps());

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('onboarding', () => {
  it('Welcome lists the workspaces most recently opened first; picking one opens it', async () => {
    const main = new FakeMain([
      workspace(WORK, 'Work', { lastOpenedAt: 1_000 }),
      workspace(HOME, 'Home', { lastOpenedAt: 2_000 }),
    ]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Recent workspaces'));
    const names = [...app.container.querySelectorAll('[role="group"] button')].map(
      (button) => button.textContent,
    );
    expect(names[0]).toContain('Home');
    expect(names[1]).toContain('Work');

    click(byText(app.container, 'button', 'Work'));
    await eventually(() => expect(app.text()).toContain('Work recents.list'));
    expect(app.path()).toBe(`/app/${WORK}/home`);
    expect(main.open).toBe(WORK);
  });

  it('Choose workspace lists every workspace, a page at a time', async () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      workspace(`wsp_${String(i).padStart(2, '0')}`, `Space ${i}`),
    );
    const main = new FakeMain(many);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('All workspaces'));
    click(byText(app.container, 'a', 'All workspaces'));
    await eventually(() => expect(app.text()).toContain('Choose a workspace'));
    expect(app.text()).toContain('Space 19');
    expect(app.text()).not.toContain('Space 20');
    click(byText(app.container, 'button', 'Show More'));
    await eventually(() => expect(app.text()).toContain('Space 24'));

    click(byText(app.container, 'button', 'Space 24'));
    await eventually(() => expect(app.text()).toContain('Space 24 recents.list'));
    expect(main.open).toBe('wsp_24');
  });

  it('Create workspace creates it, then goes to it, which opens it', async () => {
    const main = new FakeMain([]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Create Workspace'));
    click(byText(app.container, 'a, [role="button"]', 'Create Workspace'));
    await eventually(() => expect(app.container.querySelector('form')).not.toBeNull());
    expect(app.path()).toBe('/workspaces/new');

    // a name is needed
    click(byText(app.container, 'button[type="submit"]', 'Create Workspace'));
    await eventually(() => expect(app.text()).toContain('Enter a name for the workspace.'));
    expect(main.callsTo('workspaces.create')).toEqual([]);

    type(app.container.querySelector('input')!, 'Open source');
    click(byText(app.container, 'button[type="submit"]', 'Create Workspace'));
    await eventually(() => expect(app.text()).toContain('Open source recents.list'));
    expect(main.callsTo('workspaces.create')[0].input).toEqual({
      name: 'Open source',
      color: '#00bc7d',
    });
    expect(app.path()).toBe('/app/wsp_new1/home');
    expect(main.open).toBe('wsp_new1');
  });

  it('Create workspace’s Back returns to Welcome', async () => {
    const main = new FakeMain([]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Create Workspace'));
    click(byText(app.container, 'a, [role="button"]', 'Create Workspace'));
    await eventually(() => expect(app.container.querySelector('form')).not.toBeNull());
    expect(app.path()).toBe('/workspaces/new');
    click(byText(app.container, 'form button', 'Back'));
    await eventually(() => expect(app.path()).toBe('/onboarding'));
  });

  it('Create workspace opened on its own (no history) goes back to Welcome', async () => {
    const main = new FakeMain([]);
    const app = startApp(main, { url: '/workspaces/new' });
    await eventually(() => expect(app.text()).toContain('Create a workspace'));
    click(byText(app.container, 'form button', 'Back'));
    await eventually(() => expect(app.path()).toBe('/onboarding'));
  });

  it('Open Existing Folder adds the folder, then goes to its workspace', async () => {
    const main = new FakeMain([]);
    main.importResult = workspace('wsp_carried', 'Carried');
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Open Existing Folder…'));
    click(byText(app.container, 'button', 'Open Existing Folder…'));
    await eventually(() => expect(app.text()).toContain('Carried recents.list'));
    expect(main.open).toBe('wsp_carried');
  });

  it('Open Existing Folder does nothing when the dialog is cancelled', async () => {
    const main = new FakeMain([]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Open Existing Folder…'));
    click(byText(app.container, 'button', 'Open Existing Folder…'));
    await eventually(() => expect(main.callsTo('workspaces.importFolder')).toHaveLength(1));
    expect(app.path()).toBe('/onboarding');
    expect(main.callsTo('workspaces.open')).toEqual([]);
  });

  describe('a folder that can’t be added says why', () => {
    async function failingImport(error: ReturnType<typeof FakeMain.error>) {
      const main = new FakeMain([workspace(WORK, 'Work')]);
      main.importResult = error;
      const app = startApp(main, { url: '/onboarding' });
      await eventually(() => expect(app.text()).toContain('Open Existing Folder…'));
      click(byText(app.container, 'button', 'Open Existing Folder…'));
      await eventually(() =>
        expect(document.querySelector('[data-testid="import-error"]')).not.toBeNull(),
      );
      return { main, app, dialog: document.querySelector('[data-testid="import-error"]')! };
    }

    it('not a workspace: offers another folder', async () => {
      const { main, dialog } = await failingImport(
        FakeMain.error(
          'workspace_import',
          'Downloads is not a DevBrain workspace folder: it has no workspace database',
          { reason: 'not_a_workspace' },
        ),
      );
      expect(dialog.textContent).toContain('This folder isn’t a DevBrain workspace');
      click(byText(dialog, 'button', 'Choose Another Folder'));
      await eventually(() => expect(main.callsTo('workspaces.importFolder')).toHaveLength(2));
    });

    it('already in the list: offers to open it', async () => {
      const { main, app, dialog } = await failingImport(
        FakeMain.error('workspace_import', 'This folder is already in your list as "Work"', {
          reason: 'already_added',
          workspaceId: WORK,
        }),
      );
      expect(dialog.textContent).toContain('already in your list as "Work"');
      click(byText(dialog, 'button', 'Open It'));
      await eventually(() => expect(app.text()).toContain('Work recents.list'));
      expect(main.open).toBe(WORK);
    });

    it('needs a newer DevBrain', async () => {
      const { dialog } = await failingImport(
        FakeMain.error('workspace_too_new', 'This workspace was last used by a newer version'),
      );
      expect(dialog.textContent).toContain('This workspace needs a newer DevBrain');
    });

    it('unreadable', async () => {
      const { dialog } = await failingImport(
        FakeMain.error('workspace_import', 'DevBrain doesn’t have permission to read Private', {
          reason: 'unreadable',
        }),
      );
      expect(dialog.textContent).toContain('DevBrain can’t read this folder');
    });
  });
});

describe('in the app', () => {
  async function onWork(main: FakeMain) {
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    return app;
  }

  async function openMenuItem(app: { container: HTMLElement }, label: string) {
    click(app.container.querySelector('[aria-label="Workspace: Work"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', label)).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', label));
  }

  it('New workspace… goes to Create workspace, a page of its own, with Work still open', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const app = await onWork(main);
    const dom = watchDom(app.container, []);
    await openMenuItem(app, 'New workspace…');
    await eventually(() => expect(app.text()).toContain('Create a workspace'));
    expect(app.path()).toBe('/workspaces/new');
    expect(app.text()).toContain('It opens once it’s created.');
    // no sidebar, no splash, nothing opened or closed
    expect(app.text()).not.toContain('Work tasks.list');
    dom.flush();
    expect(dom.log.map((entry) => entry.what)).not.toContain('splash+');
    expect(main.open).toBe(WORK);
    expect(main.callsTo('workspaces.open')).toEqual([]);
    dom.stop();
  });

  it('Create workspace’s Back returns to Work’s page, opening nothing and showing no splash', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const app = await onWork(main);
    await openMenuItem(app, 'New workspace…');
    await eventually(() => expect(app.text()).toContain('Create a workspace'));
    const dom = watchDom(app.container, ['Work tasks.list']);
    click(byText(app.container, 'form button', 'Back'));
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    dom.flush();
    expect(dom.log.map((entry) => entry.what)).not.toContain('splash+');
    expect(app.path()).toBe(`/app/${WORK}/tasks`);
    expect(main.callsTo('workspaces.open')).toEqual([]);
    dom.stop();
  });

  it('Esc on Create workspace goes back too', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const app = await onWork(main);
    await openMenuItem(app, 'New workspace…');
    await eventually(() => expect(app.text()).toContain('Create a workspace'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    expect(main.callsTo('workspaces.open')).toEqual([]);
  });

  it('creating switches to the new workspace, in place of Create workspace in the history', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const app = await onWork(main);
    await openMenuItem(app, 'New workspace…');
    await eventually(() => expect(app.text()).toContain('Create a workspace'));
    type(app.container.querySelector('input')!, 'Side');
    click(byText(app.container, 'button[type="submit"]', 'Create Workspace'));
    await eventually(() => expect(app.text()).toContain('Side recents.list'));
    expect(main.open).toBe('wsp_new1');

    // Back skips the form, to Work's page, which opens Work again
    app.router.history.back();
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    expect(main.open).toBe(WORK);
  });

  it('Open folder… adds a folder and switches to it', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.importResult = workspace('wsp_carried', 'Carried');
    const app = await onWork(main);
    await openMenuItem(app, 'Open folder…');
    await eventually(() => expect(app.text()).toContain('Carried recents.list'));
    expect(main.open).toBe('wsp_carried');
  });
});

describe('an open that fails', () => {
  it('before anything closed (a missing folder): says why, and goes back to the workspace still open', async () => {
    const main = new FakeMain(
      [workspace(WORK, 'Work'), workspace(HOME, 'Home', { missing: true })],
      WORK,
    );
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Can’t find Home’s folder'));
    expect(splashOf(app.container)).toBeNull();
    expect(main.open).toBe(WORK);

    click(byText(app.container, 'button', 'Back to Work'));
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    expect(app.path()).toBe(`/app/${WORK}/tasks`);
    // Work stayed open throughout
    expect(main.callsTo('workspaces.open').map((call) => call.input)).toEqual([{ id: HOME }]);
  });

  it('after the open one closed (a failed migration): says why, and offers onboarding', async () => {
    const main = new FakeMain(
      [
        workspace(WORK, 'Work'),
        workspace(HOME, 'Home', { failsAfterClose: 'workspace_migration' }),
      ],
      WORK,
    );
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    await app.router.navigate({ to: '/app/$workspaceId', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Home couldn’t be updated'));
    expect(main.open).toBeNull();
    expect(app.text()).toContain('Show Log File');

    click(byText(app.container, 'button', 'Choose a Workspace'));
    await eventually(() => expect(app.text()).toContain('Welcome to DevBrain'));
  });

  it('at startup: says why, with the way to another workspace', async () => {
    const main = new FakeMain([
      workspace(WORK, 'Work', { missing: true }),
      workspace(HOME, 'Home'),
    ]);
    const app = startApp(main, { url: `/app/${WORK}` });
    await eventually(() => expect(app.text()).toContain('Can’t find Work’s folder'));
    click(byText(app.container, 'button', 'Choose a Workspace'));
    await eventually(() => expect(app.text()).toContain('Recent workspaces'));
  });

  it('for a workspace no longer in the list', async () => {
    const main = new FakeMain([workspace(HOME, 'Home')]);
    const app = startApp(main, { url: '/app/wsp_gone/home' });
    await eventually(() => expect(app.text()).toContain('This workspace isn’t in your list'));
    expect(app.text()).not.toContain('Remove from List');
  });
});

describe('removing a workspace that can’t be opened', () => {
  // the open-error page's buttons, by why the open failed
  const buttons = (app: ReturnType<typeof startApp>) =>
    [...app.container.querySelectorAll('[data-testid="workspace-open-error"] button')].map(
      (button) => button.textContent,
    );

  it.each([
    ['a missing folder', { missing: true }, 'Can’t find Work’s folder', true],
    [
      'a newer DevBrain',
      { failsAfterClose: 'workspace_too_new' as const },
      'Work needs a newer DevBrain',
      true,
    ],
    [
      'a damaged database',
      { failsAfterClose: 'internal' as const },
      'Work couldn’t be opened',
      true,
    ],
    [
      'a failed migration',
      { failsAfterClose: 'workspace_migration' as const },
      'Work couldn’t be updated',
      false,
    ],
  ])('offers Remove from List… for %s: %s', async (_case, extra, title, offered) => {
    const main = new FakeMain([workspace(WORK, 'Work', extra), workspace(HOME, 'Home')]);
    const app = startApp(main, { url: `/app/${WORK}` });
    await eventually(() => expect(app.text()).toContain(title));
    if (offered) expect(buttons(app)).toContain('Remove from List…');
    else expect(buttons(app)).not.toContain('Remove from List…');
  });

  it('removes the workspace the URL names, after asking, and goes to onboarding', async () => {
    const main = new FakeMain([
      workspace(WORK, 'Work', { missing: true }),
      workspace(HOME, 'Home'),
    ]);
    const app = startApp(main, { url: `/app/${WORK}` });
    await eventually(() => expect(app.text()).toContain('Can’t find Work’s folder'));

    click(byText(app.container, 'button', 'Remove from List…'));
    await eventually(() =>
      expect(document.body.textContent).toContain('Remove Work from the list?'),
    );
    expect(document.body.textContent).toContain('Nothing is deleted');
    expect(document.body.textContent).toContain('connected accounts weren’t disconnected');
    // Cancel removes nothing
    click(byText(document.body, '[role="alertdialog"] button', 'Cancel'));
    await eventually(() =>
      expect(document.body.textContent).not.toContain('Remove Work from the list?'),
    );
    expect(main.callsTo('workspaces.remove')).toEqual([]);

    click(byText(app.container, 'button', 'Remove from List…'));
    await eventually(() =>
      expect(
        byText(document.body, '[role="alertdialog"] button', 'Remove from List'),
      ).not.toBeNull(),
    );
    click(byText(document.body, '[role="alertdialog"] button', 'Remove from List'));
    await eventually(() => expect(app.text()).toContain('Welcome to DevBrain'));
    expect(app.path()).toBe('/onboarding');
    expect(main.callsTo('workspaces.remove').map((call) => call.input)).toEqual([{ id: WORK }]);
    await eventually(() =>
      expect(
        [...app.container.querySelectorAll('[role="group"] button')].map((b) => b.textContent),
      ).toEqual([expect.stringContaining('Home')]),
    );
  });

  it('goes back to the workspace still open once removed', async () => {
    const main = new FakeMain(
      [workspace(WORK, 'Work'), workspace(HOME, 'Home', { missing: true })],
      WORK,
    );
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    await app.router.navigate({ to: '/app/$workspaceId', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Can’t find Home’s folder'));

    click(byText(app.container, 'button', 'Remove from List…'));
    await eventually(() =>
      expect(
        byText(document.body, '[role="alertdialog"] button', 'Remove from List'),
      ).not.toBeNull(),
    );
    click(byText(document.body, '[role="alertdialog"] button', 'Remove from List'));
    await eventually(() => expect(app.path()).toMatch(new RegExp(`^/app/${WORK}`)));
    expect(main.open).toBe(WORK);
  });

  it.each([
    ['a missing folder', { missing: true }, 'Can’t find Work’s folder', false],
    [
      'a newer DevBrain',
      { failsAfterClose: 'workspace_too_new' as const },
      'Work needs a newer DevBrain',
      true,
    ],
    [
      'a damaged database',
      { failsAfterClose: 'internal' as const },
      'Work couldn’t be opened',
      true,
    ],
    [
      'a failed migration',
      { failsAfterClose: 'workspace_migration' as const },
      'Work couldn’t be updated',
      false,
    ],
  ])('offers Move to Trash… for %s: %s', async (_case, extra, title, offered) => {
    const main = new FakeMain([workspace(WORK, 'Work', extra), workspace(HOME, 'Home')]);
    const app = startApp(main, { url: `/app/${WORK}` });
    await eventually(() => expect(app.text()).toContain(title));
    if (offered) expect(buttons(app)).toContain('Move to Trash…');
    else expect(buttons(app)).not.toContain('Move to Trash…');
  });

  it('moves a damaged workspace to the trash as it is, after asking, and goes to onboarding', async () => {
    const main = new FakeMain([
      workspace(WORK, 'Work', { failsAfterClose: 'internal' }),
      workspace(HOME, 'Home'),
    ]);
    const app = startApp(main, { url: `/app/${WORK}` });
    await eventually(() => expect(app.text()).toContain('Work couldn’t be opened'));

    click(byText(app.container, 'button', 'Move to Trash…'));
    const dialog = () => document.querySelector('[role="alertdialog"]')!;
    await eventually(() => expect(dialog()?.textContent).toContain('Move Work to the Trash?'));
    expect(dialog().textContent).toContain('connected accounts weren’t disconnected');
    click(byText(dialog(), 'button', 'Move to Trash'));
    await eventually(() => expect(app.text()).toContain('Welcome to DevBrain'));
    expect(main.callsTo('workspaces.delete').map((call) => call.input)).toEqual([
      { id: WORK, unopenable: true },
    ]);
    expect(main.workspaces.map((w) => w.id)).toEqual([HOME]);
  });

  it('says Remove from List keeps one a newer DevBrain can open, and offers Delete Permanently with no trash', async () => {
    const main = new FakeMain([
      workspace(WORK, 'Work', { failsAfterClose: 'workspace_too_new' }),
      workspace(HOME, 'Home'),
    ]);
    main.trashFails = true;
    const app = startApp(main, { url: `/app/${WORK}` });
    await eventually(() => expect(app.text()).toContain('Work needs a newer DevBrain'));

    click(byText(app.container, 'button', 'Move to Trash…'));
    const dialog = () => document.querySelector('[role="alertdialog"]')!;
    await eventually(() => expect(dialog()?.textContent).toContain('choose Remove from List'));
    click(byText(dialog(), 'button', 'Move to Trash'));
    await eventually(() => expect(document.body.textContent).toContain('Delete Work permanently?'));
    expect(main.workspaces.map((w) => w.id)).toContain(WORK);

    click(byText(dialog(), 'button', 'Delete Permanently'));
    await eventually(() => expect(main.callsTo('workspaces.delete')).toHaveLength(2));
    expect(main.callsTo('workspaces.delete')[1].input).toEqual({ id: WORK, permanently: true });
    await eventually(() => expect(app.text()).toContain('Welcome to DevBrain'));
    expect(main.workspaces.map((w) => w.id)).toEqual([HOME]);
  });

  it('draws a workspace whose folder is gone as unavailable on Welcome', async () => {
    const main = new FakeMain([
      workspace(WORK, 'Work', { missing: true }),
      workspace(HOME, 'Home', { lastOpenedAt: 1_000 }),
    ]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Recent workspaces'));
    const row = byText(app.container, '[role="group"] button', 'Work')!;
    expect(row.hasAttribute('data-unavailable')).toBe(true);
    expect(row.textContent).toContain('Folder not found');
    expect(
      byText(app.container, '[role="group"] button', 'Home')!.hasAttribute('data-unavailable'),
    ).toBe(false);

    // picking it shows why, with Remove from List…
    click(row);
    await eventually(() => expect(app.text()).toContain('Can’t find Work’s folder'));
    expect(buttons(app)).toContain('Remove from List…');
  });
});
