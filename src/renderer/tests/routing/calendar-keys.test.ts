import { afterEach, describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import type { WorkspaceId } from '@common/ids';
import { FakeMain, workspace } from './fake-main';
import { fakeCalendar, fakeEvent, FakeCalendar } from './fake-calendar';
import { byText, click, eventually, startApp, stopApps } from './harness';

// The calendar's keys as the app mounts them (T, ← → and J K, D W M, E, ↵ on an event): each does
// what its button does, a move adding a history entry as a click does, they work wherever focus
// was left outside another key scope, and never while typing in a field or the sheet's editor.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

// Monday 22 June 2026: a week of its own from Monday
const MONDAY = new Date(2026, 5, 22);
const at = (days: number, hour: number) =>
  DateTime.fromJSDate(MONDAY).plus({ days, hours: hour }).toJSDate();

function start(url = `/app/${WORK}/calendar?date=2026-06-24`) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.calendarStores.set(
    WORK,
    new FakeCalendar(
      [fakeCalendar('cal_work', 'Work', { isPrimary: true })],
      [fakeEvent('evt_review', 'Design Review', at(0, 13), { location: 'Room 4B' })],
    ),
  );
  return { main, app: startApp(main, { url }) };
}

function key(key: string, target: EventTarget = document.activeElement ?? document.body) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

const page = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-testid="calendar-page"]');
const sheet = () => document.querySelector<HTMLElement>('[data-testid="event-sheet"]');
const eventEl = (title: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-testid="calendar-page"] [role="listitem"] > [role="button"]',
    ),
  ].find((el) => el.textContent?.includes(title));
const search = (app: { path(): string }) => new URL(app.path(), 'http://x').searchParams;
const title = (container: HTMLElement) =>
  container.querySelector('[data-testid="calendar-month"]')?.textContent;
const createDialog = () => document.querySelector<HTMLElement>('[data-testid="create-event"]');

async function shown() {
  const started = start();
  await eventually(() => expect(eventEl('Design Review')).toBeDefined());
  return started;
}

describe('the calendar’s keys', () => {
  it('step through the range and switch view as ‹ › and the view switch do, each a history entry', async () => {
    const { app } = await shown();
    const entries = app.router.history.length;
    key('m');
    await eventually(() => expect(search(app).get('view')).toBe('month'));
    await eventually(() => expect(page(app.container)?.dataset.view).toBe('month'));
    // each key acts on the range drawn, as a click does: wait for it to draw
    key('ArrowRight');
    await eventually(() => expect(search(app).get('date')).toBe('2026-07-24'));
    await eventually(() => expect(title(app.container)).toBe('July 2026'));
    key('j');
    await eventually(() => expect(search(app).get('date')).toBe('2026-08-24'));
    await eventually(() => expect(title(app.container)).toBe('August 2026'));
    key('k');
    await eventually(() => expect(search(app).get('date')).toBe('2026-07-24'));
    await eventually(() => expect(title(app.container)).toBe('July 2026'));
    key('ArrowLeft');
    await eventually(() => expect(search(app).get('date')).toBe('2026-06-24'));
    await eventually(() => expect(title(app.container)).toBe('June 2026'));
    key('d');
    await eventually(() => expect(search(app).get('view')).toBe('day'));
    await eventually(() => expect(page(app.container)?.dataset.view).toBe('day'));
    key('w');
    await eventually(() => expect(search(app).get('view')).toBe('week'));
    expect(app.router.history.length).toBe(entries + 7);

    // Back returns to each in turn, as it does after clicks
    app.router.history.back();
    await eventually(() => expect(search(app).get('view')).toBe('day'));
    app.router.history.back();
    await eventually(() => expect(search(app).get('view')).toBe('month'));
    expect(search(app).get('date')).toBe('2026-06-24');
    app.router.history.back();
    await eventually(() => expect(search(app).get('date')).toBe('2026-07-24'));
  });

  it('match the buttons: › and J go to the same week, and a view already shown adds no entry', async () => {
    const { app } = await shown();
    click(app.container.querySelector('[aria-label="Next week"]'));
    await eventually(() => expect(search(app).get('date')).toBe('2026-07-01'));
    const byButton = app.path();
    app.router.history.back();
    await eventually(() => expect(search(app).get('date')).toBe('2026-06-24'));
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    key('j');
    await eventually(() => expect(search(app).get('date')).toBe('2026-07-01'));
    expect(app.path()).toBe(byButton);

    const entries = app.router.history.length;
    key('w');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(app.router.history.length).toBe(entries);
  });

  it('go to today with T, as Today does, removing the date', async () => {
    const { app } = await shown();
    const entries = app.router.history.length;
    key('t');
    await eventually(() => expect(search(app).get('date')).toBeNull());
    expect(app.router.history.length).toBe(entries + 1);
    app.router.history.back();
    await eventually(() => expect(search(app).get('date')).toBe('2026-06-24'));
  });

  it('open New event’s dialog with E, which then has the keys', async () => {
    const { app } = await shown();
    key('e');
    await eventually(() => expect(createDialog()).not.toBeNull());
    // the dialog is modal for the keys: the calendar's stay where they are
    key('m', createDialog()!);
    expect(search(app).get('view')).toBeNull();
  });

  it('work with focus left on the sidebar link that came here, and on the header’s buttons', async () => {
    const { app } = start(`/app/${WORK}/home`);
    await eventually(() => expect(app.text()).toContain('Work recents.list'));
    const link = byText(app.container, 'nav[aria-label="Main"] a', 'Calendar')!;
    link.focus();
    click(link);
    await eventually(() => expect(page(app.container)).not.toBeNull());
    expect(document.activeElement).toBe(link);
    key('m');
    await eventually(() => expect(search(app).get('view')).toBe('month'));

    const today = byText(app.container, 'button', 'Today')!;
    today.focus();
    key('d');
    await eventually(() => expect(search(app).get('view')).toBe('day'));
  });

  it('leave ← and → to the month’s popover while it has focus', async () => {
    const { app } = await shown();
    click(app.container.querySelector('[data-testid="calendar-month"]'));
    let day: HTMLElement | null = null;
    await eventually(() => {
      day = document.querySelector<HTMLElement>('[role="grid"] button');
      expect(day).not.toBeNull();
    });
    day!.focus();
    // the key reaches the month, which moves its own focus, and the week shown stays
    const reached: string[] = [];
    day!
      .closest<HTMLElement>('[role="grid"]')!
      .addEventListener('keydown', (event) => reached.push(event.key));
    key('ArrowRight', day!);
    expect(reached).toEqual(['ArrowRight']);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search(app).get('date')).toBe('2026-06-24');
  });

  it('open a focused event’s card with ↵, and its sheet with ↵ again', async () => {
    const { app } = await shown();
    const review = eventEl('Design Review')!;
    review.focus();
    key('Enter', review);
    const card = () =>
      document.querySelector<HTMLElement>('[data-testid="calendar-card"] [role="group"]');
    await eventually(() => expect(card()).not.toBeNull());
    expect(search(app).get('sheet')).toBeNull();
    // the card has focus; ↵ there is Open
    await eventually(() => expect(document.activeElement).toBe(card()));
    key('Enter', card()!);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
  });

  it('close a card on Tab out of it, putting focus back on its event', async () => {
    await shown();
    const review = eventEl('Design Review')!;
    review.focus();
    key('Enter', review);
    const popup = () => document.querySelector<HTMLElement>('[data-testid="calendar-card"]');
    const card = () => popup()?.querySelector<HTMLElement>('[role="group"]');
    await eventually(() => expect(document.activeElement).toBe(card()));
    const tab = (target: Element, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event;
    };
    const buttons = [...popup()!.querySelectorAll<HTMLElement>('button')];
    // Tab within it is the browser's
    expect(tab(buttons[0]).defaultPrevented).toBe(false);
    // past its last button: closed, back on the block
    const last = buttons.at(-1)!;
    last.focus();
    expect(tab(last).defaultPrevented).toBe(true);
    await eventually(() => expect(popup()).toBeNull());
    expect(document.activeElement).toBe(eventEl('Design Review'));
    // and back past its start
    key('Enter', eventEl('Design Review')!);
    await eventually(() => expect(document.activeElement).toBe(card()));
    expect(tab(card()!, true).defaultPrevented).toBe(true);
    await eventually(() => expect(popup()).toBeNull());
    expect(document.activeElement).toBe(eventEl('Design Review'));
  });

  it('don’t fire while typing in the sheet’s fields or its editor', async () => {
    const { app } = start(`/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review`);
    await eventually(() =>
      expect(sheet()?.querySelector('[role="textbox"][aria-label="Description"]')).toBeTruthy(),
    );
    const title = sheet()!.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')!;
    const description = sheet()!.querySelector<HTMLElement>(
      '[role="textbox"][aria-label="Description"]',
    )!;
    for (const target of [title, description]) {
      target.focus();
      for (const name of ['t', 'j', 'ArrowRight', 'm', 'e']) {
        expect(key(name, target).defaultPrevented).toBe(false);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search(app).get('date')).toBe('2026-06-22');
    expect(search(app).get('view')).toBeNull();
    expect(createDialog()).toBeNull();
  });

  it('are listed in the shortcuts dialog’s Calendar section', async () => {
    await shown();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }),
    );
    const section = () =>
      [...document.querySelectorAll('section')].find(
        (el) => el.querySelector('h3')?.textContent === 'Calendar',
      );
    await eventually(() => expect(section()).toBeDefined());
    const text = section()!.textContent ?? '';
    for (const label of ['Today', 'Previous / next', 'Day / week / month', 'New event']) {
      expect(text).toContain(label);
    }
    // it opens on the calendar's keys, marked as this page's, and those for every page
    const titles = () => [...document.querySelectorAll('section h3')].map((h) => h.textContent);
    expect(titles()).toEqual(['Calendar', 'Everywhere', 'Dialogs and search']);
    expect(section()!.hasAttribute('data-here')).toBe(true);
    // the other pages' keys are a click away
    click(byText(document.body, 'button', 'Show all shortcuts'));
    await eventually(() =>
      expect(titles()).toEqual(
        expect.arrayContaining(['Everywhere', 'Lists', 'Calendar', 'Board', 'Dialogs and search']),
      ),
    );
  });
});
