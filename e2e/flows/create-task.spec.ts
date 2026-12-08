import { test, expect } from '../support/fixtures';
import { chooseNew, createWorkspace, goTo } from '../support/ui';

test('new task: a table in the description, Expand into a page and back, then create it', async ({
  devbrain,
}) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Tasks');
  await chooseNew(window, 'New task');
  const dialog = window.getByRole('dialog', { name: 'New task' });
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Compare the clients');

  // the description's text is 40px at least here, not the editor's 120px
  const text = dialog.getByRole('textbox', { name: 'Description' });
  // (once the dialog has finished opening: it grows from 96%)
  await expect.poll(async () => (await text.boundingBox())!.height).toBe(40);

  // a table from the "/" menu: in the compact dialog, only its handles, and nothing sideways
  await dialog.getByRole('textbox', { name: 'Description' }).click();
  await window.keyboard.type('/table');
  await window.keyboard.press('Enter');
  await window.keyboard.press('Enter');
  await window.keyboard.type('Desktop');
  await expect(dialog.getByRole('button', { name: 'Row options' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add column' })).toHaveCount(0);
  await expect(dialog.getByRole('toolbar', { name: 'Table' })).toHaveCount(0);
  const sideways = () => dialog.evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(await sideways()).toBe(false);

  // Expand: a page, its footer at the bottom, the table with its full controls and its text kept
  await dialog.getByRole('button', { name: 'Expand' }).click();
  // it grows into the page's 800px (animated), the footer on its bottom edge all the way
  await expect.poll(async () => (await dialog.boundingBox())!.width).toBe(800);
  const box = (await dialog.boundingBox())!;
  const create = (await dialog.getByRole('button', { name: 'Create Task' }).boundingBox())!;
  expect(box.y + box.height - (create.y + create.height)).toBeLessThan(32);
  // the editor fills the page under the properties (its fill), down to 24px above the footer
  const filled = (await text.boundingBox())!;
  expect(create.y - (filled.y + filled.height)).toBeLessThan(80);
  await dialog.getByRole('cell', { name: 'Desktop' }).click();
  await expect(dialog.getByRole('toolbar', { name: 'Table' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Collapse' }).click();
  await expect(dialog.getByRole('cell', { name: 'Desktop' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Create Task' }).click();
  await expect(dialog).toBeHidden();
  await expect(window.getByRole('main').getByText('Compare the clients')).toBeVisible();
});
