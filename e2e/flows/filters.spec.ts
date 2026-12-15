import type { Page } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { createProject, createTask, createWorkspace, goTo, taskRow } from '../support/ui';

/** Sets a task's priority from its row on the Tasks page. */
async function setPriority(window: Page, title: string, priority: string): Promise<void> {
  const row = taskRow(window.getByRole('main'), title);
  await row.getByRole('button', { name: /^Priority: / }).click();
  await window.getByRole('menuitemradio', { name: new RegExp(`^${priority}`) }).click();
  await expect(row.getByRole('button', { name: `Priority: ${priority}` })).toBeVisible();
}

/** Closes every open menu: Escape closes one level at a time (a submenu, then its menu). */
async function closeMenus(window: Page): Promise<void> {
  const menus = window.getByRole('menu');
  for (let i = 0; i < 3 && (await menus.count()) > 0; i++) await window.keyboard.press('Escape');
  await expect(menus).toHaveCount(0);
}

test('filters: set from the Filter menu, change a chip, remove one with ×, then Clear', async ({
  devbrain,
}) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await createProject(window, 'Launch');
  await createProject(window, 'Docs');
  await createTask(window, { title: 'Ship the beta', project: 'Launch' });
  await createTask(window, { title: 'Write the guide', project: 'Docs' });
  await createTask(window, { title: 'Tidy the backlog', project: 'Launch' });
  await createTask(window, { title: 'Fix a typo' });
  await goTo(window, 'Tasks');
  await setPriority(window, 'Ship the beta', 'High');
  await setPriority(window, 'Write the guide', 'High');
  await setPriority(window, 'Tidy the backlog', 'Low');

  const main = window.getByRole('main');
  const shown = async (titles: string[]) => {
    for (const title of ['Ship the beta', 'Write the guide', 'Tidy the backlog', 'Fix a typo']) {
      const row = taskRow(main, title);
      if (titles.includes(title)) await expect(row).toBeVisible();
      else await expect(row).toBeHidden();
    }
  };
  await shown(['Ship the beta', 'Write the guide', 'Tidy the backlog', 'Fix a typo']);
  const filters = main.getByRole('group', { name: 'Filters' });
  await expect(filters).toBeHidden();

  // Filter › Priority › High, then › Project › Launch, in one visit: picking leaves the menu open
  await main.getByRole('button', { name: 'Filter', exact: true }).click();
  await window.getByRole('menuitem', { name: /^Priority/ }).click();
  await window.getByRole('menuitemcheckbox', { name: /^High/ }).click();
  await window.getByRole('menuitem', { name: /^Project/ }).click();
  await window.getByRole('menuitemcheckbox', { name: /^Launch/ }).click();
  await closeMenus(window);

  // a chip each, named by its words, and the list narrowed to both
  const priority = filters.getByRole('group', { name: 'Priority filter' });
  const project = filters.getByRole('group', { name: 'Project filter' });
  await expect(priority.getByRole('button', { name: 'Priority High' })).toBeVisible();
  await expect(project.getByRole('button', { name: 'Project Launch' })).toBeVisible();
  await shown(['Ship the beta']);

  // change the project from its chip's menu: Launch and Docs
  await project.getByRole('button', { name: 'Project Launch' }).click();
  await window.getByRole('menuitemcheckbox', { name: /^Docs/ }).click();
  await closeMenus(window);
  await expect(
    project.getByRole('button', { name: /^Project (Launch, Docs|Docs, Launch)$/ }),
  ).toBeVisible();
  await shown(['Ship the beta', 'Write the guide']);

  // remove Priority with its ×: the low one is back, the one with no project is not
  await priority.getByRole('button', { name: 'Remove Priority filter' }).click();
  await expect(priority).toBeHidden();
  await shown(['Ship the beta', 'Write the guide', 'Tidy the backlog']);

  // Clear removes the rest, and the row with it
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await expect(filters).toBeHidden();
  await shown(['Ship the beta', 'Write the guide', 'Tidy the backlog', 'Fix a typo']);
});
