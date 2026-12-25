import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { IntegrationStatus, Provider, SourceType } from '@common/types';
import { event } from '../fixtures/calendar';
import { FakeMain, workspace } from './fake-main';
import { fakeTask } from './fake-tasks';
import { byText, click, eventually, startApp, stopApps } from './harness';

// The app's sidebar, in a workspace where nothing is favorited (the fake main's favorites.list).

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

async function onWorkHome(setup: (main: FakeMain) => void = () => {}) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  setup(main);
  const app = startApp(main, { url: `/app/${WORK}/home` });
  await eventually(() => expect(app.text()).toContain('Work recents.list'));
  return app;
}

const sidebar = () => document.querySelector('[aria-label="Sidebar"]')!;

describe('the sidebar', () => {
  it('keeps Favorites with a hint while nothing is starred', async () => {
    await onWorkHome();
    await eventually(() =>
      expect(sidebar().textContent).toContain('Favorite a task, note or project to keep it here.'),
    );
    expect(sidebar().textContent).toContain('Favorites');
  });

  it('links each favorite to where it opens: a task to its page, an event to its day', async () => {
    const task = fakeTask('tsk_oauth', 'Ship OAuth');
    const standup = event({
      id: 'evt_standup' as never,
      title: 'Standup',
      startAt: new Date(2026, 6, 1, 10),
      endAt: new Date(2026, 6, 1, 10, 15),
    });
    const app = await onWorkHome((main) =>
      main.routes.set('favorites.list', () => [
        {
          items: [
            { entityType: 'tasks', entity: task, favoritedAt: new Date() },
            { entityType: 'events', entity: standup, favoritedAt: new Date() },
          ],
          nextCursor: null,
        },
        [],
      ]),
    );
    const link = (text: string) => byText(sidebar(), 'a', text);
    await eventually(() => expect(link('Ship OAuth')).toBeTruthy());
    expect(link('Ship OAuth')!.getAttribute('href')).toBe(`/app/${WORK}/tasks/tsk_oauth`);
    expect(link('Standup')!.getAttribute('href')).toBe(
      `/app/${WORK}/calendar?date=2026-07-01&sheet=evt_standup`,
    );
    click(link('Ship OAuth')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks/tsk_oauth`));
  });

  it('puts Favorites before Recents, and says what Recents will hold while nothing is opened', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.routes.set('recents.list', () => [{ items: [], nextCursor: null }, []]);
    startApp(main, { url: `/app/${WORK}/home` });
    await eventually(() => expect(sidebar()?.textContent).toContain('What you open shows here.'));
    const text = sidebar().textContent!;
    expect(text.indexOf('Favorites')).toBeLessThan(text.indexOf('Recents'));
  });

  it('opens the workspace menu from the workspace at its top', async () => {
    await onWorkHome();
    expect(sidebar().querySelector('[aria-label="Workspace: Work"]')).not.toBeNull();
  });

  it('names the open workspace however far down the list it is, and pages the menu', async () => {
    // more than a page of the list holds, and the open one created last
    const many = Array.from({ length: 60 }, (_, index) =>
      workspace(`wsp_w${index}`, `Workspace ${index}`),
    );
    const main = new FakeMain([...many, workspace('wsp_last', 'Last')], 'wsp_last' as WorkspaceId);
    const app = startApp(main, { url: '/app/wsp_last/home' });
    await eventually(() => expect(app.text()).toContain('Last recents.list'));
    const button = sidebar().querySelector('[aria-label="Workspace: Last"]');
    expect(button).not.toBeNull();
    click(button);
    // the first page, then the next as asked
    const item = (name: string) => byText(document.body, '[role="menuitemradio"]', name);
    await eventually(() => expect(item('Workspace 19')).not.toBeNull());
    expect(item('Workspace 20')).toBeNull();
    click(byText(document.body, '[role="menuitem"]', 'Show more'));
    await eventually(() => expect(item('Workspace 20')).not.toBeNull());
    expect(main.callsTo('workspaces.list')).toHaveLength(2);
  });

  const linear = (lastSyncedAt: Date | null) => ({
    sourceId: 'src_tasks',
    integrationId: 'int_linear',
    provider: Provider.LINEAR,
    sourceType: SourceType.TASKS,
    status: IntegrationStatus.CONNECTED,
    enabled: true,
    running: false,
    lastSyncedAt,
    lastError: null,
    retryAt: null,
  });

  it('says how long ago a sync that went well ended, opening Integrations', async () => {
    const app = await onWorkHome((main) =>
      main.routes.set('sync.status', () => [[linear(new Date(Date.now() - 3 * 60_000))], []]),
    );
    // counted from the start of this minute, as every relative time is: three minutes ago or two
    const line = () => sidebar().querySelector<HTMLButtonElement>('[role="status"] button');
    await eventually(() => expect(line()?.textContent).toMatch(/^Synced [23]m ago$/));
    // its time moves on every minute, so it is never announced
    expect(sidebar().querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('off');
    click(line()!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/integrations`));
  });

  it('says nothing before a source has synced once', async () => {
    let fake: FakeMain | undefined;
    await onWorkHome((main) => {
      fake = main;
      main.routes.set('sync.status', () => [[linear(null)], []]);
    });
    await eventually(() => expect(fake!.callsTo('sync.status').length).toBeGreaterThan(0));
    expect(sidebar().querySelector('[role="status"]')).toBeNull();
    expect(sidebar().textContent).not.toContain('Set up sync');
    expect(sidebar().textContent).not.toContain('Synced');
  });

  it('opens the keyboard shortcuts from Help', async () => {
    await onWorkHome();
    const help = sidebar().querySelector<HTMLButtonElement>('button[aria-label="Help"]');
    expect(help?.disabled).toBe(false);
    help!.click();
    await eventually(() => expect(document.body.textContent).toContain('Keyboard shortcuts'));
    expect(document.body.textContent).toContain('Go to Tasks');
  });

  it('links Focus between Home and Tasks, the current page once it is open', async () => {
    const app = await onWorkHome();
    const links = [...sidebar().querySelectorAll<HTMLAnchorElement>('a')];
    const labels = links.map((link) => link.textContent);
    expect(labels.slice(0, 3)).toEqual(['Home', 'Focus', 'Tasks']);
    const focus = () =>
      [...sidebar().querySelectorAll<HTMLAnchorElement>('a')].find(
        (link) => link.textContent === 'Focus',
      )!;
    focus().click();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/focus`));
    await eventually(() => expect(focus().getAttribute('aria-current')).toBe('page'));
  });

  it('links Trash from its footer icon, which then shows as the current page', async () => {
    const app = await onWorkHome();
    const trash = () => sidebar().querySelector<HTMLAnchorElement>('a[aria-label="Trash"]');
    expect(trash()?.getAttribute('aria-current')).toBeNull();
    trash()!.click();
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/trash`));
    await eventually(() => expect(trash()?.getAttribute('aria-current')).toBe('page'));
  });

  it('invites to "Set up sync" while nothing is connected, opening Integrations', async () => {
    const app = await onWorkHome();
    const line = () => byText(sidebar(), 'button', 'Set up sync');
    await eventually(() => expect(line()).toBeTruthy());
    click(line()!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/integrations`));
  });

  it('says "Sync off" while an integration is connected with every source turned off', async () => {
    await onWorkHome((main) =>
      main.routes.set('sync.status', () => [
        [
          {
            sourceId: 'src_tasks',
            integrationId: 'int_linear',
            provider: Provider.LINEAR,
            sourceType: SourceType.TASKS,
            status: IntegrationStatus.CONNECTED,
            enabled: false,
            running: false,
            lastSyncedAt: null,
            lastError: null,
            retryAt: null,
          },
        ],
        [],
      ]),
    );
    await eventually(() => expect(byText(sidebar(), 'button', 'Sync off')).toBeTruthy());
    expect(sidebar().textContent).not.toContain('Set up sync');
  });

  it('says "Sync off", not "Set up sync", while the only integration is turned off', async () => {
    await onWorkHome((main) =>
      main.routes.set('sync.status', () => [
        [
          {
            sourceId: 'src_tasks',
            integrationId: 'int_linear',
            provider: Provider.LINEAR,
            sourceType: SourceType.TASKS,
            status: IntegrationStatus.DISABLED,
            enabled: true,
            running: false,
            lastSyncedAt: new Date(),
            lastError: null,
            retryAt: null,
          },
        ],
        [],
      ]),
    );
    await eventually(() => expect(byText(sidebar(), 'button', 'Sync off')).toBeTruthy());
    expect(sidebar().textContent).not.toContain('Set up sync');
  });
});
