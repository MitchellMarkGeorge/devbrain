import { test, expect } from '../support/fixtures';
import { workspaceIdOf } from '../support/app';
import { getReminders } from '../support/ui';

test('first run: Welcome, then Create workspace, lands on Home', async ({ devbrain }) => {
  // an empty DevBrain folder, as the packaged app makes on its first run
  const { window } = await devbrain.launch();

  await expect(window.getByText('Welcome to DevBrain')).toBeVisible();
  await window.getByRole('button', { name: 'Create workspace' }).click();

  await expect(window.getByRole('heading', { name: 'Create a workspace' })).toBeVisible();
  const form = window.getByRole('form', { name: 'Create workspace' });
  await form.getByRole('textbox', { name: 'Workspace name' }).fill('Personal');
  await form.getByRole('button', { name: 'Create workspace' }).click();

  // a first workspace offers a test notification before it opens; skipping it still opens it
  await expect(window.getByRole('heading', { name: 'Get reminders' })).toBeVisible();
  await expect(
    getReminders(window).getByRole('button', { name: 'Send a test notification' }),
  ).toBeVisible();
  await getReminders(window).getByRole('button', { name: 'Skip for now' }).click();
  await expect(window.getByRole('heading', { name: 'Welcome to Personal' })).toBeVisible();

  await expect(window).toHaveURL(/#\/app\/wsp_[^/]+\/home$/);
  await expect(window.getByRole('button', { name: 'Workspace: Personal' })).toBeVisible();
  await expect(window).toHaveTitle(/Home/);

  // the folder holds it: registered, with its manifest and database
  const id = workspaceIdOf(window)!;
  await devbrain.quit();
  expect(devbrain.state.workspaceIds()).toEqual([id]);
  expect(devbrain.state.manifest(id).name).toBe('Personal');
  expect(devbrain.state.settings().state.lastWorkspaceId).toBe(id);
  // and Get reminders is done, so it isn't shown again
  expect(devbrain.state.settings().state.notificationsChecked).toBe(true);
});
