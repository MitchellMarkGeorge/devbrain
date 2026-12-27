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
  ['/tasks/tsk_pkce', 'tasks.get', 'Tasks', "This task couldn't be loaded", 'Implement PKCE flow'],
  ['/notes/nte_pkce', 'notes.get', 'Notes', "This note couldn't be loaded", 'PKCE design notes'],
  [
    '/projects/prj_auth',
    'projects.get',
    'Projects',
    "This project couldn't be loaded",
    'Auth Revamp',
  ],
  [
    '/settings/integrations',
    'integrations.list',
    'Settings › Integrations',
    "Your integrations couldn't be loaded",
    'Google Calendar',
  ],
  [
    '/settings/integrations/linear',
    'integrations.list',
    'Settings › Linear',
    "Your accounts couldn't be loaded",
    'Accounts',
  ],
];

describe('errors', () => {
  it.each(PAGES)(
    "shows %s's own error in its frame when its read fails, and Retry reads it again",
    async (path, read, title, says, then) => {
      const main = mainWithData();
      main.routes.set(read, () => {
        throw FakeMain.error('internal', 'The database is locked');
      });
      const app = startApp(main, { url: `/app/${WORK}${path}` });
      await eventually(() => expect(loadError()?.textContent).toContain(says));
      // the page's frame, not the route's error page
      expect(document.title).toBe(`Work › ${title}`);
      expect(app.text()).not.toContain("This page couldn't be loaded");
      const calls = main.callsTo(read).length;
      main.routes.delete(read);
      click(byText(loadError()!, 'button', 'Retry'));
      await eventually(() => expect(loadError()).toBeNull());
      expect(main.callsTo(read).length).toBeGreaterThan(calls);
      await eventually(() => expect(app.text()).toContain(then));
    },
  );

  it("says a note's text couldn't be loaded where it would be, the note's page as it was", async () => {
    const main = mainWithData();
    main.routes.set('notes.readContent', () => {
      throw FakeMain.error('internal', 'ENOENT: no such file');
    });
    const app = startApp(main, { url: `/app/${WORK}/notes/nte_pkce` });
    await eventually(() =>
      expect(loadError()?.textContent).toContain("This note's text couldn't be loaded"),
    );
    // its title and the rest of its page are drawn
    expect(app.text()).toContain('PKCE design notes');
    main.routes.delete('notes.readContent');
    click(byText(loadError()!, 'button', 'Retry'));
    await eventually(() => expect(loadError()).toBeNull());
    await eventually(() =>
      expect(app.container.querySelector('[role="textbox"][aria-label="Note"]')).not.toBeNull(),
    );
  });

  it("shows a sheet's own error with Retry when its item can't be read, the page behind it as it was", async () => {
    const main = mainWithData();
    main.routes.set('tasks.get', () => {
      throw FakeMain.error('internal', 'The database is locked');
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks?view=board&sheet=tsk_pkce` });
    await eventually(() =>
      expect(loadError()?.textContent).toContain("This task couldn't be loaded"),
    );
    // in the sheet, beside the board
    expect(loadError()!.closest('[data-testid="task-sheet"]')).not.toBeNull();
    expect(app.text()).toContain('Implement PKCE flow');
    main.routes.delete('tasks.get');
    click(byText(loadError()!, 'button', 'Retry'));
    await eventually(() => expect(loadError()).toBeNull());
    await eventually(() =>
      expect(document.querySelector('[data-testid="task-sheet"]')?.textContent).toContain(
        'Implement PKCE flow',
      ),
    );
  });

  it("says a sheet's item was deleted, with Close and nothing to retry", async () => {
    const main = mainWithData();
    main.routes.set('tasks.get', () => {
      throw FakeMain.error('not_found', 'Task not found');
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks?view=board&sheet=tsk_pkce` });
    const gone = () => document.querySelector<HTMLElement>('[data-testid="sheet-gone"]');
    await eventually(() => expect(gone()?.textContent).toContain('This task was deleted'));
    // not an error to retry
    expect(loadError()).toBeNull();
    expect(byText(gone()!, 'button', 'Retry')).toBeNull();
    click(byText(gone()!, 'button', 'Close'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks?view=board`));
  });

  it('keeps a group whose read failed, saying so with its own Retry, not a shorter list', async () => {
    const main = mainWithData();
    // one group's read fails, every time it is tried; the others answer
    let failing: string | undefined;
    main.routes.set('projects.list', (args) => {
      const group = JSON.stringify(args);
      failing ??= group;
      if (group === failing) throw FakeMain.error('internal', 'The database is locked');
      return [{ items: [], nextCursor: null }, []];
    });
    const app = startApp(main, { url: `/app/${WORK}/projects?status=all` });
    const groupError = () =>
      document.querySelector<HTMLElement>('[data-testid="group-load-error"]');
    await eventually(() =>
      expect(groupError()?.textContent).toContain("These projects couldn't be loaded"),
    );
    // the list, not the page's error: only that group failed
    expect(loadError()).toBeNull();
    expect(app.container.querySelectorAll('[data-testid="group-load-error"]')).toHaveLength(1);
    main.routes.delete('projects.list');
    click(byText(groupError()!, 'button', 'Retry'));
    await eventually(() => expect(groupError()).toBeNull());
  });

  it("shows Choose workspace's error in its shell when the workspaces can't be read", async () => {
    const main = new FakeMain([workspace(WORK, 'Work')]);
    const app = startApp(main, { url: '/onboarding' });
    await eventually(() => expect(app.text()).toContain('Welcome back'));
    main.routes.set('workspaces.list', () => {
      throw FakeMain.error('internal', 'The folder is unreadable');
    });
    await app.router.navigate({ to: '/onboarding/choose_workspace' });
    await eventually(() =>
      expect(loadError()?.textContent).toContain("Your workspaces couldn't be loaded"),
    );
    expect(app.text()).toContain('Choose a workspace');
    main.routes.delete('workspaces.list');
    click(byText(loadError()!, 'button', 'Retry'));
    await eventually(() => expect(loadError()).toBeNull());
    await eventually(() => expect(app.text()).toContain('Work'));
  });

  it.each([
    ['/tasks?view=list', 'tasks.tree', 'Implement PKCE flow'],
    ['/tasks?view=group&group_by=status', 'tasks.tree', 'Implement PKCE flow'],
    ['/tasks?view=board', 'tasks.list', 'Implement PKCE flow'],
    ['/notes', 'notes.list', 'PKCE design notes'],
    ['/projects?view=list', 'projects.list', 'Auth Revamp'],
  ])("keeps %s's rows when a later read of them fails", async (path, read, row) => {
    const main = mainWithData();
    const app = startApp(main, { url: `/app/${WORK}${path}` });
    await eventually(() => expect(app.text()).toContain(row));
    main.routes.set(read, () => {
      throw FakeMain.error('internal', 'The database is locked');
    });
    // a change core reports reads the list again, and that read fails
    const before = main.callsTo(read).length;
    await queryInvalidator.onChanged(['task', 'note', 'project']);
    await eventually(() => expect(main.callsTo(read).length).toBeGreaterThan(before));
    // drawn again with the failed read
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(loadError()).toBeNull();
    expect(app.text()).toContain(row);
  });

  it("keeps a detail page's content when a later read of its item fails", async () => {
    const main = mainWithData();
    const app = startApp(main, { url: `/app/${WORK}/tasks/tsk_pkce` });
    await eventually(() => expect(document.title).toBe('Work › Implement PKCE flow'));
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
