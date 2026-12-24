import { test, expect } from '../support/fixtures';
import { createTask, createWorkspace, goTo } from '../support/ui';

test('calendar: drag a task onto the grid to schedule it, then unschedule it', async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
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
  // "To schedule n" in the header: its popover lists the tasks waiting for time
  const button = window.getByTestId('calendar-to-schedule-button');
  const toSchedule = window.getByTestId('calendar-to-schedule');
  const popover = window.getByRole('dialog', { name: 'To schedule' });
  // whether the popover lists the task, opened for the look and closed again
  const waiting = async () => {
    await button.click();
    await expect(toSchedule).toBeVisible();
    const listed = await toSchedule.getByText('Write release notes', { exact: true }).count();
    await window.keyboard.press('Escape');
    await expect(popover).toBeHidden();
    return listed > 0;
  };
  await expect(button).toContainText('1');
  await button.click();
  const row = toSchedule.getByText('Write release notes', { exact: true });
  await expect(row).toBeVisible();
  await expect(toSchedule).toContainText('This week');
  // a list to the keyboard, opened by a click: j goes to its first task, and Tab to its search
  await expect(popover).toBeFocused();
  await window.keyboard.press('j');
  await expect(toSchedule.getByRole('listitem')).toBeFocused();
  await window.keyboard.press('Shift+Tab');
  await window.keyboard.press('Shift+Tab');
  await expect(popover.getByLabel('Search tasks')).toBeFocused();
  await window.keyboard.press('ArrowDown');
  await expect(toSchedule.getByRole('listitem')).toBeFocused();

  // dragged from the popover and let go on the time grid: the popover steps aside meanwhile
  const from = (await row.boundingBox())!;
  const grid = (await window.locator('[data-view="week"]').first().boundingBox())!;
  await window.mouse.move(from.x + 20, from.y + 8);
  await window.mouse.down();
  await window.mouse.move(from.x - 40, from.y + 30, { steps: 5 });
  await expect(popover).toHaveCSS('opacity', '0');
  await window.mouse.move(grid.x + grid.width / 2, grid.y + grid.height / 2, { steps: 10 });
  await window.mouse.up();

  // scheduled: drawn on the hours once, and no longer waiting for time. The popover is back,
  // open still, without the task
  const drawn = window
    .locator('[data-view="week"] [role="listitem"]')
    .filter({ hasText: 'Write release notes' });
  await expect(popover).toBeVisible();
  await expect(popover).toHaveCSS('opacity', '1');
  await expect(toSchedule).not.toContainText('Write release notes');
  await expect(button).not.toContainText('1');
  await expect(drawn).toHaveCount(1);
  // letting go of a row is not a click on it: no sheet opens
  await expect(window).not.toHaveURL(/sheet=/);
  await window.keyboard.press('Escape');
  await expect(popover).toBeHidden();

  // dragged down the grid, its time stays where it was let go, and ⌘Z takes it back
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

  // its time on the grid opens the task's card beside it (a look: no sheet); its Open shows the
  // task's sheet at that time, whose pill unschedules it
  await item.click();
  const card = window.getByTestId('calendar-card');
  await expect(card).toContainText('Write release notes');
  await expect(card).toContainText('scheduled');
  await expect(window).not.toHaveURL(/sheet=/);
  // a press on the grid's empty hours while the card is open only closes it; the next one there
  // starts a new event
  const newEvent = window.getByRole('dialog', { name: 'New event' });
  // (Monday's evening: clear of the task's time and of the toasts at the bottom right)
  const empty = { x: grid.x + grid.width * 0.2, y: grid.y + grid.height * 0.75 };
  await window.mouse.click(empty.x, empty.y);
  await expect(card).toBeHidden();
  await window.waitForTimeout(300);
  await expect(newEvent).toBeHidden();
  await window.mouse.click(empty.x, empty.y);
  await expect(newEvent).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(newEvent).toBeHidden();
  await item.click();
  await expect(card).toContainText('Write release notes');
  await card.getByRole('button', { name: /^Open/ }).last().click();
  await expect(window).toHaveURL(/sheet=tbk_/);
  await expect(card).toBeHidden();
  await window.locator('[data-sheet]').getByTestId('task-scheduled').click();
  await window.getByRole('button', { name: 'Unschedule' }).click();
  await expect(window).not.toHaveURL(/sheet=/);
  expect(await waiting()).toBe(true);

  // back on the day it is due, its chip dragged onto the hours schedules an hour there: drawn
  // once, on the hours, from the frame it is let go
  await expect(item).toBeVisible();
  await window.waitForTimeout(500);
  const chip = await top();
  await dragBy(300);
  await expect.poll(top).toBeGreaterThan(chip + 150);
  const hour = await top();
  await expect.poll(waiting).toBe(false);
  await window.waitForTimeout(500);
  expect(await top()).toBe(hour);
  await expect(drawn).toHaveCount(1);
  await window.keyboard.press('ControlOrMeta+z');
  await expect.poll(top).toBe(chip);
  await expect.poll(waiting).toBe(true);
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

  // the rail's "+ Add" offers it while nothing is scheduled; the week opens in a dialog, over the
  // task's page
  await window.getByRole('main').getByRole('button', { name: 'Add property' }).click();
  await window.getByRole('menuitem', { name: 'Schedule time' }).click();
  const dialog = window.getByRole('dialog', { name: 'Schedule time' });
  await expect(dialog).toContainText('Write release notes');
  await expect(dialog).toContainText('Nothing scheduled');

  // a click on empty grid schedules an hour for the task
  const grid = (await dialog.locator('[data-view="week"]').boundingBox())!;
  await window.mouse.click(grid.x + grid.width * 0.6, grid.y + grid.height * 0.6);
  await expect(dialog.getByTestId('schedule-time-block')).toHaveCount(1);
  // its time on the grid (the all-day row's chip with its name is its due day, which stays put)
  const time = dialog.locator('[data-view="week"]').getByText('Write release notes').last();
  await expect(time).toBeVisible();
  // its own time moves: dragged down an hour, its row in the column names the new hours
  const chip = dialog.getByTestId('schedule-time-block');
  const before = await chip.textContent();
  const box = (await time.boundingBox())!;
  await window.mouse.move(box.x + box.width / 2, box.y + 6);
  await window.mouse.down();
  await window.mouse.move(box.x + box.width / 2, box.y + 30, { steps: 4 });
  await window.mouse.move(box.x + box.width / 2, box.y + 54, { steps: 4 });
  await window.mouse.up();
  await expect(chip).not.toHaveText(before!);
  // the task's pill, behind the dialog, names the time and keeps its list shut
  await expect(window.getByTestId('task-scheduled')).not.toHaveText('Schedule time');
  await expect(window.getByTestId('scheduled-times')).toBeHidden();

  // its × unschedules it, and the dialog stays for more
  await time.hover();
  await dialog.locator('[data-view="week"]').getByRole('button', { name: 'Unschedule' }).click();
  await expect(dialog).toContainText('Nothing scheduled');

  await window.mouse.click(grid.x + grid.width * 0.4, grid.y + grid.height * 0.5);
  await expect(dialog.getByTestId('schedule-time-block')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  // the page behind is the task's still, its property now naming the time
  await expect(window).toHaveURL(/\/tasks\/tsk_/);
  await expect(window.getByTestId('task-scheduled')).not.toHaveText('Schedule time');

  // unscheduled from the pill's list, the pill goes and the rail offers the dialog again, and time
  // added there leaves the list shut
  await window.getByTestId('task-scheduled').click();
  await window.getByTestId('scheduled-times').getByRole('button', { name: 'Unschedule' }).click();
  await expect(window.getByTestId('task-scheduled')).toBeHidden();
  await window.getByRole('main').getByRole('button', { name: 'Add property' }).click();
  await window.getByRole('menuitem', { name: 'Schedule time' }).click();
  await window.mouse.click(grid.x + grid.width * 0.4, grid.y + grid.height * 0.5);
  await expect(dialog.getByTestId('schedule-time-block')).toHaveCount(1);
  await expect(window.getByTestId('scheduled-times')).toBeHidden();
});

test('tasks: schedule time from the calendar card, then a free hour from the keyboard', async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  // this week's Monday morning, so today has free hours left whenever this runs
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(9, 0, 0, 0);
  await window.context().clock.setFixedTime(monday);
  await window.reload();
  await createWorkspace(window, 'Personal');
  await createTask(window, { title: 'Write release notes', due: 'Tomorrow' });

  // the card's Schedule opens the dialog over the calendar, which stays as it was
  await goTo(window, 'Calendar');
  const url = window.url();
  await window.getByRole('main').getByText('Write release notes').first().click();
  const card = window.getByTestId('calendar-card');
  await card.getByRole('button', { name: 'Schedule' }).click();
  const dialog = window.getByRole('dialog', { name: 'Schedule time' });
  await expect(dialog).toContainText('Write release notes');
  await expect(card).toBeHidden();
  expect(window.url()).toBe(url);
  // the next free hour today, one click
  await dialog.getByTestId('schedule-time-free').first().click();
  await expect(dialog.getByTestId('schedule-time-block')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();

  // from the task's page with the keyboard: "…", Schedule time…, then Tab to a free hour and ↵
  await goTo(window, 'Tasks');
  await window.getByRole('main').getByText('Write release notes', { exact: true }).click();
  await expect(window).toHaveURL(/\/tasks\/tsk_/);
  await window.getByRole('button', { name: 'More actions' }).focus();
  await window.keyboard.press('Enter');
  await window.getByRole('menuitem', { name: 'Schedule time…' }).focus();
  await window.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  // it opens with no ring, on the task: a second ↵ schedules nothing
  await expect(dialog.locator('[tabindex="-1"]:focus')).toContainText('Write release notes');
  await expect(window.locator(':focus-visible')).toHaveCSS('outline-style', 'none');
  await window.keyboard.press('Enter');
  await expect(dialog.getByTestId('schedule-time-block')).toHaveCount(1);
  // Tab: the scheduled time's row, its ×, then the first free hour
  const free = dialog.getByTestId('schedule-time-free').first();
  await expect(async () => {
    await window.keyboard.press('Tab');
    await expect(free).toBeFocused({ timeout: 200 });
  }).toPass({ timeout: 5000 });
  await window.keyboard.press('Enter');
  await expect(dialog.getByTestId('schedule-time-block')).toHaveCount(2);
  // ⌫ on a time's row unschedules it
  await dialog.getByTestId('schedule-time-block').first().getByRole('button').first().focus();
  await window.keyboard.press('Backspace');
  await expect(dialog.getByTestId('schedule-time-block')).toHaveCount(1);
  await window.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
