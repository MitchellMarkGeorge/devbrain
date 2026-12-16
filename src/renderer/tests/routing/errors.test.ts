import { afterEach, describe, expect, it } from 'vitest';
import { ProjectStatus } from '@common/types';
import type { WorkspaceId } from '@common/ids';
import { queryInvalidator } from '@renderer/ipc';
import { FakeMain, workspace } from './fake-main';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, startApp, stopApps } from './harness';

// Errors are shown where what failed would have drawn (docs/renderer/routing.md, "Errors"): a
// page whose read fails keeps its frame and shows its own error with Retry, which reads that
// again. The route's error page is only for a bug (a render that throws).

const WORK = 'wsp_work' as WorkspaceId;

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
  return main;
}

const loadError = () => document.querySelector<HTMLElement>('[data-testid="load-error"]');

// each page: its path in the workspace, the read that fails, the title the window keeps, what its
// error says, and what it draws once Retry has read it
const PAGES: [path: string, read: string, title: string, says: string, then: string][] = [
  ['/tasks/tsk_pkce', 'tasks.get', 'Tasks', 'This task couldn’t be loaded', 'Implement PKCE flow'],
  ['/notes/nte_pkce', 'notes.get', 'Notes', 'This note couldn’t be loaded', 'PKCE design notes'],
  [
    '/projects/prj_auth',
    'projects.get',
    'Projects',
    'This project couldn’t be loaded',
    'Auth Revamp',
  ],
  [
    '/settings/integrations',
    'integrations.list',
    'Settings · Integrations',
    'Your integrations couldn’t be loaded',
    'Google Calendar',
  ],
  [
    '/settings/integrations/linear',
    'integrations.list',
    'Settings · Linear',
    'Your accounts couldn’t be loaded',
    'Accounts',
  ],
];

describe('errors', () => {
  it.each(PAGES)(
    'shows %s’s own error in its frame when its read fails, and Retry reads it again',
    async (path, read, title, says, then) => {
      const main = mainWithData();
      main.routes.set(read, () => {
        throw FakeMain.error('internal', 'The database is locked');
      });
      const app = startApp(main, { url: `/app/${WORK}${path}` });
      await eventually(() => expect(loadError()?.textContent).toContain(says));
      // the page's frame, not the route's error page
      expect(document.title).toBe(title);
      expect(app.text()).not.toContain('This page couldn’t be loaded');
      const calls = main.callsTo(read).length;
      main.routes.delete(read);
      click(byText(loadError()!, 'button', 'Retry'));
      await eventually(() => expect(loadError()).toBeNull());
      expect(main.callsTo(read).length).toBeGreaterThan(calls);
      await eventually(() => expect(app.text()).toContain(then));
    },
  );

  it('shows Choose workspace’s error in its shell when the workspaces can’t be read', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Welcome back'));
    main.routes.set('workspaces.list', () => {
      throw FakeMain.error('internal', 'The folder is unreadable');
    });
    await app.router.navigate({ to: '/onboarding/choose_workspace' });
    await eventually(() =>
      expect(loadError()?.textContent).toContain('Your workspaces couldn’t be loaded'),
    );
    expect(app.text()).toContain('Choose a workspace');
    main.routes.delete('workspaces.list');
    click(byText(loadError()!, 'button', 'Retry'));
    await eventually(() => expect(loadError()).toBeNull());
    await eventually(() => expect(app.text()).toContain('Work'));
  });

  it('keeps a detail page’s content when a later read of its item fails', async () => {
    const main = mainWithData();
    const app = startApp(main, { url: `/app/${WORK}/tasks/tsk_pkce` });
    await eventually(() => expect(document.title).toBe('Implement PKCE flow'));
    main.routes.set('tasks.get', () => {
      throw FakeMain.error('internal', 'The database is locked');
    });
    // a change core reports reads the task again, and that read fails
    const before = main.callsTo('tasks.get').length;
    await queryInvalidator.onChanged(['task']);
    expect(main.callsTo('tasks.get').length).toBeGreaterThan(before);
    expect(loadError()).toBeNull();
    expect(app.text()).toContain('Implement PKCE flow');
  });
});
