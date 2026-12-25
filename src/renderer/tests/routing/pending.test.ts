import { afterEach, describe, expect, it } from 'vitest';
import { ProjectStatus } from '@common/types';
import type { WorkspaceId } from '@common/ids';
import { FakeMain, workspace } from './fake-main';
import { fakeCalendar, fakeEvent, FakeCalendar } from './fake-calendar';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { eventually, splashOf, startApp, stopApps } from './harness';

// One loading rule for every page (docs/renderer/routing.md, "Loading"): its loader waits for its
// reads `PAGE_LOAD_WAIT_MS` at most (`loadPage`), then the page draws itself, whatever hasn't
// arrived in its own loading state. No page has a pending page, and none suspends on anything but
// what the workspace's route reads under the splash.

const WORK = 'wsp_work' as WorkspaceId;
// what every page may draw from at once: read by the workspace's route, before any page
const APP_WIDE = ['workspaces.current', 'workspaces.list', 'settings.get'];

afterEach(() => stopApps());

function mainWithData() {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  const project = fakeProject('prj_auth', 'Auth Revamp', { status: ProjectStatus.ACTIVE });
  main.taskStores.set(
    WORK,
    new FakeTasks(
      [fakeTask('tsk_pkce', 'Implement PKCE flow', { projectId: project.id })],
      [project],
      [fakeNote('nte_pkce', 'PKCE design notes')],
    ),
  );
  main.calendarStores.set(
    WORK,
    new FakeCalendar(
      [fakeCalendar('cal_work', 'Work', { isPrimary: true })],
      [fakeEvent('evt_review', 'Design Review', new Date(2026, 5, 22, 13))],
    ),
  );
  return main;
}

// each page, by its path in the workspace, the title it gives the window, and whether it reads
// anything past what every page has (so draws a loading state while that is slow)
const PAGES: [path: string, title: string, reads?: false][] = [
  ['/home', 'Home'],
  ['/focus', 'Focus'],
  ['/tasks', 'Tasks'],
  ['/tasks?view=board', 'Tasks'],
  ['/tasks?sheet=tsk_pkce', 'Tasks'],
  ['/tasks/tsk_pkce', 'Tasks'],
  ['/projects', 'Projects'],
  ['/projects/prj_auth', 'Projects'],
  ['/projects/prj_auth?tab=tasks', 'Projects'],
  ['/notes', 'Notes'],
  ['/notes/nte_pkce', 'Notes'],
  ['/calendar?date=2026-06-24', 'Calendar'],
  ['/trash', 'Trash'],
  ['/settings/general', 'Settings › General', false],
  ['/settings/integrations', 'Settings › Integrations'],
  ['/settings/integrations/linear', 'Settings › Linear'],
];

describe('loading', () => {
  it.each(PAGES)(
    'draws %s at once while all its reads are slow, never a pending page or the splash',
    async (path, title, reads) => {
      const main = mainWithData();
      // from another page, all of its reads done
      const from = path === '/home' ? ['/trash', 'Trash'] : ['/home', 'Home'];
      const app = startApp(main, { url: `/app/${WORK}${from[0]}` });
      await eventually(() => expect(document.title).toBe(`Work › ${from[1]}`));
      await eventually(() => expect(app.container.querySelector('[aria-busy="true"]')).toBeNull());
      const release = main.holdAll(APP_WIDE);
      const started = Date.now();
      await app.router.navigate({ href: `/app/${WORK}${path}` });
      // the loader gave up waiting after PAGE_LOAD_WAIT_MS, and the page drew itself
      expect(Date.now() - started).toBeLessThan(400);
      await eventually(() => expect(document.title).toBe(`Work › ${title}`));
      expect(splashOf(app.container)).toBeNull();
      // whatever hasn't arrived is in its loading state, not missing
      if (reads !== false) {
        expect(app.container.querySelector('[aria-busy="true"]')).not.toBeNull();
      }
      release();
    },
  );

  it('draws the calendar at once while its calendars are read, its grid under the loading bar', async () => {
    const main = mainWithData();
    const release = main.hold('calendars.list');
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    // the page itself: its toolbar's month, and the bar over the grid
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="calendar-loading"]')).not.toBeNull(),
    );
    expect(app.text()).toContain('June 2026');
    expect(splashOf(app.container)).toBeNull();
    release();
    await eventually(() => expect(app.text()).toContain('Design Review'));
    expect(app.container.querySelector('[data-testid="calendar-loading"]')).toBeNull();
  });

  it("draws Choose workspace's shell over a busy column while its workspaces are read", async () => {
    const main = new FakeMain([workspace(WORK, 'Work')]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Welcome back'));
    const release = main.hold('workspaces.list');
    await app.router.navigate({ to: '/onboarding/choose_workspace' });
    const busy = () => app.container.querySelector<HTMLElement>('[aria-busy="true"]');
    await eventually(() => expect(busy()).not.toBeNull());
    expect(app.text()).toContain('Choose a workspace');
    expect(busy()!.childElementCount).toBe(0);
    release();
    await eventually(() => expect(busy()).toBeNull());
    expect(app.text()).toContain('Work');
  });

  it('records a visit to a detail page only once its item has loaded, and none to one that is gone', async () => {
    const main = mainWithData();
    const app = startApp(main, { url: `/app/${WORK}/home` });
    await eventually(() => expect(document.title).toBe('Work › Home'));
    await app.router.navigate({ href: `/app/${WORK}/tasks/tsk_gone` });
    await eventually(() => expect(app.text()).toContain("There's nothing here"));
    expect(main.callsTo('recents.recordView')).toEqual([]);
    await app.router.navigate({ href: `/app/${WORK}/tasks/tsk_pkce` });
    await eventually(() => expect(main.callsTo('recents.recordView')).toHaveLength(1));
    expect(main.callsTo('recents.recordView')[0].input).toEqual({ id: 'tsk_pkce' });
  });
});
