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
  // The window's clock, pinned to this week's Monday morning, whenever this runs. The task is let
  // go on the middle of the grid, which is Friday afternoon, and time on a day before today leaves
  // a task under "To schedule": unpinned, this failed every Saturday and Sunday. Tomorrow, when
  // the task is due, is then a day of the week shown too.
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(9, 0, 0, 0);
  await window.context().clock.setFixedTime(monday);
  await window.reload();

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

  // dragged down the grid, its time stays where it was let go, and ⌘Z takes it back
  const drawn = window
    .locator('[data-view="week"] [role="listitem"]')
    .filter({ hasText: 'Write release notes' });
  const item = drawn.first();
  const dragBy = async (dy: number) => {
    const box = (await item.boundingBox())!;
    await window.mouse.move(box.x + 10, box.y + 6);
    await window.mouse.down();
    await window.mouse.move(box.x + 10, box.y + 6 + dy / 2, { steps: 5 });
    await window.mouse.move(box.x + 10, box.y + 6 + dy, { steps: 5 });
    await window.waitForTimeout(100);
    await window.mouse.up();
  };
  const top = async () => Math.round((await item.boundingBox())?.y ?? -1);
  // once it is drawn where it was let go
  await window.waitForTimeout(500);
  const before = await top();
  await dragBy(96);
  await expect.poll(top).toBeGreaterThan(before + 48);
  const moved = await top();
  // still there once its rows have been read again
  await window.waitForTimeout(500);
  expect(await top()).toBe(moved);
  await window.keyboard.press('ControlOrMeta+z');
  await expect.poll(top).toBe(before);

  // its time on the grid opens the task's sheet at that time; its pill there unschedules it
  await item.click();
  await expect(window).toHaveURL(/sheet=tbk_/);
  await window.locator('[data-sheet]').getByTestId('task-scheduled').click();
  await window.getByRole('button', { name: 'Unschedule' }).click();
  await expect(window).not.toHaveURL(/sheet=/);
  await expect(toSchedule).toContainText('Write release notes');

  // back on the day it is due, its chip dragged onto the hours schedules an hour there: drawn
  // once, on the hours, from the frame it is let go
  await expect(item).toBeVisible();
  await window.waitForTimeout(500);
  const chip = await top();
  await dragBy(300);
  await expect.poll(top).toBeGreaterThan(chip + 150);
  const hour = await top();
  await expect(scheduled).toContainText('Write release notes');
  await window.waitForTimeout(500);
  expect(await top()).toBe(hour);
  await expect(drawn).toHaveCount(1);
  await window.keyboard.press('ControlOrMeta+z');
  await expect.poll(top).toBe(chip);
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
  // the task's pill, behind the dialog, names the time and keeps its list shut
  await expect(window.getByTestId('task-scheduled')).not.toHaveText('Schedule time');
  await expect(window.getByTestId('scheduled-times')).toBeHidden();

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

  // unscheduled from the pill's list, the pill offers the dialog again, and time added there
  // leaves the list shut
  await window.getByTestId('task-scheduled').click();
  await window.getByTestId('scheduled-times').getByRole('button', { name: 'Unschedule' }).click();
  await expect(window.getByTestId('task-scheduled')).toHaveText('Schedule time');
  await window.getByTestId('task-scheduled').click();
  await window.mouse.click(grid.x + grid.width * 0.4, grid.y + grid.height * 0.5);
  await expect(dialog).toContainText('1 scheduled');
  await expect(window.getByTestId('scheduled-times')).toBeHidden();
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
