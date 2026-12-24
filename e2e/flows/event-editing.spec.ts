import { test, expect } from '../support/fixtures';
import { createWorkspace, goTo } from '../support/ui';

// An event's changes in its sheet are saved by Save alone (docs/renderer/routing.md, "Sheets").
// Back is checked here, in the real app: memory history, which the routing tests run over, asks no
// blocker about it.
test('calendar: an event’s changes wait for Save, on the grid too, and Back asks before losing them', async ({
  devbrain,
}) => {
  const { app, window } = await devbrain.launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Calendar');
  const calendar = window.getByTestId('calendar-page');
  await expect(calendar).toHaveAttribute('aria-busy', 'false');

  // a repeating event tomorrow at 9:00, so its times don't depend on the clock
  await window.keyboard.press('e');
  const create = window.getByTestId('create-event');
  await create.getByRole('textbox', { name: 'Title' }).fill('Standup');
  await create.getByRole('button', { name: /^Start time/ }).click();
  await window.getByRole('menuitemradio', { name: '9:00 AM', exact: true }).click();
  await create.getByRole('button', { name: /^Repeat/ }).click();
  await window.getByRole('menuitemradio', { name: 'Every day', exact: true }).click();
  await create.getByRole('button', { name: /Create event/ }).click();
  await window.getByRole('button', { name: 'Open', exact: true }).click();

  const sheet = window.getByTestId('event-sheet');
  const title = sheet.getByRole('textbox', { name: 'Title' });
  const bar = window.getByTestId('event-draft');
  const item = (name: string) => calendar.getByRole('listitem').filter({ hasText: name });
  await expect(title).toHaveValue('Standup');
  await expect(bar).toHaveCount(0);

  await title.fill('Team sync');
  await sheet.getByRole('button', { name: /^Start time/ }).click();
  await window.getByRole('menuitemradio', { name: '11:00 AM', exact: true }).click();
  await expect(bar).toContainText('Changed: title and time');
  await expect(item('Team sync')).toHaveCount(1);
  // the "Event created" toast, in the same corner, is clear of the bar
  const toast = window.getByText('Event created', { exact: true });
  await expect(toast).toBeVisible();
  const barTop = (await bar.boundingBox())!.y;
  await expect
    .poll(async () => {
      const box = await toast.boundingBox();
      return box === null || box.y + box.height < barTop;
    })
    .toBe(true);

  // dragged on the grid, the event being edited takes its new time into the same changes
  const before = (await item('Team sync').boundingBox())!;
  await window.mouse.move(before.x + 30, before.y + 10);
  await window.mouse.down();
  await window.mouse.move(before.x + 30, before.y + 40, { steps: 8 });
  await window.mouse.move(before.x + 30, before.y + 60, { steps: 8 });
  await window.mouse.up();
  await expect(sheet.getByRole('button', { name: /^Start time/ })).not.toHaveText('11:00 AM');
  await expect(window.getByRole('alertdialog')).toHaveCount(0);

  // Back asks: Keep editing stays where it was, changes and all
  const back = window.getByRole('button', { name: 'Back', exact: true });
  const url = window.url();
  await back.click();
  const discard = window.getByRole('alertdialog', { name: 'Discard your changes?' });
  await discard.getByRole('button', { name: 'Keep editing' }).click();
  await expect(discard).toHaveCount(0);
  expect(window.url()).toBe(url);
  await expect(title).toHaveValue('Team sync');

  // ⌘↵ saves: one question, for both changes
  await title.press('ControlOrMeta+Enter');
  const scope = window.getByTestId('scope-dialog');
  await expect(scope).toContainText('you changed its title and time');
  await scope.getByText('All events', { exact: true }).click();
  await scope.getByRole('button', { name: 'Save' }).click();
  await expect(bar).toHaveCount(0);
  await expect(title).toHaveValue('Team sync');
  await expect(item('Standup')).toHaveCount(0);

  // and Back again, discarding this time, leaves
  await title.fill('Never saved');
  await expect(bar).toContainText('Changed: title');
  await back.click();
  await discard.getByRole('button', { name: 'Discard changes' }).click();
  await expect(discard).toHaveCount(0);
  // one step back: the save added no entry of its own
  await expect(sheet).toHaveCount(0);
  await expect(item('Never saved')).toHaveCount(0);
});
