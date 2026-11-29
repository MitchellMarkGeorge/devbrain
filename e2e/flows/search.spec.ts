import { test, expect } from '../support/fixtures';
import { chooseNew, createTask, createWorkspace, goTo, search } from '../support/ui';

test('⌘K search finds the task and the note', async ({ devbrain }) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await createTask(window, { title: 'Write release notes' });
  await goTo(window, 'Notes');
  const main = window.getByRole('main');
  await chooseNew(window, 'New note');
  await main.getByRole('heading', { name: 'Title' }).click();
  await window.keyboard.type('Release retro');
  await main.getByRole('textbox', { name: 'Note' }).click();
  await window.keyboard.type('What went well this release.');
  await goTo(window, 'Home');

  const results = await search(window, 'release');
  await expect(results.getByRole('button', { name: 'Tasks 1' })).toBeVisible();
  await expect(results.getByRole('button', { name: 'Notes 1' })).toBeVisible();
  const listbox = results.getByRole('listbox');
  await expect(listbox.getByRole('option', { name: /Write release notes/ })).toBeVisible();
  const noteResult = listbox.getByRole('option', { name: /Release retro/ });
  await expect(noteResult).toBeVisible();

  // a result opens its page
  await noteResult.click();
  await expect(results).toBeHidden();
  await expect(window).toHaveURL(/\/notes\/nte_/);
  await expect(main.getByRole('heading', { name: 'Title' })).toHaveText('Release retro');
});

test('pressing the page title in the title bar opens search', async ({ devbrain }) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Tasks');

  // the title is portalled in by the page: a press on it must still reach the search field
  const field = window.getByRole('button', { name: 'Search', exact: true });
  await field.getByText('Tasks', { exact: true }).click();
  await expect(window.getByRole('dialog', { name: 'Search' })).toBeVisible();
});
