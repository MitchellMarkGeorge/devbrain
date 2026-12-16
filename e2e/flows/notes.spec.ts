import { test, expect } from '../support/fixtures';
import { workspaceIdOf } from '../support/app';
import { chooseNew, createTask, createWorkspace, goTo } from '../support/ui';

test('notes: create, type, leave and come back, link a task', async ({ devbrain }) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await createTask(window, { title: 'Write release notes' });

  // create a note, and give it a title
  await goTo(window, 'Notes');
  const main = window.getByRole('main');
  await chooseNew(window, 'New note');
  await expect(window).toHaveURL(/\/notes\/nte_/);
  const noteId = /\/notes\/(nte_[^/?]+)/.exec(window.url())![1];
  const title = main.getByRole('heading', { level: 1 }).getByRole('textbox', { name: 'Title' });
  await title.click();
  await window.keyboard.type('Retro notes');
  await window.keyboard.press('Enter');

  // type in it: its text reaches the foot of the page (less the page's 48px padding), so a click
  // there, well below the first line, starts typing
  const body = main.getByRole('textbox', { name: 'Note' });
  const scroller = main.locator('[data-slot="page-scroll"]');
  const foot = (await scroller.boundingBox())!;
  const text = (await body.boundingBox())!;
  expect(text.y + text.height).toBeGreaterThan(foot.y + foot.height - 50);
  await window.mouse.click(text.x + 40, foot.y + foot.height - 60);
  await expect(body).toBeFocused();
  await window.keyboard.type('Ship smaller releases.');

  // leave: the list shows what autosave wrote
  await goTo(window, 'Notes');
  const row = main.getByRole('grid', { name: 'Notes' }).getByRole('row', { name: /Retro notes/ });
  await expect(row).toContainText('Ship smaller releases.');

  // and come back: the text is there
  await row.click();
  await expect(
    main.getByRole('heading', { level: 1 }).getByRole('textbox', { name: 'Title' }),
  ).toHaveText('Retro notes');
  await expect(body).toHaveText('Ship smaller releases.');

  // link a task, from the keyboard. With the pointer, the submenu closes on a slow machine: the
  // menus are still moving into place, so the pointer ends up off the item it pointed at
  await main.getByRole('button', { name: 'Link', exact: true }).click();
  const linkExisting = window.getByRole('menuitem', { name: 'Link existing task' });
  await expect(async () => {
    await window.keyboard.press('ArrowDown');
    await expect(linkExisting).toHaveAttribute('data-highlighted', { timeout: 500 });
  }).toPass();
  await window.keyboard.press('ArrowRight');
  const searchTasks = window.getByRole('searchbox', { name: 'Search tasks' });
  await expect(searchTasks).toBeFocused();
  await window.keyboard.type('release');
  // the match is highlighted as it is typed, and Enter picks it
  await expect(window.getByRole('menuitem', { name: /Write release notes/ })).toHaveAttribute(
    'data-highlighted',
  );
  await window.keyboard.press('Enter');
  // the tasks pill counts it, and opens the note's tasks in a popover
  const tasksPill = main.getByRole('button', { name: 'Tasks, 0 of 1 done' });
  await expect(tasksPill).toBeVisible();
  await tasksPill.click();
  const linked = window.getByRole('dialog', { name: 'Tasks' });
  await expect(
    linked.getByRole('button').filter({ hasText: 'Write release notes' }).first(),
  ).toBeVisible();

  // the note's file and row hold it
  const workspaceId = workspaceIdOf(window)!;
  await devbrain.quit();
  const [note] = devbrain.state.query<{ title: string; preview: string }>(
    workspaceId,
    'SELECT title, preview FROM notes WHERE id = ?',
    noteId,
  );
  expect(note).toEqual({ title: 'Retro notes', preview: 'Ship smaller releases.' });
  const [task] = devbrain.state.query<{ linked_note_id: string }>(
    workspaceId,
    "SELECT linked_note_id FROM tasks WHERE title = 'Write release notes'",
  );
  expect(task.linked_note_id).toBe(noteId);
});
