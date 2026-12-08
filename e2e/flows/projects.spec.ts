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
  // the description fills the dialog's room, its text 160px at least
  await expect
    .poll(async () => (await description.boundingBox())!.height)
    .toBeGreaterThanOrEqual(160);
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

  // a callout's title keeps its own height: the description's minimum is its text's, not the title's
  await window.keyboard.press('Backspace');
  await window.keyboard.type('/callout');
  await window.keyboard.press('Enter');
  await window.keyboard.type('Check the flag first');
  const title = dialog.getByRole('button', { name: 'Note callout: change kind' });
  expect((await title.boundingBox())!.height).toBeLessThan(32);

  await dialog.getByRole('button', { name: 'Create Project' }).click();
  await expect(dialog).toBeHidden();
  const main = window.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Why' })).toBeVisible();

  // on the page, the description reaches the foot of the Overview (less its 64px padding), so a
  // click there, below the text, starts typing in it
  const overview = main.getByTestId('project-overview');
  const pageDescription = main.getByRole('textbox', { name: 'Description' });
  const foot = (await overview.boundingBox())!;
  const text = (await pageDescription.boundingBox())!;
  expect(text.y + text.height).toBeGreaterThan(foot.y + foot.height - 66);
  await window.mouse.click(text.x + 40, foot.y + foot.height - 80);
  await expect(pageDescription).toBeFocused();
});
