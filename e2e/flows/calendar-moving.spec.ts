import type { ElectronApplication, Page } from '@playwright/test';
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

// The week shown is drawn at once from what is cached (a step: the week before's rows, its series
// expanded over the new week), then drawn again when its own rows are read, and a drag begun
// before that is lost. The page is busy until then, and the view moving until a step has come in.
async function ready(window: Page): Promise<void> {
  await expect(window.getByTestId('calendar-page')).toHaveAttribute('aria-busy', 'false');
  // and a step has come in: the days slide while it moves
  await expect(window.locator('[data-view][data-moving]')).toHaveCount(0);
}

// two frames drawn: FullCalendar follows the pointer from a frame callback, so a move (or a press)
// has reached the grid once two frames have passed, however slow the machine is
const frames = (window: Page) =>
  window.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );

// the calendar item under `point` (a chip, a block or one's resize handle), where it is drawn
function itemAt(window: Page, point: { x: number; y: number }) {
  return window.evaluate(({ x, y }) => {
    const item = document.elementFromPoint(x, y)?.closest('[role="listitem"]');
    if (!item) return null;
    const r = item.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height].map(Math.round).join(',');
  }, point);
}

// Before a drag: the grid has read its rows, and what is under `point` has stopped moving (the
// same item, drawn in the same place, or none, two frames apart), so the press lands on an item
// and not on one being redrawn after the last change. A drag over empty grid finds none.
async function steadyAt(window: Page, point: { x: number; y: number }): Promise<void> {
  await ready(window);
  await expect
    .poll(async () => {
      const before = await itemAt(window, point);
      await frames(window);
      return before === (await itemAt(window, point));
    })
    .toBe(true);
}

// A press on `from`, moved by `dx`, `dy` and let go: each step waits for the grid to have drawn
// it, so the drop is where the pointer ends, not a frame behind. `beforeDrop` runs with the item held
// over where it will be let go.
async function pressAndMove(
  window: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
  beforeDrop?: () => Promise<void>,
): Promise<void> {
  await steadyAt(window, from);
  await window.mouse.move(from.x, from.y);
  await window.mouse.down();
  await frames(window);
  await window.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 6 });
  await frames(window);
  await window.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await frames(window);
  await beforeDrop?.();
  await window.mouse.up();
}

// the question a drag of a repeating event's occurrence asks, by its role and name ("Change
// “Standup”?")
const scopeDialog = (window: Page) => window.getByRole('alertdialog', { name: /^Change “.+”\?$/ });

// the first day of the range shown, as the page draws it
const firstDay = (window: Page) =>
  window.getByTestId('calendar-page').getAttribute('data-range-start');

// the week after or before, once it is drawn from its own rows
async function stepWeek(window: Page, name: 'Next week' | 'Previous week'): Promise<void> {
  const shown = await firstDay(window);
  await window.getByRole('main').getByRole('button', { name }).click();
  await expect.poll(() => firstDay(window)).not.toBe(shown);
  await ready(window);
}

// the event's chip, dragged by `dx` from where it is drawn now (it is at `start` when the test
// asks, which it waits for first)
async function dragBy(window: Page, start: { x: number; y: number }, dx: number): Promise<void> {
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);
  const [chip] = await chips(window);
  await pressAndMove(window, { x: chip.x + 12, y: chip.y + 6 }, dx, 0);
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
  // E: a new event on the day shown
  await window.keyboard.press('e');
  const dialog = window.getByRole('dialog', { name: 'New event' });
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Focus day');
  await dialog.getByRole('switch', { name: 'All day' }).click();
  await dialog.getByRole('group', { name: 'Repeat' }).getByRole('button').click();
  await window.getByRole('menuitemradio', { name: 'Every week', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create event' }).click();
  await expect(dialog).toBeHidden();

  // next week, so every day of it has the event's weekday in the future
  await stepWeek(window, 'Next week');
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
  const scope = scopeDialog(window);
  await expect(scope).toBeVisible();
  await expect(scope.getByRole('radio')).toHaveCount(2);
  await scope.getByRole('radio', { name: 'This event' }).click();
  await scope.getByRole('button').last().click();
  await expect(scope).toBeHidden();
  await expect
    .poll(async () => Math.abs((await chips(window))[0]?.x - (start.x + dx)))
    .toBeLessThan(4);
  await expect(window.getByText(/Couldn’t/)).toHaveCount(0);
  // the week after is untouched
  await stepWeek(window, 'Next week');
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);
  await stepWeek(window, 'Previous week');
  await expect
    .poll(async () => Math.abs((await chips(window))[0]?.x - (start.x + dx)))
    .toBeLessThan(4);

  // undo puts it back
  await window.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);
  await expect.poll(async () => (await chips(window)).length).toBe(1);

  // All events: the week after moves too
  await dragBy(window, start, dx);
  await expect(scope).toBeVisible();
  await scope.getByRole('radio', { name: 'All events' }).click();
  await scope.getByRole('button').last().click();
  await expect(scope).toBeHidden();
  await expect
    .poll(async () => Math.abs((await chips(window))[0]?.x - (start.x + dx)))
    .toBeLessThan(4);
  await stepWeek(window, 'Next week');
  await expect
    .poll(async () => Math.abs((await chips(window))[0]?.x - (start.x + dx)))
    .toBeLessThan(4);
  await expect(window.getByText(/Couldn’t/)).toHaveCount(0);

  // undo moves the whole series back
  await window.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);
  await stepWeek(window, 'Previous week');
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);

  // cancelling the question puts the day back
  await dragBy(window, start, dx);
  await expect(scope).toBeVisible();
  await scope.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(async () => Math.abs((await chips(window))[0]?.x - start.x)).toBeLessThan(4);
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// the event's items in the week as drawn (the whole chip or block), left to right
async function items(window: Page, title: string): Promise<Box[]> {
  const boxes = await window
    .locator('[data-view="week"] [role="listitem"]')
    .filter({ hasText: title })
    .evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      }),
    );
  return boxes.sort((a, b) => a.x - b.x);
}

async function drag(window: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await pressAndMove(window, from, dx, dy);
}

// the one item of the event in the week shown, once it is drawn as `check` says
async function settled(window: Page, title: string, check: (box: Box) => boolean): Promise<Box> {
  await expect
    .poll(async () => {
      const list = await items(window, title);
      return list.length === 1 && check(list[0]);
    })
    .toBe(true);
  return (await items(window, title))[0];
}

// the middle of one of the event's resize handles: the invisible strips at a timed item's top and
// bottom edges (`resizerStart`, `resizerEnd`) and an all-day item's ends (`rowResizer…`)
async function handle(
  window: Page,
  title: string,
  name: string,
): Promise<{ x: number; y: number }> {
  const box = await window
    .locator('[data-view="week"] [role="listitem"]')
    .filter({ hasText: title })
    .locator(`[class*="${name}"]`)
    .first()
    .boundingBox();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

const near = (a: number, b: number) => Math.abs(a - b) < 5;

// answers the question a drag asks, and gives where `title`'s item was let go: it waits there, as
// drawn, until the answer
async function choose(
  window: Page,
  name: 'This event' | 'All events',
  title?: string,
): Promise<Box> {
  const scope = scopeDialog(window);
  await expect(scope).toBeVisible();
  await expect(scope.getByRole('radio')).toHaveCount(2);
  const dropped = title ? (await items(window, title))[0] : { x: 0, y: 0, width: 0, height: 0 };
  await scope.getByRole('radio', { name }).click();
  await scope.getByRole('button').last().click();
  await expect(scope).toBeHidden();
  return dropped;
}

const same = (a: Box) => (b: Box) =>
  near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);

async function openCalendar(window: Page) {
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Calendar');
  const main = window.getByRole('main');
  // next week, so the whole week is ahead of today
  await stepWeek(window, 'Next week');
  const week = window.locator('[data-view="week"]').first();
  const mon = (await week.getByText('Mon', { exact: true }).boundingBox())!;
  const sun = (await week.getByText('Sun', { exact: true }).boundingBox())!;
  const next = main.getByRole('button', { name: 'Next week' });
  const previous = main.getByRole('button', { name: 'Previous week' });
  return { main, week, mon, column: (sun.x - mon.x) / 6, next, previous };
}

async function createWeekly(window: Page, title: string): Promise<void> {
  const dialog = window.getByRole('dialog', { name: 'New event' });
  await dialog.getByRole('textbox', { name: 'Title' }).fill(title);
  await dialog.getByRole('group', { name: 'Repeat' }).getByRole('button').click();
  await window.getByRole('menuitemradio', { name: 'Every week', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create event' }).click();
  await expect(dialog).toBeHidden();
}

const noErrors = (window: Page) => expect(window.getByText(/Couldn’t/)).toHaveCount(0);

test('calendar: resize one day of an all-day repeating event by its end', async ({ devbrain }) => {
  const { app, window } = await devbrain.launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  const { week, mon, column, next, previous } = await openCalendar(window);
  // Wednesday's All day row
  const allDay = (await week.getByText('All day', { exact: true }).boundingBox())!;
  await window.mouse.click(mon.x + column * 2 + 40, allDay.y + allDay.height / 2);
  await createWeekly(window, 'Offsite');
  const start = await settled(window, 'Offsite', () => true);
  const end = await handle(window, 'Offsite', 'rowResizerEnd');

  // This event: this week's is a day longer, the week after's as it was
  await drag(window, end, column, 0);
  await choose(window, 'This event');
  await settled(
    window,
    'Offsite',
    (b) => near(b.x, start.x) && near(b.width, start.width + column),
  );
  await noErrors(window);
  await next.click();
  await settled(window, 'Offsite', (b) => near(b.x, start.x) && near(b.width, start.width));
  await previous.click();
  await settled(window, 'Offsite', (b) => near(b.width, start.width + column));
  await window.keyboard.press('ControlOrMeta+z');
  await settled(window, 'Offsite', (b) => near(b.x, start.x) && near(b.width, start.width));

  // All events: every week's is a day longer
  await drag(window, end, column, 0);
  await choose(window, 'All events');
  await settled(window, 'Offsite', (b) => near(b.width, start.width + column));
  await next.click();
  await settled(
    window,
    'Offsite',
    (b) => near(b.x, start.x) && near(b.width, start.width + column),
  );
  await noErrors(window);
  await window.keyboard.press('ControlOrMeta+z');
  await settled(window, 'Offsite', (b) => near(b.width, start.width));
});

test('calendar: move and resize one meeting of a timed repeating event', async ({ devbrain }) => {
  const { app, window } = await devbrain.launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  const { week, mon, column, next, previous } = await openCalendar(window);
  const ten = (await week.getByText('10 AM', { exact: true }).boundingBox())!;
  const eleven = (await week.getByText('11 AM', { exact: true }).boundingBox())!;
  const hour = eleven.y - ten.y;
  // Wednesday, about an hour dragged over the grid from a little after 10 (a click alone is 15
  // minutes, drawn taller than it lasts)
  await drag(window, { x: mon.x + column * 2 + 40, y: ten.y + hour * 0.6 }, 0, hour * 0.9);
  await createWeekly(window, 'Standup');
  const start = await settled(window, 'Standup', () => true);
  const middle = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  // where a drag lets it go is to the quarter hour, so each check is against where it was drawn
  // when let go, which is what is saved

  // moved a day later and about an hour down, This event: the week after's stays
  await drag(window, middle, column, hour);
  let dropped = await choose(window, 'This event', 'Standup');
  expect(near(dropped.x, start.x + column) && dropped.y > start.y + hour / 2).toBe(true);
  expect(near(dropped.height, start.height)).toBe(true);
  await settled(window, 'Standup', same(dropped));
  await noErrors(window);
  await next.click();
  await settled(window, 'Standup', same(start));
  await previous.click();
  await settled(window, 'Standup', same(dropped));
  await window.keyboard.press('ControlOrMeta+z');
  await settled(window, 'Standup', same(start));

  // moved the same way, All events: the week after's follows, on the new weekday
  await drag(window, middle, column, hour);
  dropped = await choose(window, 'All events', 'Standup');
  expect(near(dropped.x, start.x + column) && dropped.y > start.y + hour / 2).toBe(true);
  await settled(window, 'Standup', same(dropped));
  await next.click();
  await settled(window, 'Standup', same(dropped));
  await noErrors(window);
  await window.keyboard.press('ControlOrMeta+z');
  await settled(window, 'Standup', same(start));
  await previous.click();
  await settled(window, 'Standup', same(start));

  // resized by its bottom edge, This event: longer, the week after's as it was
  await drag(window, await handle(window, 'Standup', '_resizerEnd'), 0, hour);
  dropped = await choose(window, 'This event', 'Standup');
  expect(near(dropped.y, start.y) && dropped.height > start.height + hour / 2).toBe(true);
  await settled(window, 'Standup', same(dropped));
  await next.click();
  await settled(window, 'Standup', same(start));
  await previous.click();
  await settled(window, 'Standup', same(dropped));
  await window.keyboard.press('ControlOrMeta+z');
  await settled(window, 'Standup', same(start));

  // resized by its top edge, All events: every week's starts earlier and ends when it did
  await drag(window, await handle(window, 'Standup', '_resizerStart'), 0, -hour);
  dropped = await choose(window, 'All events', 'Standup');
  expect(dropped.y < start.y - hour / 2).toBe(true);
  expect(near(dropped.y + dropped.height, start.y + start.height)).toBe(true);
  await settled(window, 'Standup', same(dropped));
  await next.click();
  await settled(window, 'Standup', same(dropped));
  await noErrors(window);
  await window.keyboard.press('ControlOrMeta+z');
  await settled(window, 'Standup', same(start));
});

// The rows are read again, as after a sync, and the page has drawn the read's start and end
async function readAgain(app: ElectronApplication, window: Page): Promise<void> {
  const read = await window.getByTestId('calendar-page').evaluateHandle((page) => {
    const done = new Promise<void>((resolve) => {
      let started = false;
      const observer = new MutationObserver(() => {
        if (page.getAttribute('aria-busy') === 'true') started = true;
        else if (started) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(page, { attributeFilter: ['aria-busy'] });
    });
    return { done };
  });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.send('ipc-event:db.changes', {
      entities: ['event'],
    });
  });
  await read.evaluate(({ done }) => done);
  await frames(window);
}

// The page draws again on its own (each minute, after a sync): a drag under way then must still be
// saved. FullCalendar took such a drop as one on another calendar, and told the page nothing.
test('calendar: a page drawn again during a drag keeps the drop', async ({ devbrain }) => {
  const { app, window } = await devbrain.launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  const { week, mon, column } = await openCalendar(window);
  const ten = (await week.getByText('10 AM', { exact: true }).boundingBox())!;
  await drag(window, { x: mon.x + column * 2 + 40, y: ten.y + 30 }, 0, 45);
  await createWeekly(window, 'Standup');
  const start = await settled(window, 'Standup', () => true);
  const middle = { x: start.x + start.width / 2, y: start.y + start.height / 2 };

  await pressAndMove(window, middle, column, 0, () => readAgain(app, window));
  const dropped = await choose(window, 'This event', 'Standup');
  expect(near(dropped.x, start.x + column)).toBe(true);
  await settled(window, 'Standup', same(dropped));
  await noErrors(window);
});
