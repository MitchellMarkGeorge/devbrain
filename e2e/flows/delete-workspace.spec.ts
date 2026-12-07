import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../support/fixtures';
import { workspaceIdOf } from '../support/app';
import { createTask, createWorkspace, goTo } from '../support/ui';

// Deleting a workspace moves its folder to the OS trash (shell.trashItem), renamed to the
// workspace's name (docs/workspaces/removing-workspaces.md). Run on each OS CI has: on Linux the
// trash is read back (gio's, under XDG_DATA_HOME, kept inside the test's folder); macOS and
// Windows don't let a test read the Trash or the Recycle Bin, so there the folder is gone and no
// error shows.

test('Delete Workspace moves its folder to the trash, under its name', async ({ devbrain }) => {
  // a name of its own, as on macOS and Windows it lands in the machine's real trash
  const name = `Trashed ${Date.now()}`;
  const xdgData = path.join(path.dirname(devbrain.folder), 'xdg-data');
  const { window } = await devbrain.launch(
    process.platform === 'linux' ? { env: { XDG_DATA_HOME: xdgData } } : {},
  );
  await createWorkspace(window, name);
  const id = workspaceIdOf(window)!;
  await createTask(window, { title: 'Keep me' });
  const folder = devbrain.state.workspacePath(id);

  await goTo(window, 'Settings');
  await window
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'General' })
    .click();
  await window.getByRole('main').getByRole('button', { name: 'Delete Workspace' }).click();
  const dialog = window.getByRole('alertdialog');
  await expect(dialog).toContainText(/moves to the (Trash|Recycle Bin)/);
  await dialog.getByRole('textbox').fill(name);
  await dialog.getByRole('button', { name: 'Delete Workspace' }).click();

  // the trash took it: no second dialog asking to delete permanently
  await expect(window.getByRole('heading', { name: 'Welcome to DevBrain' })).toBeVisible();
  await expect(window.getByText('permanently')).toBeHidden();
  expect(fs.existsSync(folder)).toBe(false);
  expect(devbrain.state.workspaceIds()).toEqual([]);

  if (process.platform === 'linux') {
    const trashed = path.join(xdgData, 'Trash', 'files', `${name} (DevBrain workspace)`);
    expect(fs.existsSync(path.join(trashed, 'db.sqlite'))).toBe(true);
    // closed before it was trashed: its WAL was folded in, and nothing writes to it there
    expect(fs.existsSync(path.join(trashed, 'db.sqlite-wal'))).toBe(false);
    expect(fs.readFileSync(path.join(trashed, 'workspace.json'), 'utf8')).toContain(name);
  }
});
