import type { Page } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { createWorkspace, goTo } from '../support/ui';

// where the event's chips are drawn in the week, left to right
async function chips(window: Page): Promise<{ x: number; y: number; width: number }[]> {
  const boxes = await window
    .locator('[data-view="week"]')
    .getByText('Focus day', { exact: true })
    .evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width) };
      }),
    );
  return boxes.sort((a, b) => a.x - b.x);
}

async function dragBy(window: Page, from: { x: number; y: number }, dx: number): Promise<void> {
  await window.mouse.move(from.x + 12, from.y + 6);
  await window.mouse.down();
  await window.mouse.move(from.x + 12 + dx / 2, from.y + 6, { steps: 6 });
  await window.mouse.move(from.x + 12 + dx, from.y + 6, { steps: 6 });
  await window.mouse.up();
}

test('calendar: drag one day of an all-day repeating event, for this event and for all', async ({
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
  await window.getByRole('menuitem', { name: 'Event', exact: true }).click();
  const dialog = window.getByRole('dialog', { name: 'New event' });
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Focus day');
  await dialog.getByRole('switch', { name: 'All day' }).click();
  await dialog.getByRole('group', { name: 'Repeat' }).getByRole('button').click();
  await window.getByRole('menuitemradio', { name: 'Every week', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create Event' }).click();
  await expect(dialog).toBeHidden();

  // next week, so every day of it has the event's weekday in the future
  await main.getByRole('button', { name: 'Next week' }).click();
  await expect.poll(async () => (await chips(window)).length).toBe(1);
  const [start] = await chips(window);
  const week = window.locator('[data-view="week"]').first();
  const mon = (await week.getByText('Mon', { exact: true }).boundingBox())!;
  const sun = (await week.getByText('Sun', { exact: true }).boundingBox())!;
  const column = (sun.x - mon.x) / 6;
  // a day to the right, or to the left from the week's last day
  const dx = start.x < sun.x ? column : -column;

  // This event: only this week's moves
  await dragBy(window, start, dx);
  const scope = window.getByTestId('scope-dialog');
  await expect(scope).toBeVisible();
  await expect(scope.getByRole('radio')).toHaveCount(2);
  await scope.getByRole('radio', { name: 'This event' }).click();
  await scope.getByRole('button').last().click();
  await expect(scope).toBeHidden();
  await expect
    .poll(async () => Math.abs((await chips(window))[0].x - (start.x + dx)))
    .toBeLessThan(4);
  await expect(window.getByText(/Couldn’t/)).toHaveCount(0);
  // the week after is untouched
  await main.getByRole('button', { name: 'Next week' }).click();
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);
  await main.getByRole('button', { name: 'Previous week' }).click();
  await expect
    .poll(async () => Math.abs((await chips(window))[0].x - (start.x + dx)))
    .toBeLessThan(4);

  // undo puts it back
  await window.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => Math.abs((await chips(window))[0].x - start.x)).toBeLessThan(4);
  await expect.poll(async () => (await chips(window)).length).toBe(1);

  // All events: the week after moves too
  await dragBy(window, start, dx);
  await expect(scope).toBeVisible();
  await scope.getByRole('radio', { name: 'All events' }).click();
  await scope.getByRole('button').last().click();
  await expect(scope).toBeHidden();
  await expect
    .poll(async () => Math.abs((await chips(window))[0].x - (start.x + dx)))
    .toBeLessThan(4);
  await main.getByRole('button', { name: 'Next week' }).click();
  await expect
    .poll(async () => Math.abs((await chips(window))[0]?.x - (start.x + dx)))
    .toBeLessThan(4);
  await expect(window.getByText(/Couldn’t/)).toHaveCount(0);

  // undo moves the whole series back
  await window.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);
  await main.getByRole('button', { name: 'Previous week' }).click();
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);

  // cancelling the question puts the day back
  await dragBy(window, start, dx);
  await expect(scope).toBeVisible();
  await scope.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(async () => Math.abs((await chips(window))[0].x - start.x)).toBeLessThan(4);
});
