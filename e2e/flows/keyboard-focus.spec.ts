import type { Page } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { createWorkspace, goTo } from '../support/ui';

// Focus in what opens with no trigger to give focus back to. Tab needs a browser's layout, so it
// is pressed here rather than in the routing tests.
// - The calendar's card keeps focus (Base UI's `modal="trap-focus"`) until Esc, its × or a click
//   elsewhere closes it.
// - A docked sheet is a page beside the page: Tab past its last control comes round to its header,
//   but the page beside it stays usable and readable (no trap, nothing hidden).

const inside = (window: Page, selector: string) =>
  window.evaluate((s) => !!document.querySelector(s)?.contains(document.activeElement), selector);

async function pressRound(window: Page, key: string, times: number, selector: string) {
  for (let i = 0; i < times; i++) {
    await window.keyboard.press(key);
    // Base UI sends focus round from its focus guard a moment after the key
    await expect
      .poll(() => inside(window, selector), {
        message: `${key} ×${i + 1} left ${selector}`,
        timeout: 1000,
      })
      .toBe(true);
  }
}

test('keyboard: the calendar card keeps focus; a docked sheet keeps Tab but not the page', async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
  // wide enough for a sheet to dock beside the calendar
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Calendar');
  await window.keyboard.press('e');
  const dialog = window.getByRole('dialog', { name: 'New event' });
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Design review');
  await dialog.getByRole('button', { name: /^create event$/i }).click();
  await expect(dialog).toBeHidden();

  // the card: Tab and Shift+Tab go round it; Esc closes it, back on the event
  const block = window
    .getByRole('main')
    .getByRole('button', { name: /Design review/ })
    .first();
  const card = window.getByTestId('calendar-card');
  await block.focus();
  await window.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await pressRound(window, 'Tab', 8, '[data-testid="calendar-card"]');
  await pressRound(window, 'Shift+Tab', 8, '[data-testid="calendar-card"]');
  await window.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(block).toBeFocused();
  // a click elsewhere closes it too (while it is open the page is hidden from screen readers, as
  // under a dialog, so the click is by place: the page's top corner)
  await block.click();
  await expect(card).toBeVisible();
  await window.locator('main').click({ position: { x: 8, y: 8 } });
  await expect(card).toHaveCount(0);

  // the event's sheet, docked: Tab goes round its controls
  await block.focus();
  await window.keyboard.press('Enter');
  await card.locator('[role="group"]').focus();
  await window.keyboard.press('Enter');
  const sheet = window.locator('[data-sheet]');
  await expect(sheet).toBeVisible();
  await expect(window).toHaveURL(/sheet=evt_/);
  await pressRound(window, 'Tab', 30, '[data-sheet]');
  // …and the page beside it is still read and still takes clicks
  await expect(window.getByRole('main')).not.toHaveAttribute('aria-hidden', 'true');
  await block.click();
  await expect(card).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(sheet).toBeVisible();
});

// Chromium and Base UI both draw the ring on whatever focus returns to when a key closes a popup:
// it shows only where the keyboard had put it (keyboard/return-focus.ts)
test('keyboard: Esc gives focus back without a ring to what was clicked, with one to what was reached by key', async ({
  devbrain,
}) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Calendar');
  const ringed = (on: boolean) =>
    expect(window.locator(':focus-visible')).toHaveCount(on ? 1 : 0, { timeout: 2000 });
  const toSchedule = window.getByTestId('calendar-to-schedule-button');
  const filter = window.getByRole('button', { name: 'Filter' });

  // clicked: a popover, a menu, and a dialog opened by its key over the link clicked last
  await toSchedule.click();
  const popover = window.getByRole('dialog', { name: 'To schedule' });
  await expect(popover).toBeFocused();
  await window.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(toSchedule).toBeFocused();
  await ringed(false);
  // the next Tab draws it again, from there
  await window.keyboard.press('Tab');
  await expect(filter).toBeFocused();
  await ringed(true);

  await filter.click();
  await expect(window.getByTestId('calendar-filter')).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(window.getByTestId('calendar-filter')).toBeHidden();
  await expect(filter).toBeFocused();

  await goTo(window, 'Calendar');
  await window.keyboard.press('c');
  const dialog = window.getByRole('dialog', { name: 'New task' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await window.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await ringed(false);

  // reached with the keyboard: the ring comes back with focus
  await toSchedule.click();
  await expect(popover).toBeFocused();
  await window.keyboard.press('Escape');
  await expect(toSchedule).toBeFocused();
  await window.keyboard.press('Tab');
  await window.keyboard.press('Shift+Tab');
  await expect(toSchedule).toBeFocused();
  await ringed(true);
  await window.keyboard.press('Enter');
  await expect(popover).toBeFocused();
  await window.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(toSchedule).toBeFocused();
  await ringed(true);
});
