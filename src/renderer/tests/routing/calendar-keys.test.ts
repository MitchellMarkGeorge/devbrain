import { afterEach, describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import type { WorkspaceId } from '@common/ids';
import { TaskStatus } from '@common/types';
import { toDateString } from '@common/dates';
import { FakeMain, workspace } from './fake-main';
import { fakeCalendar, fakeEvent, FakeCalendar } from './fake-calendar';
import { fakeTask, FakeTasks } from './fake-tasks';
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

  it('close a card with Esc, back on its event', async () => {
    await shown();
    const review = eventEl('Design Review')!;
    review.focus();
    key('Enter', review);
    const popup = () => document.querySelector<HTMLElement>('[data-testid="calendar-card"]');
    const card = () => popup()?.querySelector<HTMLElement>('[role="group"]');
    await eventually(() => expect(document.activeElement).toBe(card()));
    // Tab staying in the card (Base UI's `trap-focus`) needs a browser's layout:
    // e2e/flows/keyboard-focus.spec.ts presses it
    key('Escape', document.activeElement!);
    await eventually(() => expect(popup()).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(eventEl('Design Review')));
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

describe('To schedule’s keys', () => {
  const list = () => document.querySelector<HTMLElement>('[data-testid="calendar-to-schedule"]');
  const popup = () =>
    document.querySelector<HTMLElement>('[role="dialog"][aria-label="To schedule"]');
  const field = () => document.querySelector<HTMLInputElement>('[aria-label="Search tasks"]')!;
  const focused = () => document.activeElement;

  /** the popover open, over a task overdue and two with no date: two groups */
  async function opened() {
    const { main, app } = start(`/app/${WORK}/calendar`);
    main.taskStores.set(
      WORK,
      new FakeTasks([
        fakeTask('tsk_late', 'Refactor token refresh', {
          dueDate: toDateString(new Date(2020, 0, 1)),
        }),
        fakeTask('tsk_one', 'Integrate the database', { status: TaskStatus.IN_PROGRESS }),
        fakeTask('tsk_two', 'Audit OAuth scopes', { status: TaskStatus.IN_PROGRESS }),
      ]),
    );
    const button = () =>
      app.container.querySelector<HTMLElement>('[data-testid="calendar-to-schedule-button"]');
    await eventually(() => expect(button()?.textContent).toBe('To schedule3'));
    click(button());
    await eventually(() => expect(list()?.querySelectorAll('li')).toHaveLength(3));
    await eventually(() => expect(focused()).toBe(popup()));
    return { app, rows: [...list()!.querySelectorAll('li')] };
  }

  it('move through the tasks, across the groups, from opening it; the calendar stays put', async () => {
    const { app, rows } = await opened();
    const path = app.path();
    key('j');
    expect(focused()).toBe(rows[0]);
    key('j');
    expect(focused()).toBe(rows[1]);
    key('ArrowDown');
    expect(focused()).toBe(rows[2]);
    // it stops at the ends
    key('ArrowDown');
    expect(focused()).toBe(rows[2]);
    key('k');
    key('ArrowUp');
    expect(focused()).toBe(rows[0]);
    key('End');
    expect(focused()).toBe(rows[2]);
    // Tab stops at one row, the last focused
    await eventually(() => expect(rows.map((row) => row.tabIndex)).toEqual([-1, -1, 0]));
    expect(app.path()).toBe(path);
  });

  it('type in the search, where ↓ goes to the first task, and leave ↵ to the buttons', async () => {
    const { rows } = await opened();
    field().focus();
    expect(key('j').defaultPrevented).toBe(false);
    expect(focused()).toBe(field());
    key('ArrowDown');
    expect(focused()).toBe(rows[0]);
    document.querySelector<HTMLElement>('button[aria-label^="Group by"]')!.focus();
    expect(key('o').defaultPrevented).toBe(false);
    expect(document.querySelector('[data-testid="schedule-time"]')).toBeNull();
  });

  it.each(['Enter', 'o', ' '])('open Schedule time for the focused task: "%s"', async (pressed) => {
    await opened();
    key('j');
    key(pressed);
    await eventually(() =>
      expect(document.querySelector('[data-testid="schedule-time-task"]')?.textContent).toBe(
        'Refactor token refresh',
      ),
    );
    await eventually(() => expect(list()).toBeNull());
  });
});
