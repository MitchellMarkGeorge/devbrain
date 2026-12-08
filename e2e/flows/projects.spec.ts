import { test, expect } from '../support/fixtures';
import { chooseNew, createWorkspace, goTo } from '../support/ui';

test('new project: write its description with the editor’s menus, then create it', async ({
  devbrain,
}) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Projects');
  await chooseNew(window, 'New project');
  const dialog = window.getByRole('dialog', { name: 'New project' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Passkey Support');

  // the "/" menu is drawn over the dialog: a click on it picks the item, and the dialog stays
  const description = dialog.getByRole('textbox', { name: 'Description' });
  await description.click();
  await window.keyboard.type('/head');
  const menu = window.getByRole('listbox', { name: 'Insert block' });
  await menu.getByRole('option', { name: /Heading 1/ }).click();
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();
  await window.keyboard.type('Why');
  await window.keyboard.press('Enter');

  // Esc with the menu open closes the menu, and only the menu
  await window.keyboard.type('/');
  await expect(menu).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Create Project' }).click();
  await expect(dialog).toBeHidden();
  await expect(window.getByRole('main').getByRole('heading', { name: 'Why' })).toBeVisible();
});
