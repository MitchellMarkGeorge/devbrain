import { test, expect } from '../support/fixtures';
import { chooseNew, createWorkspace, goTo } from '../support/ui';

test("new project: write its description with the editor's menus, then create it", async ({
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

  await dialog.getByRole('button', { name: 'Create project' }).click();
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

test("a project's rail sits beside the work on a wide page, and is pill rows under its name on a narrow one", async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Projects');
  await chooseNew(window, 'New project');
  const dialog = window.getByRole('dialog', { name: 'New project' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Passkey Support');
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(dialog).toBeHidden();

  const main = window.getByRole('main');
  const rail = main.getByRole('complementary', { name: 'Project details' });
  const pills = main.getByRole('group', { name: 'Properties' });
  const description = main.getByRole('textbox', { name: 'Description' });
  const beside = async () =>
    (await rail.boundingBox())!.x > (await description.boundingBox())!.x + 400;

  // the default window (1200px) with the sidebar docked: a 952px page, over page-wide (940px)
  await expect(main).toHaveAttribute('data-page-size', 'wide');
  await expect.poll(beside).toBe(true);
  await expect(pills).toBeHidden();

  // a narrower window leaves the page under it: the rail goes, and its properties are the pill
  // rows under the name, over the description
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1100, 800);
  });
  await expect(main).toHaveAttribute('data-page-size', 'narrow');
  await expect(rail).toBeHidden();
  await expect(pills).toBeVisible();
  // measured by its first pill: the group lays its pills out in the row and has no box of its own
  const firstPill = pills.locator('> *').first();
  expect((await firstPill.boundingBox())!.y).toBeLessThan((await description.boundingBox())!.y);

  // hiding the sidebar widens the page again, in the same window
  await window.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(main).toHaveAttribute('data-page-size', 'wide');
  await expect.poll(beside).toBe(true);
  await expect(pills).toBeHidden();
});
