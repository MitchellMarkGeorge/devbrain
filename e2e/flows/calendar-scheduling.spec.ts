import { test, expect } from '../support/fixtures';
import { createTask, createWorkspace, goTo } from '../support/ui';

test('calendar: drag a task onto the grid to schedule it, then unschedule it', async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
  // wide enough for the calendar's panel
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  await createWorkspace(window, 'Personal');
  await createTask(window, { title: 'Write release notes', due: 'Tomorrow' });

  await goTo(window, 'Calendar');
  const toSchedule = window.getByTestId('calendar-to-schedule');
  const row = toSchedule.getByText('Write release notes', { exact: true });
  await expect(row).toBeVisible();

  // dragged from the panel and let go on the time grid
  const from = (await row.boundingBox())!;
  const grid = (await window.locator('[data-view="week"]').first().boundingBox())!;
  await window.mouse.move(from.x + 20, from.y + 8);
  await window.mouse.down();
  await window.mouse.move(from.x - 40, from.y + 30, { steps: 5 });
  await window.mouse.move(grid.x + grid.width / 2, grid.y + grid.height / 2, { steps: 10 });
  await window.mouse.up();

  // scheduled: listed under Scheduled, and no longer waiting for time
  const scheduled = window.getByTestId('calendar-scheduled');
  await expect(scheduled).toContainText('Write release notes');
  await expect(toSchedule).not.toContainText('Write release notes');
  // letting go of a row is not a click on it: no sheet opens
  await expect(window).not.toHaveURL(/sheet=/);

  // its time on the grid opens the task's sheet at that time; Unschedule removes it
  await window.locator('[data-view="week"]').getByText('Write release notes').first().click();
  await expect(window).toHaveURL(/sheet=tbk_/);
  await window.getByRole('button', { name: 'Unschedule' }).click();
  await expect(window).not.toHaveURL(/sheet=/);
  await expect(toSchedule).toContainText('Write release notes');
});

test('tasks: schedule time for a task in the dialog, and unschedule it there', async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  await createWorkspace(window, 'Personal');
  await createTask(window, { title: 'Write release notes', due: 'Tomorrow' });
  await goTo(window, 'Tasks');
  await window.getByRole('main').getByText('Write release notes', { exact: true }).click();
  await expect(window).toHaveURL(/\/tasks\/tsk_/);

  // the week opens in a dialog, over the task's page
  await window.getByRole('main').getByRole('button', { name: 'Schedule time' }).click();
  const dialog = window.getByRole('dialog', { name: 'Schedule time' });
  await expect(dialog).toContainText('Write release notes');
  await expect(dialog).toContainText('Nothing scheduled');

  // a click on empty grid schedules an hour for the task
  const grid = (await dialog.locator('[data-view="week"]').boundingBox())!;
  await window.mouse.click(grid.x + grid.width * 0.6, grid.y + grid.height * 0.6);
  await expect(dialog).toContainText('1 scheduled');
  const time = dialog.locator('[data-view="week"]').getByText('Write release notes').first();
  await expect(time).toBeVisible();

  // its × unschedules it, and the dialog stays for more
  await time.hover();
  await dialog.getByRole('button', { name: 'Unschedule' }).click();
  await expect(dialog).toContainText('Nothing scheduled');

  await window.mouse.click(grid.x + grid.width * 0.4, grid.y + grid.height * 0.5);
  await expect(dialog).toContainText('1 scheduled');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  // the page behind is the task's still, its property now naming the time
  await expect(window).toHaveURL(/\/tasks\/tsk_/);
  await expect(window.getByTestId('task-scheduled')).not.toHaveText('Schedule time');
});

test('calendar: New, Scheduled task makes a task with its time on the calendar', async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Calendar');
  const main = window.getByRole('main');
  await main.getByRole('button', { name: 'New', exact: true }).click();
  await window.getByRole('menuitem', { name: 'Scheduled task' }).click();

  // New task's own dialog, with the time under its properties
  const dialog = window.getByRole('dialog', { name: 'New task' });
  await expect(dialog.getByRole('group', { name: 'Scheduled' })).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Draft the RFC');
  await dialog.getByRole('switch').click();
  await dialog.getByRole('button', { name: 'Create Task' }).click();
  // Create more keeps it open for the next
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('');
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Review the RFC');
  await dialog.getByRole('button', { name: 'Create Task' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // both tasks exist, with their time on the calendar
  const scheduled = window.getByTestId('calendar-scheduled');
  await expect(scheduled).toContainText('Draft the RFC');
  await expect(scheduled).toContainText('Review the RFC');
});
