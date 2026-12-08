import { afterEach, describe, expect, it } from 'vitest';
import type { NoteId, WorkspaceId } from '@common/ids';
import { FakeMain, workspace } from './fake-main';
import { fakeNote, fakeTask, FakeTasks } from './fake-tasks';
import { eventually, startApp, stopApps } from './harness';

// How often a page reads its data over the fake main (docs/renderer/routing.md, "Reads"): once
// each time it is gone to, by its route's loader, and never a second time as its components mount.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

const TASK = fakeTask('tsk_pkce', 'Implement PKCE');
const NOTE = fakeNote('nte_pkce', 'PKCE design notes', { linkedTaskId: TASK.id });
const PLAN = fakeNote('nte_plan', 'Launch plan');

function start(url: string) {
  const store = new FakeTasks([{ ...TASK }], [], [{ ...NOTE }, { ...PLAN }]);
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(WORK, store);
  const app = startApp(main, { url: `/app/${WORK}${url}` });
  const reads = (path: string) => main.callsTo(path).length;
  // lets a read that a mount would make go out, before counting
  const settled = () => new Promise((resolve) => setTimeout(resolve, 30));
  const params = { workspaceId: WORK };
  return { store, main, app, reads, settled, params };
}

describe('a page’s reads', () => {
  it('reads a page’s data once as it opens', async () => {
    const { app, reads, settled } = start('/notes');
    await eventually(() => expect(app.text()).toContain('Launch plan'));
    await settled();
    expect(reads('notes.list')).toBe(1);
  });

  it('reads once more each time the page is gone back to', async () => {
    const { app, reads, settled, params } = start('/notes');
    await eventually(() => expect(app.text()).toContain('Launch plan'));
    await app.router.navigate({ to: '/app/$workspaceId/trash', params });
    await app.router.navigate({ to: '/app/$workspaceId/notes', params });
    await eventually(() => expect(app.text()).toContain('Launch plan'));
    await settled();
    expect(reads('notes.list')).toBe(2);
  });

  it('reads once for a filter changed, and once for one changed back', async () => {
    const { app, reads, settled, params } = start('/notes');
    await eventually(() => expect(app.text()).toContain('Launch plan'));
    await app.router.navigate({
      to: '/app/$workspaceId/notes',
      params,
      search: { sort: 'title' },
    });
    await settled();
    expect(reads('notes.list')).toBe(2);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params });
    await settled();
    expect(reads('notes.list')).toBe(3);
  });

  it('shows a change made while the page was away on the first frame back, with one read', async () => {
    const { store, main, app, reads, settled, params } = start('/notes');
    await eventually(() => expect(app.text()).toContain('Launch plan'));
    await app.router.navigate({ to: '/app/$workspaceId/trash', params });
    store.notes.push(fakeNote('nte_new' as NoteId, 'Retro notes'));
    main.push('db.changes', { entities: ['note'] });
    await settled();
    // nothing shows the notes: the change reads nothing yet
    expect(reads('notes.list')).toBe(1);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params });
    // navigate() resolves with the page drawn: the new note is there without a second read
    expect(app.text()).toContain('Retro notes');
    await settled();
    expect(reads('notes.list')).toBe(2);
  });

  it('reads the item of a sheet opened, and not the page behind it again', async () => {
    const { app, reads, settled, params } = start(`/tasks/${TASK.id}`);
    await eventually(() => expect(app.text()).toContain('Implement PKCE'));
    await settled();
    expect(reads('tasks.get')).toBe(1);
    expect(reads('notes.get')).toBe(0);
    await app.router.navigate({
      to: '/app/$workspaceId/tasks/$taskId',
      params: { ...params, taskId: TASK.id },
      search: { sheet: NOTE.id },
    });
    await eventually(() => expect(reads('notes.get')).toBe(1));
    await settled();
    expect(reads('tasks.get')).toBe(1);
    expect(reads('notes.get')).toBe(1);
  });

  it('reads on a link hovered only what the cache lacks, and reads again on the click', async () => {
    const { app, reads, settled, params } = start('/trash');
    await eventually(() => expect(app.text()).toContain('Trash'));
    await app.router.preloadRoute({ to: '/app/$workspaceId/notes', params });
    expect(reads('notes.list')).toBe(1);
    // hovered again: the cache has it
    await app.router.preloadRoute({ to: '/app/$workspaceId/notes', params });
    expect(reads('notes.list')).toBe(1);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params });
    await settled();
    expect(reads('notes.list')).toBe(2);
  });

  it('reads what no loader reads once, then only when it changed', async () => {
    const { main, app, reads, settled, params } = start('/settings/general');
    // the app's sidebar is not mounted under Settings: its lists are read as it first mounts
    await app.router.navigate({ to: '/app/$workspaceId/notes', params });
    await eventually(() => expect(reads('favorites.list')).toBe(1));
    await app.router.navigate({ to: '/app/$workspaceId/settings/general', params });
    await app.router.navigate({ to: '/app/$workspaceId/notes', params });
    await settled();
    // mounted again from the cache
    expect(reads('favorites.list')).toBe(1);
    // a change reported while it was away is read as it mounts
    await app.router.navigate({ to: '/app/$workspaceId/settings/general', params });
    main.push('db.changes', { entities: ['note'] });
    await settled();
    expect(reads('favorites.list')).toBe(1);
    await app.router.navigate({ to: '/app/$workspaceId/notes', params });
    await eventually(() => expect(reads('favorites.list')).toBe(2));
  });
});
