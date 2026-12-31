import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { SPLASH_MINIMUM_MS } from '@renderer/app/router';
import { FakeMain, wasRefused, workspace, type Call } from './fake-main';
import {
  byText,
  click,
  eventually,
  splashOf,
  startApp,
  stopApps,
  visibleText,
  watchDom,
} from './harness';
import { SPLASH_DELAY_MS } from '@renderer/app/Splash';
import { ipc, queryClient, workspaceApiOf } from '@renderer/ipc';
import { isAppRouter, readRouteKey } from '@renderer/ipc/query-keys';
import { ipcErrorOf } from '@renderer/shared/lib/workspace/errors';

// Switching workspaces is navigating to a page of another workspace (docs/renderer/routing.md).

const WORK = 'wsp_work' as WorkspaceId;
const HOME = 'wsp_home' as WorkspaceId;
const SIDE = 'wsp_side' as WorkspaceId;

function main3(open: WorkspaceId | null = WORK) {
  return new FakeMain(
    [workspace(WORK, 'Work'), workspace(HOME, 'Home'), workspace(SIDE, 'Side')],
    open,
  );
}

/** The app on Work's tasks page, reloaded: Work open, the page drawn. */
async function onWorkTasks(main = main3(), options: { splashMinimumMs?: number } = {}) {
  const app = startApp(main, { url: `/app/${WORK}/tasks`, ...options });
  await eventually(() => expect(app.text()).toContain('Work tasks.list'));
  return app;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

/** The window bar's Back or Forward. */
const arrow = (app: { container: HTMLElement }, label: 'Back' | 'Forward') =>
  app.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

/** Whether the window bar's Back and Forward are enabled. */
const arrows = (app: { container: HTMLElement }) => ({
  back: arrow(app, 'Back')?.disabled === false,
  forward: arrow(app, 'Forward')?.disabled === false,
});

afterEach(() => stopApps());

describe('a switch', () => {
  it("never shows the old page once it starts, and holds the splash until the new page's slow loader is done", async () => {
    const main = main3();
    // an open slower than the splash's delay, as every real one is (SPLASH_MINIMUM_MS)
    const app = await onWorkTasks(main, { splashMinimumMs: SPLASH_DELAY_MS * 2 });
    const release = main.hold('notes.list');
    const dom = watchDom(app.container, ['Work tasks.list', 'Home notes.list']);
    const tasksCallsBefore = main.callsTo('tasks.tree').length;

    const navigation = app.router.navigate({
      to: '/app/$workspaceId/notes',
      params: { workspaceId: HOME },
    });
    await eventually(() => expect(main.open).toBe(HOME));
    // the notes page's loader reads its groups (by when each note was last edited), all held
    await eventually(() => expect(main.callsTo('notes.list').length).toBeGreaterThan(0));
    await tick();
    // Home is open and its page's loader waits: the splash is up, and all the window shows (Work's
    // page stays mounted, hidden, and doesn't refetch: checked below)
    expect(splashOf(app.container)?.textContent).toContain('Opening Home…');
    expect(visibleText(app.container)).toBe(splashOf(app.container)!.textContent);

    release();
    await navigation;
    await eventually(() => expect(app.text()).toContain('Home notes.list'));
    expect(splashOf(app.container)).toBeNull();
    dom.flush();
    // after the splash came up, Work's page was never added again, and Home's came last
    const after = dom.after('splash+').map((entry) => entry.what);
    expect(after).not.toContain('Work tasks.list');
    expect(after.at(-1)).toBe('Home notes.list');
    // and Work's page never refetched (with Home's data) once the switch started
    expect(tasksCallsBefore).toBeGreaterThan(0);
    expect(main.callsTo('tasks.tree')).toHaveLength(tasksCallsBefore);
    expect(main.callsTo('tasks.tree').every((call) => call.open === WORK)).toBe(true);
    expect(app.path()).toBe(`/app/${HOME}/notes`);
  });

  it("mounts the new workspace's page fresh, even on the same page", async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    const workPage = byText(app.container, 'p, div, span, li', 'Work tasks.list')!;
    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: HOME } });
    await eventually(() => expect(visibleText(app.container)).toContain('Home tasks.list'));
    // not the same element given Home's data: Work's page was unmounted
    expect(app.container.contains(workPage)).toBe(false);
  });

  it('refetches nothing of the old workspace while it closes, whatever its last events say', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Home tasks.list'));
    const releaseClose = main.hold('close');
    const navigation = app.router.navigate({
      to: '/app/$workspaceId/notes',
      params: { workspaceId: WORK },
    });
    await eventually(() => expect(main.open).toBeNull());
    // core has let go of Home and waits for its sync runs, whose last events still come
    main.push('db.changes', { entities: ['task', 'project', 'integration', 'externalSource'] });
    main.push('sources.changed', { sourceId: 'src_linear' as never });
    main.push('integrations.changed', {
      integrationId: 'int_linear' as never,
      type: 'status_changed',
    });
    await tick();
    releaseClose();
    await navigation;
    await eventually(() => expect(app.text()).toContain('Work notes.list'));
    // nothing went to main while no workspace was open but the calls outside any workspace (the
    // splash's app.version, when a loaded run holds the close past SPLASH_DELAY_MS)
    const whileClosed = main.calls.filter((call) => call.open === null).map((call) => call.path);
    expect(
      whileClosed.filter((path) => !path.startsWith('workspaces.') && !path.startsWith('app.')),
    ).toEqual([]);
  });

  it('shows the splash for at least 600ms, however quick the open', async () => {
    const main = main3();
    const app = await onWorkTasks(main, { splashMinimumMs: SPLASH_MINIMUM_MS });
    const dom = watchDom(app.container, ['Home recents.list']);
    const started = Date.now();
    // the navigation waits for the splash's minimum, though the open and loaders are quick
    await app.router.navigate({ to: '/app/$workspaceId', params: { workspaceId: HOME } });
    expect(Date.now() - started).toBeGreaterThanOrEqual(SPLASH_MINIMUM_MS - 5);
    await eventually(() => expect(app.text()).toContain('Home recents.list'), 2000);
    dom.flush();
    const shown = dom.log.find((entry) => entry.what === 'splash+')!.at;
    const hidden = [...dom.log].reverse().find((entry) => entry.what === 'splash-')!.at;
    // it comes up SPLASH_DELAY_MS into the open
    expect(hidden - shown).toBeGreaterThanOrEqual(SPLASH_MINIMUM_MS - SPLASH_DELAY_MS - 5);
  });

  it("from the sidebar's workspace menu: navigates to the workspace's link", async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    click(app.container.querySelector('[aria-label="Workspace: Work"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'Side')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'Side'));
    await eventually(() => expect(app.text()).toContain('Side recents.list'));
    expect(app.path()).toBe(`/app/${SIDE}/home`);
    expect(main.open).toBe(SIDE);
    expect(app.text()).toContain('Side');
  });

  it('Back and Forward across a switch reopen each workspace on its page', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Home notes.list'));

    app.router.history.back();
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    expect(main.open).toBe(WORK);
    expect(app.path()).toBe(`/app/${WORK}/tasks`);

    app.router.history.forward();
    await eventually(() => expect(app.text()).toContain('Home notes.list'));
    expect(main.open).toBe(HOME);
    expect(main.callsTo('workspaces.open').map((call) => call.input)).toEqual([
      { id: HOME },
      { id: WORK },
      { id: HOME },
    ]);
  });

  it("the window bar's Back and Forward stay within the workspace shown", async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: WORK } });
    await eventually(() => expect(app.text()).toContain('Work notes.list'));
    expect(arrows(app)).toEqual({ back: true, forward: false });

    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Home notes.list'));
    // the entry before is Work's: Back would switch
    expect(arrows(app)).toEqual({ back: false, forward: false });
    click(arrow(app, 'Back'));
    await tick();
    expect(app.path()).toBe(`/app/${HOME}/notes`);

    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Home tasks.list'));
    click(arrow(app, 'Back'));
    await eventually(() => expect(app.path()).toBe(`/app/${HOME}/notes`));
    expect(arrows(app)).toEqual({ back: false, forward: true });
    click(arrow(app, 'Forward'));
    await eventually(() => expect(app.path()).toBe(`/app/${HOME}/tasks`));
    expect(main.callsTo('workspaces.open').map((call) => call.input)).toEqual([{ id: HOME }]);
  });

  it("after a reload, the window bar's Back counts the entries from before it, in the same workspace only", async () => {
    // the browser keeps the window's history over a reload, and each entry's URL names its workspace
    const app = startApp(main3(), {
      url: `/app/${WORK}/tasks`,
      earlier: [`/app/${HOME}/tasks`, `/app/${WORK}/notes`],
    });
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    expect(arrows(app)).toEqual({ back: true, forward: false });
    click(arrow(app, 'Back'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/notes`));
    // the entry before is Home's: Back would switch
    expect(arrows(app)).toEqual({ back: false, forward: true });
  });

  it('Back stays in a workspace opened after deleting another, from onboarding', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: SIDE } });
    await eventually(() => expect(app.text()).toContain('Side notes.list'));
    await (await import('@renderer/ipc')).ipc.workspaces.delete.mutate({ id: SIDE });
    await eventually(() => expect(app.text()).toContain('Welcome back'));
    click(byText(app.container, 'button', 'Work'));
    await eventually(() => expect(app.text()).toContain('Work'));
    await eventually(() => expect(app.path()).toMatch(new RegExp(`^/app/${WORK}/`)));
    await eventually(() => expect(arrow(app, 'Back')).not.toBeNull());
    expect(arrows(app)).toEqual({ back: false, forward: false });
  });

  it("rapid Back and Forward ends with the last navigation's workspace open, on its page", async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: HOME } });
    await app.router.navigate({ to: '/app/$workspaceId/trash', params: { workspaceId: SIDE } });
    await eventually(() => expect(app.text()).toContain('Side archive.listArchived'));

    // each open waits until released, so the navigations pile up
    const release = main.hold('open');
    app.router.history.back(); // Home
    app.router.history.back(); // Work
    app.router.history.forward(); // Home
    await tick();
    release();
    await eventually(() => expect(app.text()).toContain('Home notes.list'));
    await tick();
    expect(main.open).toBe(HOME);
    expect(app.path()).toBe(`/app/${HOME}/notes`);
    expect(splashOf(app.container)).toBeNull();
  });

  it('within a workspace draws a slow list page with its own loading state, never the splash', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    const release = main.hold('notes.list');
    const navigation = app.router.navigate({
      to: '/app/$workspaceId/notes',
      params: { workspaceId: WORK },
    });
    // the loader waits a moment, then the page draws its header and the list's skeleton
    await navigation;
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="notes-loading"]')).not.toBeNull(),
    );
    // the page itself, its header working
    expect(byText(app.container, 'button', 'New note')?.closest('[inert]')).toBeNull();
    expect(splashOf(app.container)).toBeNull();
    release();
    await eventually(() => expect(app.text()).toContain('Work notes.list'));
    expect(app.container.querySelector('[data-testid="notes-loading"]')).toBeNull();
  });

  it('within a workspace never opens it again, and shows no splash', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    const dom = watchDom(app.container, []);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: WORK } });
    await eventually(() => expect(app.text()).toContain('Work notes.list'));
    expect(main.callsTo('workspaces.open')).toEqual([]);
    expect(dom.log).toEqual([]);
  });
});

describe('the workspace a call names', () => {
  /** How a call ended: its error's code, or 'ok'. */
  const ended = (call: Promise<unknown>) =>
    call.then(
      () => 'ok',
      (error: unknown) => ipcErrorOf(error)?.code,
    );
  const named = (calls: Call[]) => calls.map((call) => call.workspaceId);

  it("is the open one's for every read of a page, at startup and across switches", async () => {
    const main = main3(null);
    const app = startApp(main, { url: `/app/${WORK}/tasks` });
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    expect(new Set(named(main.callsTo('tasks.tree')))).toEqual(new Set([WORK]));
    expect(main.calls.filter(wasRefused)).toEqual([]);

    await app.router.navigate({ to: '/app/$workspaceId/notes', params: { workspaceId: HOME } });
    await eventually(() => expect(app.text()).toContain('Home notes.list'));
    expect(new Set(named(main.callsTo('notes.list')))).toEqual(new Set([HOME]));

    app.router.history.back();
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    await tick();
    expect(new Set(named(main.callsTo('tasks.tree')))).toEqual(new Set([WORK]));
    // only a read the page left behind still starts, hidden, is refused: never one of the page shown
    const left = { [HOME]: WORK, [WORK]: HOME } as Record<string, WorkspaceId>;
    for (const call of main.calls.filter(wasRefused)) {
      expect(call.open).not.toBeNull();
      expect(call.workspaceId).toBe(left[call.open!]);
    }
  });

  it('never shares a read of the old page with the next one, whenever it was started', async () => {
    const main = main3();
    const app = await onWorkTasks(main, { splashMinimumMs: 200 });
    const pageOf = (id: WorkspaceId) => {
      const { trpc } = workspaceApiOf(id);
      return queryClient
        .getQueryCache()
        .find({ queryKey: trpc.tasks.tree.pathKey(), exact: false });
    };
    const { queryKey, options } = pageOf(WORK)!;
    const navigation = app.router.navigate({
      to: '/app/$workspaceId/tasks',
      params: { workspaceId: HOME },
    });
    await eventually(() => expect(main.open).toBe(HOME));
    await tick();
    // Work's page, hidden under the splash, reads again: refused, and on its way as Home's loaders run
    const release = main.hold('tasks.tree');
    queryClient.query({ ...options, queryKey, staleTime: 0 } as never).catch(() => {});
    await eventually(() => expect(main.callsTo('tasks.tree').at(-1)?.workspaceId).toBe(WORK));
    expect(wasRefused(main.callsTo('tasks.tree').at(-1)!)).toBe(true);
    await eventually(() => expect(main.callsTo('tasks.tree').at(-1)?.workspaceId).toBe(HOME));
    release();
    await navigation;
    await eventually(() => expect(visibleText(app.container)).toContain('Home tasks.list'));
    expect(visibleText(app.container)).not.toContain("couldn't be loaded");
    // each under its own key: the failure is Work's alone
    await eventually(() => expect(pageOf(WORK)?.state.status).toBe('error'));
    expect(pageOf(HOME)?.state.status).toBe('success');
  });

  it('reads a workspace afresh when it is switched back to, never what was cached before', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: HOME } });
    await eventually(() => expect(visibleText(app.container)).toContain('Home tasks.list'));
    // changed while it was closed, which main reports to no window
    main.tasksOf(WORK).tasks[0].title = 'Changed meanwhile';
    const dom = watchDom(app.container, ['Work tasks.list']);
    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: WORK } });
    await eventually(() => expect(visibleText(app.container)).toContain('Changed meanwhile'));
    dom.flush();
    dom.stop();
    expect(dom.log.map((entry) => entry.what)).not.toContain('Work tasks.list');
  });

  it("reads the settings and the workspaces once for the app, not under each workspace's keys", async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId: HOME } });
    await eventually(() => expect(visibleText(app.container)).toContain('Home tasks.list'));
    // seeded as the window loads, and never read again
    expect(main.callsTo('settings.get')).toEqual([]);
    const keys = queryClient
      .getQueryCache()
      .getAll()
      .map((query) => readRouteKey(query.queryKey));
    for (const { workspaceId, path } of keys) {
      expect([path.join('.'), workspaceId === null]).toEqual([
        path.join('.'),
        isAppRouter(path[0]),
      ]);
    }
  });

  it("is the URL's from the start of a switch: refused until that one is open", async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    const releaseOpen = main.hold('open');
    const navigation = app.router.navigate({
      to: '/app/$workspaceId/notes',
      params: { workspaceId: HOME },
    });
    await eventually(() => expect(main.events.at(-1)).toEqual({ id: WORK, opening: HOME }));
    // Work is still open, and isn't written to by a call that names Home
    expect(await ended(ipc.tasks.create.mutate({ title: 'Early' }))).toBe('workspace_not_open');
    expect(named(main.callsTo('tasks.create'))).toEqual([HOME]);
    releaseOpen();
    await navigation;
    await eventually(() => expect(app.text()).toContain('Home notes.list'));
    expect(main.tasksOf(WORK).tasks.map((task) => task.title)).toEqual(['Work tasks.list']);
  });

  it("is always its client's for a call made with a workspace's client", async () => {
    const main = main3();
    const app = await onWorkTasks(main, { splashMinimumMs: 200 });
    const work = workspaceApiOf(WORK).ipc;
    const navigation = app.router.navigate({
      to: '/app/$workspaceId/notes',
      params: { workspaceId: HOME },
    });
    await eventually(() => expect(main.open).toBe(HOME));
    // Home is open and Work's page is still mounted, hidden: what it creates can't land in Home
    expect(await ended(work.notes.create.mutate({ title: "Work's" }))).toBe('workspace_not_open');
    expect(named(main.callsTo('notes.create'))).toEqual([WORK]);
    await navigation;
    await eventually(() => expect(app.text()).toContain('Home notes.list'));
    expect(main.tasksOf(HOME).notes.map((note) => note.title)).toEqual(['Home notes.list']);
  });

  it("is still the page's own when another workspace is opened elsewhere: the call is refused", async () => {
    const main = main3();
    await onWorkTasks(main);
    // Side is open in main, and the window hasn't heard yet: once it has, its URL is Side's
    main.open = SIDE;
    expect(await ended(ipc.tasks.create.mutate({ title: "Work's" }))).toBe('workspace_not_open');
    expect(named(main.callsTo('tasks.create'))).toEqual([WORK]);
    expect(main.tasksOf(SIDE).tasks.map((task) => task.title)).toEqual(['Side tasks.list']);
  });

  it('is none on a page outside any, though one is open', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.navigate({ to: '/workspaces/new' });
    await eventually(() => expect(app.path()).toBe('/workspaces/new'));
    await tick();
    expect(await ended(ipc.tasks.create.mutate({ title: 'Nowhere' }))).toBe('workspace_not_open');
    expect(named(main.callsTo('tasks.create'))).toEqual([null]);
    expect(main.calls.filter(wasRefused)).toHaveLength(1);

    app.router.history.back();
    await eventually(() => expect(app.text()).toContain('Work tasks.list'));
    expect(await ended(ipc.tasks.create.mutate({ title: 'In Work' }))).toBe('ok');
  });
});

describe('preloads', () => {
  it("never open a workspace, nor run its pages' loaders", async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    const before = main.calls.length;
    await app.router.preloadRoute({
      to: '/app/$workspaceId/notes',
      params: { workspaceId: HOME },
    });
    await app.router.preloadRoute({ to: '/app/$workspaceId', params: { workspaceId: HOME } });
    await tick();
    expect(main.calls.slice(before)).toEqual([]);
    expect(main.open).toBe(WORK);
    expect(splashOf(app.container)).toBeNull();
  });

  it('within the open workspace prime its pages', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await app.router.preloadRoute({ to: '/app/$workspaceId/notes', params: { workspaceId: WORK } });
    // the page's four groups (Today, Yesterday, This week, Earlier), each read in Work
    const calls = main.callsTo('notes.list');
    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(call).toMatchObject({
        input: { sort: { sortBy: 'updatedAt', direction: 'desc' }, limit: 100 },
        open: WORK,
      });
    }
  });

  it('hovering a sidebar link preloads its page', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    const link = byText(app.container, 'a', 'Projects')!;
    link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    link.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    await eventually(() => expect(main.callsTo('projects.list')).toHaveLength(1));
  });
});

describe('changes that come from no navigation', () => {
  it('deleting the open workspace sends the window to onboarding', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await (await import('@renderer/ipc')).ipc.workspaces.delete.mutate({ id: WORK });
    await eventually(() => expect(app.text()).toContain('Welcome back'));
    expect(app.path()).toBe('/onboarding');
    // Work has gone from the list (its tile's letter, then its name) once the list's refetch
    // has answered, which can come after onboarding first draws
    await eventually(() => expect(app.text()).not.toContain('WWork'));
  });

  it('a workspace opened elsewhere (another window, the menu) brings the window to it', async () => {
    const main = main3();
    const app = await onWorkTasks(main);
    await main.openElsewhere(SIDE);
    await eventually(() => expect(app.text()).toContain('Side recents.list'));
    expect(app.path()).toBe(`/app/${SIDE}/home`);
    // already open: the window didn't open it again
    expect(main.callsTo('workspaces.open')).toEqual([]);
  });

  it('Back to onboarding while a workspace is open stays in the workspace', async () => {
    const main = main3(null);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Recent workspaces'));
    click(byText(app.container, 'button', 'Home'));
    await eventually(() => expect(app.text()).toContain('Home recents.list'));
    app.router.history.back();
    await eventually(() => expect(app.path()).toBe(`/app/${HOME}/home`));
    expect(app.text()).toContain('Home recents.list');
  });
});
