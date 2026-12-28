import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';
import type { Editor } from '@tiptap/core';
import type { WorkspaceId } from '@common/ids';
import { EventResponse, LinkState, Provider, TaskStatus } from '@common/types';
import { queryClient, queryInvalidator } from '@renderer/ipc';
import { FakeMain, workspace } from './fake-main';
import { fakeCalendar, fakeEvent, FakeCalendar } from './fake-calendar';
import { fakeNote, fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, menuItem, startApp, stopApps } from './harness';
import { parseDateString, toDateString } from '@common/dates';

// The calendar page (/app/$workspaceId/calendar) over a fake main's calendars and events: the
// URL drives the view and the range read, the filter writes each calendar's visibility, and the
// sheet at ?sheet= shows an event (or a task, or the event's note), edits it, and asks which
// occurrences for a series.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

// Monday 22 June 2026: a week of its own from Monday
const MONDAY = new Date(2026, 5, 22);
const at = (days: number, hour: number) =>
  DateTime.fromJSDate(MONDAY).plus({ days, hours: hour }).toJSDate();
// the day `days` after Monday, as a task's due date is stored
const day = (days: number) => toDateString(new Date(2026, 5, 22 + days));

function mainWith(calendar: FakeCalendar, tasks = new FakeTasks()) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.calendarStores.set(WORK, calendar);
  main.taskStores.set(WORK, tasks);
  return main;
}

function store() {
  return new FakeCalendar(
    [
      fakeCalendar('cal_work', 'Work', { isPrimary: true }),
      fakeCalendar('cal_home', 'Personal', { color: '#f59e0b' }),
    ],
    [
      fakeEvent('evt_review', 'Design Review', at(0, 13), {
        location: 'Room 4B',
        meetingUrl: 'https://meet.example.com/review',
      }),
      fakeEvent('evt_standup', 'Daily Standup', at(0, 9), {
        recurrenceRule: 'RRULE:FREQ=DAILY',
      }),
      fakeEvent('evt_gym', 'Gym', at(1, 18), { calendarId: 'cal_home' as never }),
    ],
  );
}

const page = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-testid="calendar-page"]');
const sheet = () => document.querySelector<HTMLElement>('[data-testid="event-sheet"]');
// the card a click opens beside an item
const card = () => document.querySelector<HTMLElement>('[data-testid="calendar-card"]');
const noteSheet = () => document.querySelector<HTMLElement>('[data-testid="note-sheet"]');
// the event sheet's "…" menu, open: Favorite, and Delete event for one that can be deleted
async function eventMenu() {
  click(document.querySelector('[data-testid="event-sheet"] button[aria-label="More actions"]'));
  return menuItem('Favorite');
}
// a property the event's sheet shows once added: "+ Add", then its item (Location, Meeting link)
async function addEventField(name: string) {
  const sheet = document.querySelector<HTMLElement>('[data-testid="event-sheet"]')!;
  click(byText(sheet, 'button', 'Add'));
  click(await menuItem(name));
}
// the bar an event's unsaved changes bring up at its sheet's foot, and its Save
const draftBar = () => document.querySelector<HTMLElement>('[data-testid="event-draft"]');
const saveButton = () => byText(draftBar()!, 'button', 'Save') as HTMLButtonElement;
const pressSave = () => click(saveButton());
const scopeDialog = () => document.querySelector<HTMLElement>('[data-testid="scope-dialog"]');
const titleInput = () =>
  sheet()?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]');
function typeTitle(text: string) {
  const field = titleInput()!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
const strip = () => document.querySelector<HTMLElement>('[data-testid="event-strip"]');
// whichever sheet is on screen, and its ×
const openSheet = () => document.querySelector<HTMLElement>('[data-sheet]');
const closeButton = () =>
  openSheet()?.querySelector<HTMLElement>('button[aria-label="Close"]') ?? null;
const pressEscape = (target: EventTarget = document.body) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }),
  );
// FullCalendar draws each event as a button in its day's list
const events = (title: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-testid="calendar-page"] [role="listitem"] > [role="button"]',
    ),
  ].filter((el) => el.textContent?.includes(title));
const eventEl = (title: string): HTMLElement | undefined => events(title)[0];
const search = (app: { path(): string }) => new URL(app.path(), 'http://x').searchParams;
// how many times a calendar's events were read for the week of Monday 22 June
const weekReads = (main: FakeMain, calendarId: string) =>
  main
    .callsTo('events.listForCalendar')
    .map((call) => call.input as { start: Date; calendarIds?: string[] })
    .filter(
      (input) =>
        input.start.getTime() === MONDAY.getTime() && input.calendarIds?.[0] === calendarId,
    ).length;

// the rich text editor of a dialog's description
function editorOf(dialog: HTMLElement): Editor {
  const description = dialog.querySelector('[role="textbox"][aria-label="Description"]');
  return (description as unknown as { editor: Editor }).editor;
}

describe('the calendar page', () => {
  it('draws the week the URL names, reading each visible calendar for that range', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    expect(page(app.container)?.dataset.view).toBe('week');
    expect(app.text()).toContain('June 2026');
    expect(eventEl('Gym')).toBeDefined();
    const reads = main.callsTo('events.listForCalendar').map((call) => call.input as never);
    // the week Monday 22 to Monday 29, per calendar
    expect(reads).toContainEqual({
      start: MONDAY,
      end: at(7, 0),
      calendarIds: ['cal_work'],
    });
    expect(reads).toContainEqual({ start: MONDAY, end: at(7, 0), calendarIds: ['cal_home'] });
    // and the weeks either side, so ‹ and › draw at once
    expect(reads).toContainEqual({ start: at(-7, 0), end: MONDAY, calendarIds: ['cal_work'] });
    expect(reads).toContainEqual({ start: at(7, 0), end: at(14, 0), calendarIds: ['cal_work'] });
  });

  it('reads the range once, and draws a change core reports whatever else is cached', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    // the loader and the page share one read of each calendar's week
    expect(weekReads(main, 'cal_work')).toBe(1);
    expect(weekReads(main, 'cal_home')).toBe(1);

    // what React Query drops after a while: every query nothing on screen reads. The grid's own
    // must not be among them, or a change would have nothing to refetch
    for (const query of queryClient.getQueryCache().getAll()) {
      if (query.getObserversCount() === 0) queryClient.getQueryCache().remove(query);
    }
    calendar.events.push(fakeEvent('evt_retro', 'Retro', at(2, 15)));
    await queryInvalidator.onChanged(['event']);
    await eventually(() => expect(eventEl('Retro')).toBeDefined());
    expect(weekReads(main, 'cal_work')).toBe(2);
  });

  it('reads the weeks either side again after a change, so a step draws them as they are now', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    const readsFrom = (start: Date) =>
      main
        .callsTo('events.listForCalendar')
        .map((call) => call.input as { start: Date; calendarIds?: string[] })
        .filter(
          (input) =>
            input.start.getTime() === start.getTime() && input.calendarIds?.[0] === 'cal_work',
        ).length;
    await eventually(() => expect(readsFrom(at(7, 0))).toBe(1));
    expect(readsFrom(at(-7, 0))).toBe(1);

    // next week gets an event while this one is shown
    calendar.events.push(fakeEvent('evt_offsite', 'Offsite', at(8, 10)));
    await queryInvalidator.onChanged(['event']);
    expect(readsFrom(at(7, 0))).toBe(2);
    expect(readsFrom(at(-7, 0))).toBe(2);

    // the step draws it from what was read, with no read of that week left to make
    click(app.container.querySelector('[aria-label="Next week"]'));
    await eventually(() => expect(eventEl('Offsite')).toBeDefined());
    expect(readsFrom(at(7, 0))).toBe(2);
  });

  it("draws each calendar's answer to a change as it comes, with the skeleton while one lasts", async () => {
    const calendar = store();
    const main = mainWith(calendar);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Gym')).toBeDefined());

    // from here Personal answers only when released
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    main.routes.set('events.listForCalendar', async (args) => {
      const { start, end, calendarIds } = args as {
        start: Date;
        end: Date;
        calendarIds?: string[];
      };
      if (calendarIds?.[0] === 'cal_home') await held;
      return [calendar.listForCalendar(start, end, calendarIds), []];
    });
    calendar.events.push(
      fakeEvent('evt_retro', 'Retro', at(2, 15)),
      fakeEvent('evt_dentist', 'Dentist', at(3, 8), { calendarId: 'cal_home' as never }),
    );
    const refetched = queryInvalidator.onChanged(['event']);
    await eventually(() => expect(weekReads(main, 'cal_work')).toBe(2));
    // Work has answered and is drawn; Personal's events stay as they were
    await eventually(() => expect(eventEl('Retro')).toBeDefined());
    expect(eventEl('Gym')).toBeDefined();
    expect(eventEl('Dentist')).toBeUndefined();
    // the read has lasted: the skeleton
    await eventually(() =>
      expect(document.querySelector('[data-testid="calendar-loading"]')).not.toBeNull(),
    );
    release();
    await refetched;
    await eventually(() => expect(eventEl('Dentist')).toBeDefined());
    expect(eventEl('Retro')).toBeDefined();
    await eventually(() =>
      expect(document.querySelector('[data-testid="calendar-loading"]')).toBeNull(),
    );
  });

  it("says the calendar couldn't be loaded when a read fails, and reads it again with Retry", async () => {
    const calendar = store();
    const main = mainWith(calendar);
    let failing = true;
    main.routes.set('events.listForCalendar', (args) => {
      const { start, end, calendarIds } = args as {
        start: Date;
        end: Date;
        calendarIds?: string[];
      };
      if (failing && calendarIds?.[0] === 'cal_work') {
        throw FakeMain.error('internal', 'The database is locked');
      }
      return [calendar.listForCalendar(start, end, calendarIds), []];
    });
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    const error = () => document.querySelector<HTMLElement>('[data-testid="calendar-error"]');
    await eventually(() =>
      expect(error()?.textContent).toContain("The calendar couldn't be loaded"),
    );
    expect(document.querySelector('[data-testid="calendar-loading"]')).toBeNull();

    failing = false;
    // the read again waits: the message stays, its button saying it is under way
    const release = main.hold('events.listForCalendar');
    click(byText(error()!, 'button', 'Retry'));
    await eventually(() =>
      expect(byText(error()!, 'button', 'Retrying…')).toHaveProperty('disabled', true),
    );
    // not the week before standing in under the loading bar
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(error()).not.toBeNull();
    expect(document.querySelector('[data-testid="calendar-loading"]')).toBeNull();
    release();
    await eventually(() => expect(error()).toBeNull());
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    expect(eventEl('Gym')).toBeDefined();
  });

  it('keeps what it drew while a range not read before loads, its series repeating into it', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    expect(events('Daily Standup')).toHaveLength(7);

    // the month's reads (the week's and its neighbours' are a week long) wait to be released
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    main.routes.set('events.listForCalendar', async (args) => {
      const { start, end, calendarIds } = args as { start: Date; end: Date; calendarIds: string[] };
      if (end.getTime() - start.getTime() > 8 * 86_400_000) await held;
      return [calendar.listForCalendar(start, end, calendarIds), []];
    });
    calendar.events.push(fakeEvent('evt_offsite', 'Offsite', at(-14, 10)));
    await chooseView(app.container, 'Month');
    await eventually(() => expect(page(app.container)?.dataset.view).toBe('month'));
    // the week's events stand in: the series is on the month's other days already
    await eventually(() => expect(events('Daily Standup').length).toBeGreaterThan(7));
    expect(eventEl('Design Review')).toBeDefined();
    expect(eventEl('Offsite')).toBeUndefined();
    release();
    await eventually(() => expect(eventEl('Offsite')).toBeDefined());
  });

  it('adds a history entry for another view or date, so Back returns to the one before', async () => {
    const app = startApp(mainWith(store()), { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    await chooseView(app.container, 'Month');
    await eventually(() => expect(page(app.container)?.dataset.view).toBe('month'));
    click(app.container.querySelector('[aria-label="Next month"]'));
    await eventually(() => expect(search(app).get('date')).toBe('2026-07-24'));
    await chooseView(app.container, 'Day');
    await eventually(() => expect(search(app).get('view')).toBe('day'));

    app.router.history.back();
    await eventually(() => expect(search(app).get('view')).toBe('month'));
    expect(search(app).get('date')).toBe('2026-07-24');
    // the step to July was an entry of its own
    app.router.history.back();
    await eventually(() => expect(search(app).get('date')).toBe('2026-06-24'));
    expect(search(app).get('view')).toBe('month');
    app.router.history.back();
    await eventually(() => expect(search(app).get('view')).toBeNull());
    expect(search(app).get('date')).toBe('2026-06-24');
    await eventually(() => expect(page(app.container)?.dataset.view).toBe('week'));
  });

  it('switches view and steps through the range in the URL, Today removing the date', async () => {
    const app = startApp(mainWith(store()), { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    await chooseView(app.container, 'Month');
    await eventually(() => expect(search(app).get('view')).toBe('month'));
    await eventually(() => expect(page(app.container)?.dataset.view).toBe('month'));
    click(app.container.querySelector('[aria-label="Next month"]'));
    await eventually(() => expect(search(app).get('date')).toBe('2026-07-24'));
    await eventually(() => expect(app.text()).toContain('July 2026'));
    click(byText(app.container, 'button', 'Today'));
    await eventually(() => expect(search(app).get('date')).toBeNull());
  });

  it('opens a one-off event in the sheet, and Back closes it', async () => {
    const app = startApp(mainWith(store()), { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    openInSheet(eventEl('Design Review')!);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    expect(search(app).get('originalStart')).toBeNull();
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Design Review',
      ),
    );
    expect(sheet()?.querySelector('input[aria-label="Location"]')).toHaveProperty(
      'value',
      'Room 4B',
    );
    // its pills are named with what they show, as the time pills are ("Date: Mon, Jun 22")
    const pillNames = [...sheet()!.querySelectorAll('[aria-label]')].map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(pillNames).toContain('Date: Mon, Jun 22');
    expect(pillNames.some((name) => /^Repeat: \S/.test(name ?? ''))).toBe(true);
    expect(pillNames.some((name) => /^Calendar: \S/.test(name ?? ''))).toBe(true);
    expect(pillNames).not.toContain('Date');
    // a drag in it selects text rather than swiping it away
    expect(sheet()!.hasAttribute('data-base-ui-swipe-ignore')).toBe(true);
    app.router.history.back();
    await eventually(() => expect(search(app).get('sheet')).toBeNull());
    await eventually(() => expect(sheet()).toBeNull());
  });

  describe('an item opened in the sheet', () => {
    const tasks = () =>
      new FakeTasks(
        [],
        [],
        [fakeNote('nte_review', 'Design Review notes', { linkedEventId: 'evt_review' as never })],
      );
    const title = () =>
      sheet()?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')?.value;
    const noteCard = () => sheet()?.querySelector('[data-testid="event-note"]')?.textContent ?? '';
    // answers the event's note only after `ms`, or when released
    const slowNotes = (main: FakeMain, notes: FakeTasks, wait: Promise<unknown>) =>
      main.routes.set('notes.list', async ({ filter }) => {
        await wait;
        return [{ items: notes.listNotes(filter as never), nextCursor: null }, []];
      });
    const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // a read held until the test lets it go, so what is checked before then never races a timer
    const gate = () => {
      let open = () => {};
      const held = new Promise<void>((resolve) => (open = resolve));
      return { held, open };
    };
    // what `read` gives the first time the page's DOM changes and `shown` holds: the frame the
    // sheet first draws the item in
    const firstFrame = <T>(shown: () => boolean, read: () => T) =>
      new Promise<T>((resolve) => {
        const observer = new MutationObserver(() => {
          if (!shown()) return;
          observer.disconnect();
          resolve(read());
        });
        observer.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
      });

    it('is drawn whole on its first frame: its loader reads what its sections draw from', async () => {
      const notes = tasks();
      const main = mainWith(store(), notes);
      const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
      await eventually(() => expect(eventEl('Design Review')).toBeDefined());

      const read = gate();
      slowNotes(main, notes, read.held);
      const first = firstFrame(
        () => sheet() !== null,
        () => ({ title: title(), note: noteCard(), busy: sheet()!.querySelector('[aria-busy]') }),
      );
      openInSheet(eventEl('Design Review')!);
      // the page as it was until the sheet's reads are in
      await after(5);
      expect(sheet()).toBeNull();
      expect(page(app.container)).not.toBeNull();
      read.open();
      const frame = await first;
      expect(frame.title).toBe('Design Review');
      expect(frame.note).toContain('Design Review notes');
      expect(frame.busy).toBeNull();
    });

    it('keeps the item before in the sheet until the next one is read', async () => {
      const notes = tasks();
      const main = mainWith(store(), notes);
      startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_gym` });
      await eventually(() => expect(title()).toBe('Gym'));

      const read = gate();
      slowNotes(main, notes, read.held);
      const first = firstFrame(
        () => title() === 'Design Review',
        () => noteCard(),
      );
      openInSheet(eventEl('Design Review')!);
      await after(5);
      expect(title()).toBe('Gym');
      read.open();
      expect(await first).toContain('Design Review notes');
    });

    it('stops waiting for a read that lasts, the sheet then loading it itself', async () => {
      const notes = tasks();
      const main = mainWith(store(), notes);
      const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
      await eventually(() => expect(eventEl('Design Review')).toBeDefined());

      let release = () => {};
      slowNotes(main, notes, new Promise<void>((resolve) => (release = resolve)));
      openInSheet(eventEl('Design Review')!);
      // the event itself was read: drawn, with its note still to come, and the page never pending
      await eventually(() => expect(title()).toBe('Design Review'));
      expect(noteCard()).not.toContain('Design Review notes');
      expect(page(app.container)).not.toBeNull();
      release();
      await eventually(() => expect(noteCard()).toContain('Design Review notes'));
    });
  });

  it("opens an event's card on a click, with no URL param or history entry, and its sheet from Open", async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    const href = app.router.state.location.href;
    click(eventEl('Design Review')!);
    await eventually(() => expect(card()?.textContent).toContain('Design Review'));
    // the card's popup is named by the event's title
    const labelledBy = card()!.getAttribute('aria-labelledby')!;
    expect(document.getElementById(labelledBy)?.textContent).toBe('Design Review');
    // its calendar and place; Join for its link
    expect(card()!.textContent).toContain('Work');
    expect(card()!.textContent).toContain('Room 4B');
    click(byText(card()!, 'button', 'Join'));
    await eventually(() =>
      expect(main.callsTo('workspace.openUrl').map((call) => call.input)).toEqual([
        { url: 'https://meet.example.com/review' },
      ]),
    );
    // a look: the URL is as it was
    expect(app.router.state.location.href).toBe(href);
    // a link main won't open is said, rather than Join doing nothing
    main.routes.set('workspace.openUrl', () => {
      throw FakeMain.error('invalid_input', 'Not a web address');
    });
    click(byText(card()!, 'button', 'Join'));
    await eventually(() =>
      expect(document.body.textContent).toContain("Couldn't open the meeting link"),
    );

    // Esc closes it
    pressEscape(document.activeElement ?? document.body);
    await eventually(() => expect(card()).toBeNull());
    expect(app.router.state.location.href).toBe(href);

    // Open shows the sheet, and the card goes
    click(eventEl('Design Review')!);
    await eventually(() => expect(card()).not.toBeNull());
    click(byText(card()!, 'button', 'Open'));
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    await eventually(() => expect(card()).toBeNull());
  });

  it("deletes an event from its card after confirming, and unschedules a task's time from its card", async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_refresh', 'Refresh token rotation', { dueDate: day(3) }),
    ]);
    const main = mainWith(store(), tasks);
    main.timeBlocks.push({
      id: 'tbk_tue' as never,
      taskId: 'tsk_refresh' as never,
      startAt: at(1, 10),
      endAt: at(1, 12),
      task: { id: 'tsk_refresh' as never, title: '', status: 0 as never },
      createdAt: MONDAY,
      updatedAt: MONDAY,
    });
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    const trash = (label: string) =>
      card()!.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    const href = app.router.state.location.href;

    // an event: its trash asks first, as the sheet's Delete event does, then deletes it
    click(eventEl('Design Review')!);
    await eventually(() => expect(card()?.textContent).toContain('Design Review'));
    click(trash('Delete event'));
    await eventually(() => expect(document.body.textContent).toContain('Delete "Design Review"?'));
    expect(main.callsTo('events.delete')).toHaveLength(0);
    click(byText(document.body, 'button', 'Delete event'));
    await eventually(() =>
      expect(main.callsTo('events.delete').map((call) => call.input)).toEqual([
        { id: 'evt_review' },
      ]),
    );
    await eventually(() => expect(eventEl('Design Review')).toBeUndefined());
    await eventually(() => expect(card()).toBeNull());

    // a task's time: Unschedule removes that time, the task untouched
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(1));
    click(events('Refresh token rotation')[0]);
    await eventually(() => expect(card()?.textContent).toContain('Refresh token rotation'));
    click(trash('Unschedule'));
    await eventually(() =>
      expect(main.callsTo('timeBlocks.delete').map((call) => call.input)).toEqual([
        { id: 'tbk_tue' },
      ]),
    );
    expect(main.callsTo('tasks.update')).toHaveLength(0);
    // back on the day it is due: a task with no time there, so nothing to unschedule
    await eventually(() =>
      expect(events('Refresh token rotation')[0]?.textContent).not.toContain('10:00'),
    );
    click(events('Refresh token rotation')[0]);
    await eventually(() => expect(card()?.textContent).toContain('Refresh token rotation'));
    expect(trash('Unschedule')).toBeNull();
    expect(app.router.state.location.href).toBe(href);
  });

  it("opens a task's card from its pill: Mark done completes it, Open shows its sheet", async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_guide', 'Write PKCE migration guide', {
        dueDate: day(1),
        priority: 3 as never,
      }),
    ]);
    const main = mainWith(store(), tasks);
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Write PKCE migration guide')).toBeDefined());
    click(eventEl('Write PKCE migration guide')!);
    await eventually(() => expect(card()?.textContent).toContain('Write PKCE migration guide'));
    expect(card()!.textContent).toContain('Not started');
    expect(search(app).get('sheet')).toBeNull();
    click(byText(card()!, 'button', 'Mark done'));
    await eventually(() => expect(card()).toBeNull());
    await eventually(() =>
      expect(main.callsTo('tasks.updateStatus').map((call) => call.input)).toEqual([
        { id: 'tsk_guide', status: TaskStatus.COMPLETED },
      ]),
    );

    click(eventEl('Write PKCE migration guide')!);
    await eventually(() => expect(card()).not.toBeNull());
    click(byText(card()!, 'button', 'Open'));
    await eventually(() => expect(search(app).get('sheet')).toBe('tsk_guide'));
  });

  it("offers no Mark done on a synced task's card, whose status is its provider's", async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_linear', 'Fix the token refresh race', {
        dueDate: day(1),
        external: {
          provider: Provider.LINEAR,
          state: LinkState.SYNCED,
          key: 'ENG-124',
          url: 'https://linear.app/devbrain/issue/ENG-124',
          statusLabel: 'Todo',
          priorityLabel: null,
          lastSyncedAt: new Date(),
        },
      }),
    ]);
    const main = mainWith(store(), tasks);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Fix the token refresh race')).toBeDefined());
    click(eventEl('Fix the token refresh race')!);
    await eventually(() => expect(card()?.textContent).toContain('Fix the token refresh race'));
    const labels = [...card()!.querySelectorAll('button')].map((button) => button.textContent);
    expect(labels).not.toContain('Mark done');
    expect(labels).toContain('Schedule');
  });

  it("opens Schedule time from a task's card, over the calendar, on the week it shows", async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_due', 'Write the rollout plan', { dueDate: day(2) }),
    ]);
    const main = mainWith(store(), tasks);
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Write the rollout plan')).toBeDefined());
    const path = app.path();
    click(eventEl('Write the rollout plan')!);
    await eventually(() => expect(card()?.textContent).toContain('Write the rollout plan'));
    click(byText(card()!, 'button', 'Schedule'));
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    await eventually(() => expect(dialog()).not.toBeNull());
    // the card closes; the calendar stays as it was beneath
    await eventually(() => expect(card()).toBeNull());
    expect(app.path()).toBe(path);
    await eventually(() =>
      expect(dialog()!.querySelector('[data-testid="schedule-time-task"]')?.textContent).toBe(
        'Write the rollout plan',
      ),
    );
    // the week the calendar shows (its due day's), not today's
    await eventually(() =>
      expect(
        dialog()!.querySelector('[data-view="week"] [data-date]')?.getAttribute('data-date'),
      ).toBe('2026-06-22'),
    );
  });

  it('gives each item opened in the sheet a history entry, so Back returns to the one before', async () => {
    const app = startApp(mainWith(store()), { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    openInSheet(eventEl('Design Review')!);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    openInSheet(eventEl('Gym')!);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_gym'));
    // the item already shown adds no entry
    openInSheet(eventEl('Gym')!);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_gym'));

    app.router.history.back();
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    app.router.history.back();
    await eventually(() => expect(search(app).get('sheet')).toBeNull());
  });

  it('closes with × or Esc as an entry of its own, whatever was opened before, and Back reopens it', async () => {
    for (const close of [() => click(closeButton()), () => pressEscape()]) {
      const app = startApp(mainWith(store()), { url: `/app/${WORK}/calendar?date=2026-06-22` });
      await eventually(() => expect(eventEl('Design Review')).toBeDefined());
      openInSheet(eventEl('Design Review')!);
      await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
      openInSheet(eventEl('Gym')!);
      await eventually(() => expect(search(app).get('sheet')).toBe('evt_gym'));
      await eventually(() => expect(closeButton()).not.toBeNull());
      const entries = app.router.history.length;
      close();
      // closed, not back at the event before
      await eventually(() => expect(search(app).get('sheet')).toBeNull());
      await eventually(() => expect(openSheet()).toBeNull());
      expect(app.router.history.length).toBe(entries + 1);
      app.router.history.back();
      await eventually(() => expect(search(app).get('sheet')).toBe('evt_gym'));
      app.router.history.back();
      await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
      app.router.history.back();
      await eventually(() => expect(search(app).get('sheet')).toBeNull());
      stopApps();
    }
  });

  it('closes a sheet opened from a link the same way', async () => {
    const app = startApp(mainWith(store()), {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review`,
    });
    await eventually(() => expect(closeButton()).not.toBeNull());
    click(closeButton());
    await eventually(() => expect(search(app).get('sheet')).toBeNull());
    expect(app.router.history.length).toBe(2);
    app.router.history.back();
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
  });

  it('records each item its sheet shows in Recents, once, and never one that is gone', async () => {
    const calendar = store();
    // Wednesday's standup has a row of its own
    calendar.events.push(
      fakeEvent('evt_moved', 'Daily Standup', at(2, 11), {
        seriesId: 'evt_standup' as never,
        originalStartAt: at(2, 9),
      }),
    );
    const standup = calendar.events.find(({ id }) => id === 'evt_standup')!;
    standup.exdates = [at(2, 9)];
    const main = mainWith(
      calendar,
      new FakeTasks(
        [fakeTask('tsk_guide', 'Write the guide')],
        [],
        [fakeNote('nte_loose', 'Loose notes')],
      ),
    );
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review` });
    const viewed = () =>
      main.callsTo('recents.recordView').map((call) => (call.input as { id: string }).id);
    const show = (sheet: string, originalStart?: string) =>
      app.router.navigate({
        to: '/app/$workspaceId/calendar',
        params: { workspaceId: WORK },
        search: { date: '2026-06-22', sheet, originalStart } as never,
      });
    await eventually(() => expect(viewed()).toEqual(['evt_review']));
    await show('tsk_guide');
    await eventually(() => expect(viewed()).toEqual(['evt_review', 'tsk_guide']));
    // an occurrence is recorded as its series, one with a row of its own as that row
    await show('evt_standup', at(1, 9).toISOString());
    await eventually(() => expect(viewed().slice(2)).toEqual(['evt_standup']));
    await show('evt_standup', at(2, 9).toISOString());
    await eventually(() => expect(viewed().slice(3)).toEqual(['evt_moved']));
    await show('nte_loose');
    await eventually(() => expect(viewed().slice(4)).toEqual(['nte_loose']));
    await show('tsk_gone');
    await eventually(() => expect(openSheet()?.textContent).toContain('task'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(viewed()).toHaveLength(5);
  });

  it('keeps the sheet through another week or view, and closes it for good after', async () => {
    const app = startApp(mainWith(store()), { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    openInSheet(eventEl('Design Review')!);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    click(app.container.querySelector('[aria-label="Next week"]'));
    await eventually(() => expect(search(app).get('date')).toBe('2026-06-29'));
    expect(search(app).get('sheet')).toBe('evt_review');
    await eventually(() => expect(closeButton()).not.toBeNull());
    click(closeButton());
    await eventually(() => expect(search(app).get('sheet')).toBeNull());
    expect(search(app).get('date')).toBe('2026-06-29');
    // Back undoes the close, then the week
    app.router.history.back();
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    expect(search(app).get('date')).toBe('2026-06-29');
  });

  it("opens a task's linked event in the same sheet, keeping the view", async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_guide', 'Write PKCE migration guide', {
        dueDate: day(1),
        linkedEventId: 'evt_review' as never,
      }),
    ]);
    const app = startApp(mainWith(store(), tasks), {
      url: `/app/${WORK}/calendar?date=2026-06-22&view=day&sheet=tsk_guide`,
    });
    const taskSheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
    await eventually(() => expect(byText(taskSheet()!, 'button', 'Design Review')).not.toBeNull());
    // the link's pill opens the event here, as the task page's rail opens it on its day; Change
    // and Remove are in the sheet's "…" menu, as on the page
    click(byText(taskSheet()!, 'button', 'Design Review'));
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    expect(search(app).get('view')).toBe('day');
  });

  it("ignores an id its sheet doesn't show, and the params sheets had before", async () => {
    const app = startApp(mainWith(store()), {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=prj_auth&open=evt_review`,
    });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    // the bad id leaves the URL; the older param is no param of the page's, so it is never read
    expect(search(app).get('sheet')).toBeNull();
    expect(openSheet()).toBeNull();
    openInSheet(eventEl('Gym')!);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_gym'));
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty('value', 'Gym'),
    );
    await eventMenu();
    expect(await menuItem('Delete event')).not.toBeNull();
  });

  it('opens an occurrence of a series with its start, and asks which events an edit changes', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(events('Daily Standup')).toHaveLength(7));
    openInSheet(events('Daily Standup')[2]);
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_standup'));
    expect(new Date(search(app).get('originalStart')!)).toEqual(at(2, 9));

    const locationInput = () =>
      sheet()?.querySelector<HTMLInputElement>('input[aria-label="Location"]');
    // none yet: its row is added from "+ Add", focused
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Daily Standup',
      ),
    );
    await addEventField('Location');
    await eventually(() => expect(locationInput()).toBeTruthy());
    const location = locationInput()!;
    location.focus();
    setInput(location, 'Room 2A');
    location.blur();
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="scope-dialog"]');
    // leaving the field asks nothing: Save does
    await eventually(() => expect(draftBar()?.textContent).toContain('Event changed'));
    expect(dialog()).toBeNull();
    pressSave();
    await eventually(() => expect(dialog()?.textContent).toContain('Change "Daily Standup"?'));
    expect(dialog()!.textContent).toContain('you changed its location');
    expect(dialog()!.textContent).toContain('This event');
    expect(dialog()!.textContent).toContain('This and following events');
    expect(dialog()!.textContent).toContain('All events');
    click(byText(dialog()!, 'button', 'Save'));
    await eventually(() => expect(main.callsTo('events.updateOccurrence')).toHaveLength(1));
    expect(main.callsTo('events.updateOccurrence')[0].input).toEqual({
      seriesId: 'evt_standup',
      originalStartAt: at(2, 9),
      scope: 'this',
      location: 'Room 2A',
    });
    // the sheet moves to the occurrence's own row
    await eventually(() =>
      expect(search(app).get('sheet')).toBe(`evt_standup_${at(2, 9).getTime()}`),
    );
  });

  const descriptionOf = () =>
    sheet()?.querySelector<HTMLElement>('[role="textbox"][aria-label="Description"]');
  // a copy of the event each time, as IPC sends one: never the stored row
  function copyingReads(main: FakeMain, calendar: FakeCalendar) {
    main.routes.set('events.get', (args) => [structuredClone(calendar.find(args.id)), []]);
  }

  it('saves a description on Save, not as it is typed, and leaves the editor alone', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    copyingReads(main, calendar);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review` });
    await eventually(() => expect(descriptionOf()).toBeTruthy());
    const editor = (descriptionOf() as unknown as { editor: Editor }).editor;

    editor.chain().focus('end').insertContent('Bring the mocks').run();
    const document = editor.state.doc;
    await eventually(() => expect(draftBar()?.textContent).toContain('Event changed'));
    window.dispatchEvent(new Event('blur'));
    descriptionOf()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(main.callsTo('events.update')).toHaveLength(0);

    pressSave();
    await eventually(() => expect(draftBar()).toBeNull());
    expect(main.callsTo('events.update').map((call) => call.input)).toEqual([
      { id: 'evt_review', description: 'Bring the mocks' },
    ]);
    expect(editor.state.doc).toBe(document);

    // a change from outside is shown, and one made while editing waits for the draft
    calendar.update('evt_review', { description: 'Rewritten elsewhere' });
    main.push('db.changes', { entities: ['event'] });
    await eventually(() => expect(editor.getMarkdown()).toBe('Rewritten elsewhere'));
    editor.chain().focus('end').insertContent(', mine').run();
    await eventually(() => expect(draftBar()).not.toBeNull());
    calendar.update('evt_review', { description: 'Again elsewhere' });
    main.push('db.changes', { entities: ['event'] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(editor.getMarkdown()).toBe('Rewritten elsewhere, mine');
    click(byText(draftBar()!, 'button', 'Discard'));
    await eventually(() => expect(editor.getMarkdown()).toBe('Again elsewhere'));
    expect(main.callsTo('events.update')).toHaveLength(1);
  });

  it('removes a meeting link when its field is cleared, and keeps one that is not a link', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review` });
    const meetingInput = () =>
      sheet()?.querySelector<HTMLInputElement>('input[aria-label="Meeting link"]');
    const join = () => byText(sheet()!, 'button', 'Join');
    await eventually(() => expect(meetingInput()?.value).toBe('meet.example.com/review'));
    expect(join()).not.toBeNull();

    // not a link: marked, and it can't be saved
    setInput(meetingInput()!, 'javascript:alert(1)');
    await eventually(() => expect(saveButton().disabled).toBe(true));
    expect(meetingInput()!.getAttribute('aria-invalid')).toBe('true');

    setInput(meetingInput()!, '');
    await eventually(() => expect(saveButton().disabled).toBe(false));
    pressSave();
    await eventually(() => expect(main.callsTo('events.update')).toHaveLength(1));
    expect(main.callsTo('events.update')[0].input).toEqual({
      id: 'evt_review',
      meetingUrl: null,
    });
    await eventually(() => expect(join()).toBeNull());
    // no link, no row: "+ Add" offers it again
    expect(meetingInput()).toBeNull();
    expect(calendar.find('evt_review')?.meetingUrl).toBeNull();
  });

  const standup = `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_standup&originalStart=${at(2, 9).toISOString()}`;

  it('asks once which events all the changes are for, and saves them as one edit', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    copyingReads(main, calendar);
    startApp(main, { url: standup });
    await eventually(() => expect(titleInput()?.value).toBe('Daily Standup'));
    typeTitle('Team Sync');
    const editor = (descriptionOf() as unknown as { editor: Editor }).editor;
    editor.chain().focus('end').insertContent('What changed').run();
    await eventually(() => expect(draftBar()?.textContent).toContain('Event changed'));
    // the grid draws the meeting as edited, and no other of its series
    await eventually(() => expect(events('Team Sync')).toHaveLength(1));
    expect(events('Daily Standup')).toHaveLength(6);

    // Cancel keeps the changes, still unsaved and still saying so
    pressSave();
    await eventually(() => expect(scopeDialog()).not.toBeNull());
    click(byText(scopeDialog()!, 'button', 'Cancel'));
    await eventually(() => expect(scopeDialog()).toBeNull());
    expect(titleInput()?.value).toBe('Team Sync');
    expect(draftBar()?.textContent).toContain('Event changed');
    await eventually(() => expect(saveButton().disabled).toBe(false));

    pressSave();
    await eventually(() => expect(scopeDialog()).not.toBeNull());
    click(byText(scopeDialog()!, '[role="radio"], label, button', 'All events'));
    click(byText(scopeDialog()!, 'button', 'Save'));
    await eventually(() => expect(events('Team Sync')).toHaveLength(7));
    await eventually(() => expect(draftBar()).toBeNull());
    expect(main.callsTo('events.update').map((call) => call.input)).toEqual([
      { id: 'evt_standup', title: 'Team Sync', description: 'What changed' },
    ]);
  });

  it('puts everything back on Discard, writing nothing', async () => {
    const main = mainWith(store());
    startApp(main, { url: standup });
    await eventually(() => expect(titleInput()?.value).toBe('Daily Standup'));
    typeTitle('');
    // an event needs a title
    await eventually(() => expect(saveButton().disabled).toBe(true));
    typeTitle('Team Sync');
    await eventually(() => expect(events('Team Sync')).toHaveLength(1));
    click(byText(draftBar()!, 'button', 'Discard'));
    await eventually(() => expect(titleInput()?.value).toBe('Daily Standup'));
    await eventually(() => expect(draftBar()).toBeNull());
    await eventually(() => expect(events('Daily Standup')).toHaveLength(7));
    expect(main.callsTo('events.update')).toHaveLength(0);
    // typed back to what is saved, nothing is unsaved
    typeTitle('Daily Standup!');
    await eventually(() => expect(draftBar()).not.toBeNull());
    typeTitle('Daily Standup');
    await eventually(() => expect(draftBar()).toBeNull());
  });

  it('keeps the changes when the save fails', async () => {
    const main = mainWith(store());
    main.routes.set('events.update', () => {
      throw new Error('disk full');
    });
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review` });
    await eventually(() => expect(titleInput()?.value).toBe('Design Review'));
    typeTitle('Design Crit');
    await eventually(() => expect(draftBar()).not.toBeNull());
    pressSave();
    await eventually(() => expect(main.callsTo('events.update')).toHaveLength(1));
    await eventually(() => expect(saveButton().disabled).toBe(false));
    expect(titleInput()?.value).toBe('Design Crit');
  });

  it('asks before leaving unsaved changes, but not to show another week beside them', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: standup });
    await eventually(() => expect(titleInput()?.value).toBe('Daily Standup'));
    typeTitle('Team Sync');
    await eventually(() => expect(draftBar()).not.toBeNull());
    const question = () =>
      [...document.querySelectorAll<HTMLElement>('[role="alertdialog"]')].find((dialog) =>
        dialog.textContent?.includes('Discard your changes?'),
      );

    // another week, with the event still in the sheet
    const search0 = search(app);
    await app.router.navigate({
      href: `/app/${WORK}/calendar?date=2026-06-29&sheet=evt_standup&originalStart=${search0.get('originalStart')}`,
    });
    expect(search(app).get('date')).toBe('2026-06-29');
    expect(question()).toBeUndefined();
    expect(titleInput()?.value).toBe('Team Sync');

    // ×: Keep editing stays, with the changes
    click(closeButton());
    await eventually(() => expect(question()?.textContent).toContain('title of "Daily Standup"'));
    click(byText(question()!, 'button', 'Keep editing'));
    await eventually(() => expect(question()).toBeUndefined());
    expect(search(app).get('sheet')).toBe('evt_standup');
    expect(titleInput()?.value).toBe('Team Sync');

    // another page: Discard changes goes there
    void app.router.navigate({ href: `/app/${WORK}/tasks` });
    await eventually(() => expect(question()).toBeDefined());
    click(byText(question()!, 'button', 'Discard changes'));
    await eventually(() => expect(app.path()).toContain('/tasks'));
    expect(main.callsTo('events.update')).toHaveLength(0);
  });

  it('shows how soon a meeting is with Join under its title, and stars it from "…"', async () => {
    const main = mainWith(store());
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review` });
    const line = () => document.querySelector<HTMLElement>('[data-testid="event-countdown"]');
    await eventually(() => expect(line()).not.toBeNull());
    // the main action where the sheet starts: Join, beside how soon
    expect(byText(line()!, 'button', 'Join')).not.toBeNull();
    click(await eventMenu());
    await eventually(() =>
      expect(main.callsTo('events.setFavorite').map((call) => call.input)).toEqual([
        { id: 'evt_review', favorite: true },
      ]),
    );
  });

  it('says the event was deleted when it goes while its sheet is open', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review` });
    const sheet = () => document.querySelector<HTMLElement>('[data-testid="event-sheet"]');
    await eventually(() => expect(sheet()?.querySelector('form')).not.toBeNull());
    // read itself, not only drawn from the grid's row
    await eventually(() => expect(main.callsTo('events.get')).not.toHaveLength(0));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sheet()?.querySelector('form')).not.toBeNull();
    // deleted from its card on the grid, not from the sheet
    calendar.delete('evt_review' as never);
    main.push('db.changes', { entities: ['event'] });
    await eventually(() =>
      expect(document.querySelector('[data-testid="sheet-gone"]')?.textContent).toContain(
        'This event was deleted',
      ),
    );
    expect(sheet()?.querySelector('form') ?? null).toBeNull();
  });

  it('deletes a one-off event after confirming, closing the sheet', async () => {
    const main = mainWith(store());
    const app = startApp(main, {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review`,
    });
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Design Review',
      ),
    );
    await eventMenu();
    click(await menuItem('Delete event'));
    await eventually(() => expect(document.body.textContent).toContain('Delete "Design Review"?'));
    click(byText(document.body, 'button', 'Delete event'));
    await eventually(() => expect(main.callsTo('events.delete')).toHaveLength(1));
    expect(main.callsTo('events.delete')[0].input).toEqual({ id: 'evt_review' });
    await eventually(() => expect(search(app).get('sheet')).toBeNull());
    await eventually(() => expect(eventEl('Design Review')).toBeUndefined());
  });

  it('shows a Google event read-only, with the response', async () => {
    const calendar = store();
    calendar.calendars.push(
      fakeCalendar('cal_eng', 'Engineering', { sourceId: 'src_google' as never }),
    );
    calendar.events.push(
      fakeEvent('evt_allhands', 'Engineering All-hands', at(4, 11), {
        calendarId: 'cal_eng' as never,
        response: EventResponse.ACCEPTED,
        external: {
          provider: Provider.GOOGLE_CALENDAR,
          state: LinkState.SYNCED,
          key: null,
          url: 'https://calendar.google.com/event?eid=1',
          statusLabel: null,
          priorityLabel: null,
          lastSyncedAt: new Date(),
        },
      }),
    );
    const main = mainWith(calendar);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_allhands` });
    await eventually(() => expect(sheet()?.textContent).toContain('Engineering All-hands'));
    // its values are words among the pills, each named by its tooltip, with no title to edit
    const properties = sheet()!.querySelector<HTMLElement>(
      '[role="group"][aria-label="Properties"]',
    )!;
    expect(properties.querySelector('[title="Calendar"]')?.textContent).toBe('Engineering');
    expect(properties.querySelector('[title="Response"]')?.textContent).toBe('Going');
    // nothing here changes them, and no list names them
    expect(properties.querySelector('button')).toBeNull();
    expect(sheet()!.querySelector('dl')).toBeNull();
    expect(sheet()!.querySelector('textarea[aria-label="Title"]')).toBeNull();
    // "…" has no Delete event: it is Google's
    await eventMenu();
    expect(byText(document.body, '[role="menuitem"]', 'Delete event')).toBeNull();
    pressEscape();
    // where ⤢ would be, it opens in Google Calendar
    click(sheet()!.querySelector('button[aria-label="Open in Google Calendar"]'));
    await eventually(() =>
      expect(main.callsTo('workspace.openUrl').map((call) => call.input)).toEqual([
        { url: 'https://calendar.google.com/event?eid=1' },
      ]),
    );
  });

  it('shows the task sheet for ?sheet=tsk_…', async () => {
    const tasks = new FakeTasks([fakeTask('tsk_guide', 'Write PKCE migration guide')]);
    startApp(mainWith(store(), tasks), {
      url: `/app/${WORK}/calendar?sheet=tsk_guide`,
    });
    const taskSheet = () => document.querySelector('[data-testid="task-sheet"]');
    await eventually(() =>
      expect(taskSheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Write PKCE migration guide',
      ),
    );
  });

  it('draws a task on the day it is due, opens its sheet, and hides tasks for the workspace from the filter', async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_guide', 'Write PKCE migration guide', { dueDate: day(1) }),
      fakeTask('tsk_later', 'Ship auth overhaul', { dueDate: day(9) }),
      fakeTask('tsk_someday', 'Tidy the runbook'),
    ]);
    const main = mainWith(store(), tasks);
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Write PKCE migration guide')).toBeDefined());
    // the week's tasks only: Monday 22 up to Monday 29
    expect(eventEl('Ship auth overhaul')).toBeUndefined();
    expect(eventEl('Tidy the runbook')).toBeUndefined();
    expect(main.callsTo('tasks.listDueBetween').map((call) => call.input)).toContainEqual({
      start: parseDateString('2026-06-22'),
      end: parseDateString('2026-06-29'),
    });
    // one read, never tasks.list's pages
    expect(
      main
        .callsTo('tasks.list')
        .filter((call) => (call.input as { filter?: { dueAfter?: string } }).filter?.dueAfter),
    ).toEqual([]);

    openInSheet(eventEl('Write PKCE migration guide')!);
    await eventually(() => expect(search(app).get('sheet')).toBe('tsk_guide'));
    await eventually(() =>
      expect(
        document.querySelector('[data-testid="task-sheet"] textarea[aria-label="Title"]'),
      ).toHaveProperty('value', 'Write PKCE migration guide'),
    );
    app.router.history.back();
    await eventually(() => expect(search(app).get('sheet')).toBeNull());

    click(byText(app.container, 'button', 'Filter'));
    const menu = () => document.querySelector<HTMLElement>('[data-testid="calendar-filter"]');
    await eventually(() => expect(menu()).not.toBeNull());
    click(byText(menu()!, '[role="menuitemcheckbox"]', 'Tasks'));
    await eventually(() =>
      expect(main.callsTo('workspace.setSetting').map((call) => call.input)).toEqual([
        { path: 'calendar.showTasks', value: false },
      ]),
    );
    await eventually(() => expect(eventEl('Write PKCE migration guide')).toBeUndefined());
    expect(eventEl('Design Review')).toBeDefined();
  });

  it('lists the tasks to schedule in a popover from the header, by when they are due, and opens one', async () => {
    // the groups are by today, whenever this runs
    const today = DateTime.now().startOf('day');
    const due = (days: number) => toDateString(today.plus({ days }).toJSDate());
    const tasks = new FakeTasks([
      fakeTask('tsk_late', 'Refactor token refresh', {
        dueDate: due(-3),
        project: { id: 'prj_auth' as never, title: 'Auth overhaul', color: null },
        subtaskProgress: { completed: 1, total: 3 },
        link: { type: 'note', id: 'nte_spec' as never, title: 'Token spec' } as never,
      }),
      fakeTask('tsk_soon', 'Audit OAuth scopes', { dueDate: due(2) }),
      fakeTask('tsk_wip', 'Integrate the database', { status: TaskStatus.IN_PROGRESS }),
      // due beyond the week shown and the next: not waiting yet
      fakeTask('tsk_far', 'Plan the offsite', { dueDate: due(30) }),
    ]);
    const main = mainWith(store(), tasks);
    // what the app's search finds for "audit": one waiting, one not yet, one done
    const found = (task: ReturnType<typeof fakeTask>, rank: number) => ({
      entityType: 'task' as const,
      entity: task,
      title: task.title,
      body: '',
      key: null,
      rank,
    });
    main.searchResults = [
      found(fakeTask('tsk_soon', 'Audit OAuth scopes', { dueDate: due(2) }), 1),
      found(fakeTask('tsk_far', 'Plan the offsite', { dueDate: due(30) }), 2),
      found(
        fakeTask('tsk_done', 'Audit the logs', { dueDate: due(1), status: TaskStatus.COMPLETED }),
        3,
      ),
    ];
    const app = startApp(main, { url: `/app/${WORK}/calendar` });
    const button = () =>
      app.container.querySelector<HTMLElement>('[data-testid="calendar-to-schedule-button"]');
    await eventually(() => expect(button()?.textContent).toBe('To schedule3'));
    click(button());
    const list = () => document.querySelector<HTMLElement>('[data-testid="calendar-to-schedule"]');
    // as read aloud: the count after a comma that only a screen reader hears
    const headings = () => [...list()!.querySelectorAll('h3')].map((h) => h.textContent);
    await eventually(() => expect(list()).not.toBeNull());
    await eventually(() =>
      expect(headings()).toEqual(['Overdue, 1', 'This week, 1', 'No date, 1']),
    );
    expect(list()!.textContent).not.toContain('Plan the offsite');
    // a row's second line: its project and subtasks done; a row with nothing to add has one line
    const row = (title: string) => byText(list()!, 'li', title)!;
    expect(row('Refactor token refresh').textContent).toContain('Auth overhaul');
    expect(row('Refactor token refresh').textContent).toContain('1/3');
    // two parts at most: its note, the third, is left off rather than every part cut short
    expect(row('Refactor token refresh').textContent).not.toContain('Token spec');
    expect(row('Audit OAuth scopes').textContent).not.toContain('Auth overhaul');

    // grouped by project: its own group, the rest under No project, and the row no longer names it
    click(document.querySelector('button[aria-label="Group by: Due date"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'Project')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'Project'));
    await eventually(() => expect(headings()).toEqual(['Auth overhaul, 1', 'No project, 2']));
    expect(row('Refactor token refresh').textContent).not.toContain('Auth overhaul');
    click(document.querySelector('button[aria-label="Group by: Project"]'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitemradio"]', 'Due date')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitemradio"]', 'Due date'));
    await eventually(() =>
      expect(headings()).toEqual(['Overdue, 1', 'This week, 1', 'No date, 1']),
    );

    // the search is the app's: every open task it finds, waiting or not, by when it's due; a
    // done one is left out
    setInput(
      document.querySelector<HTMLInputElement>('input[aria-label="Search tasks"]')!,
      'audit',
    );
    await eventually(() => expect(headings()).toEqual(['This week, 1', 'Later, 1']));
    expect(main.callsTo('search.search').map((call) => call.input)).toContainEqual({
      query: 'audit',
      entityType: ['task'],
      limit: 50,
    });
    expect(list()!.textContent).toContain('Plan the offsite');
    expect(list()!.textContent).not.toContain('Audit the logs');

    // a row is there to be dragged: a click on one opens nothing, and the popover stays
    click(byText(list()!, 'li', 'Audit OAuth scopes'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(list()).not.toBeNull();
    expect(card()).toBeNull();
    expect(search(app).get('sheet')).toBeNull();
    expect(document.querySelector('[data-testid="schedule-time"]')).toBeNull();

    // ↵ on it, from the keyboard, opens Schedule time for the task, and the popover goes
    byText(list()!, 'li', 'Audit OAuth scopes')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="schedule-time"]');
    await eventually(() => expect(dialog()).not.toBeNull());
    await eventually(() => expect(list()).toBeNull());
    await eventually(() =>
      expect(dialog()!.querySelector('[data-testid="schedule-time-task"]')?.textContent).toBe(
        'Audit OAuth scopes',
      ),
    );
    expect(card()).toBeNull();
  });

  it('keeps the count on "To schedule" while another week\'s tasks are read', async () => {
    const tasks = new FakeTasks([fakeTask('tsk_soon', 'Audit OAuth scopes', {})]);
    const main = mainWith(store(), tasks);
    const app = startApp(main, { url: `/app/${WORK}/calendar` });
    const button = () =>
      app.container.querySelector<HTMLElement>('[data-testid="calendar-to-schedule-button"]');
    await eventually(() => expect(button()?.textContent).toMatch(/^To schedule\d+$/));
    const count = button()!.textContent;
    // every frame until the later week's own list is in: the count never leaves the button
    const seen = new Set<string | null | undefined>();
    const watch = new MutationObserver(() => seen.add(button()?.textContent));
    watch.observe(app.container, { childList: true, subtree: true, characterData: true });
    const reads = main.callsTo('tasks.list').length;
    click(document.querySelector('button[aria-label="Next week"]'));
    await eventually(() => expect(main.callsTo('tasks.list').length).toBeGreaterThan(reads));
    await new Promise((resolve) => setTimeout(resolve, 50));
    watch.disconnect();
    expect(button()!.textContent).toBe(count);
    expect([...seen].filter((text) => text !== count)).toEqual([]);
  });

  it('has no "To schedule" in the month, which has no hours to drop on', async () => {
    const app = startApp(mainWith(store()), {
      url: `/app/${WORK}/calendar?date=2026-06-24&view=month`,
    });
    await eventually(() => expect(page(app.container)?.dataset.view).toBe('month'));
    expect(app.container.querySelector('[data-testid="calendar-to-schedule-button"]')).toBeNull();
    await chooseView(app.container, 'Week');
    await eventually(() =>
      expect(
        app.container.querySelector('[data-testid="calendar-to-schedule-button"]'),
      ).not.toBeNull(),
    );
  });

  it('draws the time scheduled for a task on the grid in place of its due day, opens the task from it, and hides it with the tasks', async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_refresh', 'Refresh token rotation', { dueDate: day(3) }),
      fakeTask('tsk_guide', 'Write PKCE migration guide', { dueDate: day(3) }),
    ]);
    const main = mainWith(store(), tasks);
    const block = (id: string, days: number, hour: number) => ({
      id: id as never,
      taskId: 'tsk_refresh' as never,
      startAt: at(days, hour),
      endAt: at(days, hour + 2),
      task: { id: 'tsk_refresh' as never, title: '', status: 0 as never },
      createdAt: MONDAY,
      updatedAt: MONDAY,
    });
    // twice this week, on days other than the one it is due, and once the week after
    main.timeBlocks.push(
      block('tbk_tue', 1, 10),
      block('tbk_wed', 2, 10),
      block('tbk_next', 8, 10),
    );
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });

    // the two stretches of this week, and no item on the day it is due: that row is for the tasks
    // with no time, like the other one due that day
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(2));
    expect(events('Write PKCE migration guide')).toHaveLength(1);
    expect(main.callsTo('timeBlocks.listBetween').map((call) => call.input)).toContainEqual({
      start: MONDAY,
      end: at(7, 0),
    });

    const scheduled = events('Refresh token rotation').find((el) =>
      el.textContent?.includes('10:00'),
    )!;
    // a click opens the task's card; its Open shows the task's sheet at that time, as an event's
    // opens: the task's sheet as anywhere, its Scheduled pill naming the time clicked
    click(scheduled);
    await eventually(() => expect(card()?.textContent).toContain('Refresh token rotation'));
    click(byText(card()!, 'button', 'Open'));
    await eventually(() => expect(search(app).get('sheet')).toBe('tbk_tue'));
    const timeSheet = () => document.querySelector<HTMLElement>('[data-testid="timeBlock-sheet"]');
    const pill = () => timeSheet()?.querySelector<HTMLElement>('[data-testid="task-scheduled"]');
    await eventually(() => expect(pill()?.textContent).toContain('Tue, Jun 23, 10:00'));
    expect(
      timeSheet()!.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')!.value,
    ).toBe('Refresh token rotation');

    // its pill opens the task's times, the one clicked marked. Unschedule there is
    // for good: the time leaves the grid and the sheet closes, the task untouched
    const reads = main.callsTo('timeBlocks.get').length;
    click(pill()!);
    const times = () => document.querySelector<HTMLElement>('[data-testid="scheduled-times"]');
    await eventually(() => expect(times()).not.toBeNull());
    const current = times()!.querySelector<HTMLElement>('[aria-current="true"]')!;
    expect(current.textContent).toContain('Tue, Jun 23');
    expect(current.textContent).toContain('10:00');
    // it is on the calendar at this time already
    expect(times()!.textContent).not.toContain('Show on calendar');
    click(current.querySelector<HTMLElement>('[aria-label="Unschedule"]')!);
    await eventually(() =>
      expect(main.callsTo('timeBlocks.delete').map((call) => call.input)).toEqual([
        { id: 'tbk_tue' },
      ]),
    );
    await eventually(() => expect(search(app).get('sheet')).toBeNull());
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(1));
    expect(main.callsTo('tasks.update')).toHaveLength(0);
    // the sheet, closing, did not read the time that is gone
    expect(main.callsTo('timeBlocks.get')).toHaveLength(reads);

    // the month has no time grid: the task is on its due day only
    await chooseView(app.container, 'Month');
    await eventually(() => expect(search(app).get('view')).toBe('month'));
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(1));
    app.router.history.back();
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(1));

    click(byText(app.container, 'button', 'Filter'));
    const menu = () => document.querySelector<HTMLElement>('[data-testid="calendar-filter"]');
    await eventually(() => expect(menu()).not.toBeNull());
    click(byText(menu()!, '[role="menuitemcheckbox"]', 'Tasks'));
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(0));
    expect(eventEl('Design Review')).toBeDefined();
  });

  it('shows only the time scheduled for tasks with Settings\' "Only scheduled tasks": none on its due day, in the week and the month', async () => {
    const tasks = new FakeTasks([
      fakeTask('tsk_refresh', 'Refresh token rotation', { dueDate: day(3) }),
      fakeTask('tsk_guide', 'Write PKCE migration guide', { dueDate: day(3) }),
    ]);
    const main = mainWith(store(), tasks);
    main.timeBlocks.push({
      id: 'tbk_tue' as never,
      taskId: 'tsk_refresh' as never,
      startAt: at(1, 10),
      endAt: at(1, 12),
      task: { id: 'tsk_refresh' as never, title: '', status: 0 as never },
      createdAt: MONDAY,
      updatedAt: MONDAY,
    });
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(1));
    expect(events('Write PKCE migration guide')).toHaveLength(1);

    // the Filter shows or hides the tasks; which of them show is set in Settings › Calendar
    click(byText(app.container, 'button', 'Filter'));
    const menu = () => document.querySelector<HTMLElement>('[data-testid="calendar-filter"]');
    await eventually(() => expect(menu()).not.toBeNull());
    expect(menu()!.textContent).not.toContain('Only scheduled');
    pressEscape(menu()!);
    main.routes.set('settings.set', (args) => {
      expect(args.path).toBe('settings.calendar.onlyScheduledTasks');
      main.calendarSettings = {
        ...main.calendarSettings,
        onlyScheduledTasks: args.value as boolean,
      };
      return [main.appSettings(), ['settings']];
    });
    app.router.history.push(`/app/${WORK}/settings/calendar`);
    const toggle = () => document.querySelector<HTMLElement>('[aria-label="Only scheduled tasks"]');
    await eventually(() => expect(toggle()).not.toBeNull());
    click(toggle());
    await eventually(() =>
      expect(main.callsTo('settings.set').map((call) => call.input)).toEqual([
        { path: 'settings.calendar.onlyScheduledTasks', value: true },
      ]),
    );
    await eventually(() => expect(toggle()!.getAttribute('aria-checked')).toBe('true'));
    app.router.history.back();
    // the task with no time leaves the all-day row; the time scheduled stays
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(1));
    expect(events('Write PKCE migration guide')).toHaveLength(0);
    expect(eventEl('Design Review')).toBeDefined();

    // the month shows the scheduled time on its day, and still no task on its due day
    await chooseView(app.container, 'Month');
    await eventually(() => expect(search(app).get('view')).toBe('month'));
    await eventually(() => expect(events('Refresh token rotation')).toHaveLength(1));
    expect(events('Write PKCE migration guide')).toHaveLength(0);
  });

  it('hides a calendar from the filter, through core', async () => {
    const main = mainWith(store());
    const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
    await eventually(() => expect(eventEl('Gym')).toBeDefined());
    click(byText(app.container, 'button', 'Filter'));
    const menu = () => document.querySelector<HTMLElement>('[data-testid="calendar-filter"]');
    await eventually(() => expect(menu()?.textContent).toContain('Personal'));
    expect(menu()!.textContent).toContain('On this Mac');
    // each calendar with its colour's dot; Tasks has none
    const dot = (label: string) =>
      byText(menu()!, '[role="menuitemcheckbox"]', label)!.querySelector<HTMLElement>(
        '[data-slot="swatch-dot"]',
      );
    expect(dot('Personal')).not.toBeNull();
    expect(dot('Tasks')).toBeNull();
    click(byText(menu()!, '[role="menuitemcheckbox"]', 'Personal'));
    await eventually(() =>
      expect(main.callsTo('calendars.setVisible').map((call) => call.input)).toEqual([
        { id: 'cal_home', visible: false },
      ]),
    );
    await eventually(() => expect(eventEl('Gym')).toBeUndefined());
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
  });

  it('offers an event only the notes linked to nothing', async () => {
    const free = fakeNote('nte_free', 'Free note');
    const others = [
      fakeNote('nte_event', "Another event's note", {
        linkedEventId: 'evt_2' as never,
        linkedEventOriginalStart: at(0, 9),
      }),
      fakeNote('nte_task', "A task's note", { linkedTaskId: 'tsk_1' as never }),
    ];
    const main = mainWith(
      new FakeCalendar(
        [fakeCalendar('cal_work', 'Work')],
        [fakeEvent('evt_review', 'Design Review', at(1, 14), { originalStartAt: at(1, 14) })],
      ),
      new FakeTasks([], [], [free, ...others]),
    );
    main.searchResults = [
      { entityType: 'note', entity: free, title: free.title, body: '', key: null, rank: -1 },
    ];
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-23&sheet=evt_review` });
    const link = () =>
      document.querySelector<HTMLElement>('button[aria-label="Link an existing note"]');
    await eventually(() => expect(link()).not.toBeNull());
    click(link());
    const field = () =>
      document.querySelector<HTMLInputElement>('input[aria-label="Search notes"]');
    await eventually(() => expect(field()).not.toBeNull());
    expect(
      main.callsTo('notes.list').map(({ input }) => (input as { filter: unknown }).filter),
    ).toContainEqual({ linkedTo: 'none' });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(field()!, 'note');
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
    await eventually(() => expect(main.callsTo('search.search')).toHaveLength(1));
    // core leaves out the linked ones, before the limit
    expect(main.callsTo('search.search')[0].input).toMatchObject({
      exclude: { linksTo: ['event', 'task'] },
    });
    await eventually(() => {
      const rows = [...document.querySelectorAll('[role^="menuitem"]')].map((r) => r.textContent);
      expect(rows).toEqual(['Free note']);
    });
  });

  it("opens the event's note in the sheet from its card, under the meeting, and goes back to the event", async () => {
    const tasks = new FakeTasks(
      [],
      [],
      [fakeNote('nte_review', 'Design Review notes', { linkedEventId: 'evt_review' as never })],
    );
    tasks.contents.set('nte_review', 'Decided: ship the revamp.');
    const app = startApp(mainWith(store(), tasks), {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review`,
    });
    const note = () => document.querySelector<HTMLElement>('[data-testid="event-note"]');
    await eventually(() => expect(note()?.textContent).toContain('Design Review notes'));
    click(byText(note()!, '[role="button"], button', 'Design Review notes'));
    // the note is the sheet's item, as an entry of its own
    await eventually(() => expect(search(app).get('sheet')).toBe('nte_review'));
    await eventually(() => expect(noteSheet()?.textContent).toContain('Decided: ship the revamp.'));
    expect(sheet()).toBeNull();
    // the meeting, over the note
    await eventually(() => expect(strip()?.textContent).toContain('Design Review'));
    expect(strip()!.textContent).toContain('Room 4B');
    expect(byText(strip()!, 'button', 'Join')).not.toBeNull();
    expect(noteSheet()!.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
      'value',
      'Design Review notes',
    );
    // no footer: the note page has none either
    expect(noteSheet()!.textContent).not.toContain('Notes save as you type');
    // the event once, in the meeting's card: no link pill for it under the card as well
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(noteSheet()!.textContent!.match(/Design Review(?! notes)/g)).toHaveLength(1);
    click(byText(noteSheet()!, 'button', 'Event'));
    await eventually(() => expect(search(app).get('sheet')).toBe('evt_review'));
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Design Review',
      ),
    );
    // each step was an entry: Back is the note again
    app.router.history.back();
    await eventually(() => expect(search(app).get('sheet')).toBe('nte_review'));
  });

  it('stars an event\'s note from its "…", and shows one in the trash read-only, to restore', async () => {
    const tasks = new FakeTasks(
      [],
      [],
      [
        fakeNote('nte_review', 'Design Review notes', { linkedEventId: 'evt_review' as never }),
        fakeNote('nte_old', 'Old notes', { archivedAt: new Date(2026, 5, 20) as never }),
      ],
    );
    const main = mainWith(store(), tasks);
    const app = startApp(main, {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=nte_review`,
    });
    await eventually(() =>
      expect(noteSheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Design Review notes',
      ),
    );
    click(noteSheet()!.querySelector('button[aria-label="More actions"]'));
    click(await menuItem('Favorite'));
    await eventually(() =>
      expect(main.callsTo('notes.setFavorite').map((call) => call.input)).toEqual([
        { id: 'nte_review', favorite: true },
      ]),
    );

    await app.router.navigate({
      to: '.',
      search: (previous: object) => ({ ...previous, sheet: 'nte_old' }),
    } as never);
    await eventually(() => expect(noteSheet()?.textContent).toContain('Trashed'));
    // shown as its page shows it, not as gone: read-only, Restore in the header
    expect(noteSheet()!.textContent).toContain('Old notes');
    expect(noteSheet()!.querySelector('textarea[aria-label="Title"]')).toBeNull();
    click(byText(noteSheet()!, 'button', 'Restore'));
    await eventually(() =>
      expect(main.callsTo('archive.restoreNote').map((call) => call.input)).toEqual([
        { id: 'nte_old' },
      ]),
    );
  });

  it("closes the whole sheet from the event's note, however the event was opened", async () => {
    const tasks = () =>
      new FakeTasks(
        [],
        [],
        [fakeNote('nte_review', 'Design Review notes', { linkedEventId: 'evt_review' as never })],
      );
    // the event clicked in the grid, then its note
    const app = startApp(mainWith(store(), tasks()), {
      url: `/app/${WORK}/calendar?date=2026-06-22`,
    });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    openInSheet(eventEl('Design Review')!);
    const note = () => document.querySelector<HTMLElement>('[data-testid="event-note"]');
    await eventually(() => expect(note()?.textContent).toContain('Design Review notes'));
    click(byText(note()!, '[role="button"], button', 'Design Review notes'));
    await eventually(() => expect(noteSheet()).not.toBeNull());
    click(closeButton());
    await eventually(() => expect(search(app).get('sheet')).toBeNull());
    await eventually(() => expect(openSheet()).toBeNull());
    stopApps();

    // the note opened from a link
    const linked = startApp(mainWith(store(), tasks()), {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=nte_review`,
    });
    await eventually(() => expect(noteSheet()).not.toBeNull());
    click(closeButton());
    await eventually(() => expect(search(linked).get('sheet')).toBeNull());
    await eventually(() => expect(openSheet()).toBeNull());
  });

  describe('one meeting of a repeating event', () => {
    const tuesday = at(1, 9);
    const wednesday = at(2, 9);
    const standup = { linkedEventId: 'evt_standup' as never };
    const tasks = () =>
      new FakeTasks(
        [
          fakeTask('tsk_tue', 'Tuesday follow-up', {
            ...standup,
            linkedEventOriginalStart: tuesday,
          }),
          fakeTask('tsk_wed', 'Wednesday follow-up', {
            ...standup,
            linkedEventOriginalStart: wednesday,
          }),
        ],
        [],
        [
          fakeNote('nte_tue', 'Tuesday standup', { ...standup, linkedEventOriginalStart: tuesday }),
          fakeNote('nte_wed', 'Wednesday standup', {
            ...standup,
            linkedEventOriginalStart: wednesday,
          }),
        ],
      );
    const note = () => document.querySelector<HTMLElement>('[data-testid="event-note"]');
    const linkedTasks = () =>
      document.querySelector<HTMLElement>('[data-testid="event-linked-tasks"]');
    const meeting = (start: Date) =>
      `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_standup&originalStart=${start.toISOString()}`;

    afterEach(() => vi.useRealTimers());

    it("shows only that meeting's note and tasks", async () => {
      const main = mainWith(store(), tasks());
      startApp(main, { url: meeting(wednesday) });
      await eventually(() => expect(note()?.textContent).toContain('Wednesday standup'));
      expect(note()!.textContent).not.toContain('Tuesday standup');
      await eventually(() => expect(linkedTasks()?.textContent).toContain('Wednesday follow-up'));
      expect(linkedTasks()!.textContent).not.toContain('Tuesday follow-up');
      // read by the series and the meeting's start, never by the series alone
      expect(main.callsTo('notes.list').map((call) => call.input)).toContainEqual(
        expect.objectContaining({
          filter: { linkedEventId: 'evt_standup', linkedEventOriginalStart: wednesday },
        }),
      );
      expect(main.callsTo('tasks.list').map((call) => call.input)).toContainEqual(
        expect.objectContaining({
          filter: { eventId: 'evt_standup', eventOriginalStart: wednesday },
        }),
      );
    });

    it('adds a note for that meeting, by its series and start', async () => {
      const main = mainWith(store(), new FakeTasks([], [], []));
      startApp(main, { url: meeting(tuesday) });
      await eventually(() => expect(byText(note()!, 'button', 'Add a note')).not.toBeNull());
      click(byText(note()!, 'button', 'Add a note'));
      await eventually(() => expect(main.callsTo('notes.create')).toHaveLength(1));
      expect(main.callsTo('notes.create')[0].input).toMatchObject({
        title: 'Daily Standup notes',
        linkedEventId: 'evt_standup',
        linkedEventOriginalStart: tuesday,
      });
    });

    it('names the note\'s own meeting in its strip and "‹ Event", however it was opened', async () => {
      const app = startApp(mainWith(store(), tasks()), { url: meeting(wednesday) });
      await eventually(() => expect(note()?.textContent).toContain('Wednesday standup'));
      click(byText(note()!, '[role="button"], button', 'Wednesday standup'));
      await eventually(() => expect(search(app).get('sheet')).toBe('nte_wed'));
      // the note names its meeting itself: the URL needs no originalStart for it
      expect(search(app).get('originalStart')).toBeNull();
      await eventually(() => expect(strip()?.textContent).toContain('Daily Standup'));
      click(byText(noteSheet()!, 'button', 'Event'));
      await eventually(() => expect(search(app).get('sheet')).toBe('evt_standup'));
      expect(search(app).get('originalStart')).toBe(wednesday.toISOString());
      stopApps();

      // opened from a link, with no originalStart anywhere: still Tuesday's
      const linked = startApp(mainWith(store(), tasks()), {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=nte_tue`,
      });
      await eventually(() => expect(strip()?.textContent).toContain('Daily Standup'));
      expect(strip()!.textContent).not.toContain('Every day');
      click(byText(noteSheet()!, 'button', 'Event'));
      await eventually(() => expect(search(linked).get('sheet')).toBe('evt_standup'));
      expect(search(linked).get('originalStart')).toBe(tuesday.toISOString());
      await eventually(() => expect(note()?.textContent).toContain('Tuesday standup'));
    });

    it('marks only the meeting shown on the grid, not the whole series', async () => {
      const selected = () =>
        events('Daily Standup').filter((el) =>
          [el, ...el.querySelectorAll('*')].some((node) => /selected/.test(node.className)),
        );
      startApp(mainWith(store(), tasks()), { url: meeting(tuesday) });
      await eventually(() => expect(events('Daily Standup').length).toBeGreaterThan(1));
      await eventually(() => expect(selected()).toHaveLength(1));
      stopApps();

      // named without a meeting: the one its sheet shows, Wednesday's
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      startApp(mainWith(store(), tasks()), {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_standup`,
      });
      await eventually(() => expect(note()?.textContent).toContain('Wednesday standup'));
      await eventually(() => expect(selected()).toHaveLength(1));
    });

    it('marks a moved meeting where it is drawn now, however it is named', async () => {
      const marked = () =>
        [
          ...document.querySelectorAll<HTMLElement>(
            '[data-testid="calendar-page"] [role="listitem"] > [role="button"]',
          ),
        ].filter((el) =>
          [el, ...el.querySelectorAll('*')].some((node) => /selected/.test(node.className)),
        );
      // Tuesday's standup moved to 11:00, a row of its own
      const moved = () => {
        const calendar = store();
        const row = calendar.updateOccurrence('evt_standup', tuesday, 'this', {
          title: 'Standup, moved',
          startAt: at(1, 11),
          endAt: at(1, 12),
        });
        return { calendar, row };
      };

      // by its series and original start, as a link may name it
      startApp(mainWith(moved().calendar, tasks()), { url: meeting(tuesday) });
      await eventually(() => expect(marked().map((el) => el.textContent)).toHaveLength(1));
      expect(marked()[0].textContent).toContain('Standup, moved');
      stopApps();

      // by its row and original start, as a pill opens it
      const { calendar, row } = moved();
      startApp(mainWith(calendar, tasks()), {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=${row.id}&originalStart=${tuesday.toISOString()}`,
      });
      await eventually(() => expect(marked()).toHaveLength(1));
      expect(marked()[0].textContent).toContain('Standup, moved');
    });

    it('opens a series named without a meeting on its next one', async () => {
      // Tuesday noon: Tuesday's standup is over, Wednesday's is next
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      startApp(mainWith(store(), tasks()), {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_standup`,
      });
      await eventually(() => expect(note()?.textContent).toContain('Wednesday standup'));
      expect(note()!.textContent).not.toContain('Tuesday standup');
    });

    it('shows a meeting with a row of its own as that row, and a cancelled one as cancelled', async () => {
      const calendar = store();
      const row = calendar.updateOccurrence('evt_standup', tuesday, 'this', {
        title: 'Standup, moved',
      });
      calendar.deleteOccurrence('evt_standup', wednesday);
      startApp(mainWith(calendar, tasks()), { url: meeting(tuesday) });
      // a link names it by its series and start: the sheet finds the row
      await eventually(() =>
        expect(sheet()?.querySelector('[aria-label="Title"]')).toHaveProperty(
          'value',
          'Standup, moved',
        ),
      );
      expect(row.id).not.toBe('evt_standup');
      stopApps();

      startApp(mainWith(calendar, tasks()), { url: meeting(wednesday) });
      await eventually(() =>
        expect(document.querySelector('[data-testid="event-cancelled"]')?.textContent).toBe(
          'This occurrence was canceled.',
        ),
      );
      // what was linked to it is still listed, but nothing more can be added
      await eventually(() => expect(note()?.textContent).toContain('Wednesday standup'));
      expect(byText(linkedTasks()!, 'button', 'Add')).toBeNull();
      expect(sheet()!.textContent).not.toContain('Delete event');
    });

    it('shows a start the series no longer has as unscheduled, read-only', async () => {
      // 9:30: what a mention written before the standup moved from 9:30 to 9:00 still names
      startApp(mainWith(store(), tasks()), {
        url: meeting(new Date(tuesday.getTime() + 30 * 60_000)),
      });
      await eventually(() =>
        expect(document.querySelector('[data-testid="event-cancelled"]')?.textContent).toBe(
          "This occurrence is unscheduled: the event's time or repeat changed.",
        ),
      );
      // read-only: no Add a note, no Add a task
      expect(byText(sheet()!, 'button', 'Add')).toBeNull();
    });

    it('shows another meeting of a series that stopped repeating as no longer in the series', async () => {
      // the standup no longer repeats: it is Monday's meeting, and a link still names Wednesday's
      const calendar = store();
      calendar.events = calendar.events.map((event) =>
        event.id === 'evt_standup'
          ? { ...event, recurrenceRule: null, originalStartAt: event.startAt }
          : event,
      );
      startApp(mainWith(calendar, tasks()), { url: meeting(wednesday) });
      await eventually(() =>
        expect(document.querySelector('[data-testid="event-cancelled"]')?.textContent).toBe(
          "This occurrence is unscheduled: the event's time or repeat changed.",
        ),
      );
      expect(byText(sheet()!, 'button', 'Add')).toBeNull();
    });
  });

  describe('the tasks still open from the meeting before', () => {
    // a daily 9:00 standup from Monday; it is Tuesday noon, Wednesday's meeting is to come
    const [tuesday, wednesday, thursday] = [at(1, 9), at(2, 9), at(3, 9)];
    const standup = { linkedEventId: 'evt_standup' as never };
    const tasks = (extra: Parameters<typeof fakeTask>[2] = {}) =>
      new FakeTasks(
        [
          fakeTask('tsk_open', 'Write up the retry proposal', {
            ...standup,
            linkedEventOriginalStart: tuesday,
            ...extra,
          }),
          fakeTask('tsk_done', 'Book the design review', {
            ...standup,
            linkedEventOriginalStart: tuesday,
            status: TaskStatus.COMPLETED,
          }),
        ],
        [],
        [],
      );
    const line = () => document.querySelector<HTMLElement>('[data-testid="event-carried-tasks"]');
    const linkedTasks = () =>
      document.querySelector<HTMLElement>('[data-testid="event-linked-tasks"]');
    const meeting = (start: Date, sheetId = 'evt_standup') =>
      `/app/${WORK}/calendar?date=2026-06-22&sheet=${sheetId}&originalStart=${start.toISOString()}`;
    const tuesdayDay = DateTime.fromJSDate(tuesday).toLocaleString({
      month: 'short',
      day: 'numeric',
    });

    afterEach(() => vi.useRealTimers());

    it('offers a meeting still to come the open tasks of the one before', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      const main = mainWith(store(), tasks());
      startApp(main, { url: meeting(wednesday) });
      await eventually(() =>
        expect(line()?.textContent).toBe(`1 still open from ${tuesdayDay}Move here`),
      );
      // under the meeting's own tasks
      expect(linkedTasks()!.contains(line())).toBe(true);
      // read by the meeting before's ref, open only
      expect(main.callsTo('tasks.list').map((call) => call.input)).toContainEqual(
        expect.objectContaining({
          filter: { eventId: 'evt_standup', eventOriginalStart: tuesday, excludeClosed: true },
        }),
      );
    });

    it('shows nothing on a past meeting, a one-off, or when nothing was left open', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      // Tuesday's own meeting is past; Monday's has tasks of its own
      startApp(mainWith(store(), tasks({ linkedEventOriginalStart: at(0, 9) })), {
        url: meeting(tuesday),
      });
      await eventually(() =>
        expect(linkedTasks()?.textContent).toContain('Book the design review'),
      );
      expect(line()).toBeNull();
      stopApps();

      // a one-off
      startApp(mainWith(store(), tasks()), {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review`,
      });
      await eventually(() => expect(linkedTasks()).not.toBeNull());
      expect(line()).toBeNull();
      stopApps();

      // the meeting before's tasks all closed
      const main = mainWith(store(), tasks({ status: TaskStatus.CANCELLED }));
      startApp(main, { url: meeting(wednesday) });
      await eventually(() =>
        expect(main.callsTo('tasks.list').map((call) => call.input)).toContainEqual(
          expect.objectContaining({
            filter: expect.objectContaining({ eventOriginalStart: tuesday }),
          }),
        ),
      );
      await eventually(() => expect(linkedTasks()?.textContent).toContain('Add task'));
      expect(line()).toBeNull();
    });

    it('passes over a cancelled meeting to the one before it, and shows none on a cancelled one', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      const calendar = store();
      calendar.deleteOccurrence('evt_standup', wednesday);
      startApp(mainWith(calendar, tasks()), { url: meeting(thursday) });
      await eventually(() =>
        expect(line()?.textContent).toBe(`1 still open from ${tuesdayDay}Move here`),
      );
      stopApps();

      startApp(mainWith(calendar, tasks()), { url: meeting(wednesday) });
      await eventually(() =>
        expect(document.querySelector('[data-testid="event-cancelled"]')).not.toBeNull(),
      );
      expect(line()).toBeNull();
    });

    it('moves the open tasks to this meeting with Move here', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      const main = mainWith(store(), tasks());
      startApp(main, { url: meeting(wednesday) });
      await eventually(() => expect(line()).not.toBeNull());
      click(byText(line()!, 'button', 'Move here'));
      await eventually(() => expect(main.callsTo('tasks.updateLinks')).toHaveLength(1));
      // the closed task stays where it was
      expect(main.callsTo('tasks.updateLinks')[0].input).toEqual({
        id: 'tsk_open',
        linkedEventId: 'evt_standup',
        linkedEventOriginalStart: wednesday,
        linkedNoteId: null,
      });
      await eventually(() =>
        expect(linkedTasks()?.textContent).toContain('Write up the retry proposal'),
      );
      await eventually(() => expect(line()).toBeNull());
    });

    it('opens the meeting before from its day', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      const app = startApp(mainWith(store(), tasks()), { url: meeting(wednesday) });
      await eventually(() => expect(line()).not.toBeNull());
      click(byText(line()!, 'button', tuesdayDay));
      await eventually(() => expect(search(app).get('originalStart')).toBe(tuesday.toISOString()));
      expect(search(app).get('sheet')).toBe('evt_standup');
      await eventually(() =>
        expect(linkedTasks()?.textContent).toContain('Write up the retry proposal'),
      );
      // Tuesday's own meeting is past: no line there
      expect(line()).toBeNull();
    });

    it('names the meeting before by the day it was moved to, and opens it there', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      const calendar = store();
      // Tuesday's standup moved to Monday afternoon: an override, still Tuesday's by its ref
      calendar.updateOccurrence('evt_standup', tuesday, 'this', {
        startAt: at(0, 15),
        endAt: at(0, 16),
      });
      const mondayDay = DateTime.fromJSDate(at(0, 15)).toLocaleString({
        month: 'short',
        day: 'numeric',
      });
      const main = mainWith(calendar, tasks());
      const app = startApp(main, { url: meeting(wednesday) });
      await eventually(() =>
        expect(line()?.textContent).toBe(`1 still open from ${mondayDay}Move here`),
      );
      // read as a link would be: the series and the original start
      expect(main.callsTo('events.getInstance').map((call) => call.input)).toContainEqual({
        eventId: 'evt_standup',
        originalStart: tuesday,
      });
      click(byText(line()!, 'button', mondayDay));
      await eventually(() => expect(search(app).get('originalStart')).toBe(tuesday.toISOString()));
      // the sheet shows the override, on Monday
      const movedDay = DateTime.fromJSDate(at(0, 15)).toFormat('ccc, LLL d');
      await eventually(() => expect(sheet()?.textContent).toContain(movedDay));
    });

    it('offers it on a moved meeting, moving the tasks to that meeting by its series', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(1, 12) });
      const calendar = store();
      const row = calendar.updateOccurrence('evt_standup', wednesday, 'this', {
        startAt: at(2, 11),
        endAt: at(2, 12),
      });
      const main = mainWith(calendar, tasks());
      startApp(main, { url: meeting(wednesday, row.id) });
      await eventually(() => expect(line()).not.toBeNull());
      click(byText(line()!, 'button', 'Move here'));
      await eventually(() => expect(main.callsTo('tasks.updateLinks')).toHaveLength(1));
      expect(main.callsTo('tasks.updateLinks')[0].input).toMatchObject({
        linkedEventId: 'evt_standup',
        linkedEventOriginalStart: wednesday,
      });
    });
  });

  describe('one day of an all-day repeating event', () => {
    // An all-day occurrence is identified by its day. West of UTC, where the day's local midnight read
    // in UTC is still that day but an instant read anywhere east would be the day before.
    const originalTz = process.env.TZ;
    beforeEach(() => {
      process.env.TZ = 'America/Los_Angeles';
    });
    afterEach(() => {
      vi.useRealTimers();
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    });

    const localDay = (date: string, hour = 0) => {
      const [y, m, d] = date.split('-').map(Number);
      return new Date(y, m - 1, d, hour);
    };
    // a daily all-day focus day from Monday 22 June
    const focusDays = () =>
      new FakeCalendar(
        [fakeCalendar('cal_work', 'Work', { isPrimary: true })],
        [
          fakeEvent('evt_focus', 'Focus day', localDay('2026-06-22'), {
            endAt: localDay('2026-06-23'),
            allDay: true,
            startDate: parseDateString('2026-06-22'),
            endDate: parseDateString('2026-06-23'),
            recurrenceRule: 'RRULE:FREQ=DAILY',
          }),
        ],
      );
    const focus = { linkedEventId: 'evt_focus' as never };
    const marked = () =>
      events('Focus day').filter((el) =>
        [el, ...el.querySelectorAll('*')].some((node) => /selected/.test(node.className)),
      );
    const dateRow = () => DateTime.fromJSDate(localDay('2026-06-24')).toFormat('ccc, LLL d');

    it('opens a day by its day, shows it on that day, and marks that day on the grid', async () => {
      const main = mainWith(focusDays(), new FakeTasks([], [], []));
      const app = startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22` });
      await eventually(() => expect(events('Focus day')).toHaveLength(7));
      openInSheet(events('Focus day')[2]);
      await eventually(() => expect(search(app).get('sheet')).toBe('evt_focus'));
      expect(search(app).get('originalStart')).toBe('2026-06-24');
      await eventually(() => expect(sheet()?.textContent).toContain(dateRow()));
      await eventually(() => expect(marked()).toEqual([events('Focus day')[2]]));

      // its note is added for that day
      const note = () => document.querySelector<HTMLElement>('[data-testid="event-note"]');
      await eventually(() => expect(byText(note()!, 'button', 'Add a note')).not.toBeNull());
      click(byText(note()!, 'button', 'Add a note'));
      await eventually(() => expect(main.callsTo('notes.create')).toHaveLength(1));
      expect(main.callsTo('notes.create')[0].input).toMatchObject({
        linkedEventId: 'evt_focus',
        linkedEventOriginalStart: '2026-06-24',
      });
    });

    it('edits a day by its day', async () => {
      const main = mainWith(focusDays(), new FakeTasks([], [], []));
      startApp(main, {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_focus&originalStart=2026-06-24`,
      });
      const locationInput = () =>
        sheet()?.querySelector<HTMLInputElement>('input[aria-label="Location"]');
      await eventually(() =>
        expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toBeTruthy(),
      );
      await addEventField('Location');
      await eventually(() => expect(locationInput()).toBeTruthy());
      const location = locationInput()!;
      location.focus();
      setInput(location, 'Library');
      await eventually(() => expect(draftBar()).not.toBeNull());
      pressSave();
      const dialog = () => document.querySelector<HTMLElement>('[data-testid="scope-dialog"]');
      await eventually(() => expect(dialog()).not.toBeNull());
      click(byText(dialog()!, 'button', 'Save'));
      await eventually(() => expect(main.callsTo('events.updateOccurrence')).toHaveLength(1));
      expect(main.callsTo('events.updateOccurrence')[0].input).toMatchObject({
        seriesId: 'evt_focus',
        originalStartAt: '2026-06-24',
        scope: 'this',
      });
    });

    it('reads an instant in the URL, as an old link wrote one, as the day it falls on', async () => {
      // the local midnight of Wednesday here, as a link in a note's file was written
      const main = mainWith(focusDays(), new FakeTasks([], [], []));
      startApp(main, {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_focus&originalStart=${localDay('2026-06-24').toISOString()}`,
      });
      await eventually(() => expect(sheet()?.textContent).toContain(dateRow()));
      await eventually(() => expect(marked()).toEqual([events('Focus day')[2]]));
      expect(document.querySelector('[data-testid="event-cancelled"]')).toBeNull();
      // and its note is added for that day, by its day
      const note = () => document.querySelector<HTMLElement>('[data-testid="event-note"]');
      await eventually(() => expect(byText(note()!, 'button', 'Add a note')).not.toBeNull());
      click(byText(note()!, 'button', 'Add a note'));
      await eventually(() => expect(main.callsTo('notes.create')).toHaveLength(1));
      expect(main.callsTo('notes.create')[0].input).toMatchObject({
        linkedEventId: 'evt_focus',
        linkedEventOriginalStart: '2026-06-24',
      });
    });

    it('offers the open tasks of the day before, identified by its day', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: localDay('2026-06-23', 12) });
      const tasks = new FakeTasks(
        [
          fakeTask('tsk_open', 'Write up the retry proposal', {
            ...focus,
            linkedEventOriginalStart: parseDateString('2026-06-23'),
          }),
        ],
        [],
        [],
      );
      const main = mainWith(focusDays(), tasks);
      startApp(main, {
        url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_focus&originalStart=2026-06-24`,
      });
      const line = () => document.querySelector<HTMLElement>('[data-testid="event-carried-tasks"]');
      const tuesday = DateTime.fromJSDate(localDay('2026-06-23')).toLocaleString({
        month: 'short',
        day: 'numeric',
      });
      await eventually(() =>
        expect(line()?.textContent).toBe(`1 still open from ${tuesday}Move here`),
      );
      expect(main.callsTo('tasks.list').map((call) => call.input)).toContainEqual(
        expect.objectContaining({
          filter: { eventId: 'evt_focus', eventOriginalStart: '2026-06-23', excludeClosed: true },
        }),
      );
    });
  });

  it("draws the strip in the event's own colour, or else its calendar's, from the event alone", async () => {
    const calendar = store();
    calendar.events.push(fakeEvent('evt_own', 'Own color', at(2, 10), { color: '#ef4444' }));
    const tasks = new FakeTasks(
      [],
      [],
      [
        fakeNote('nte_gym', 'Gym notes', { linkedEventId: 'evt_gym' as never }),
        fakeNote('nte_own', 'Own notes', { linkedEventId: 'evt_own' as never }),
      ],
    );
    const app = startApp(mainWith(calendar, tasks), {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=nte_gym`,
    });
    // Gym has no colour of its own: the Personal calendar's
    await eventually(() => expect(strip()?.textContent).toContain('Gym'));
    expect(strip()!.innerHTML).toContain('#f59e0b');
    await app.router.navigate({ href: `/app/${WORK}/calendar?date=2026-06-22&sheet=nte_own` });
    await eventually(() => expect(strip()?.textContent).toContain('Own color'));
    expect(strip()!.innerHTML).toContain('#ef4444');
  });

  it('starts the event\'s note from "Add a note", in the sheet with the caret in its body', async () => {
    const main = mainWith(store());
    const app = startApp(main, {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review`,
    });
    const note = () => document.querySelector<HTMLElement>('[data-testid="event-note"]');
    await eventually(() => expect(byText(note()!, 'button', 'Add a note')).not.toBeNull());
    click(byText(note()!, 'button', 'Add a note'));
    await eventually(() => expect(main.callsTo('notes.create')).toHaveLength(1));
    expect(main.callsTo('notes.create')[0].input).toEqual({
      title: 'Design Review notes',
      linkedEventId: 'evt_review',
    });
    // the note opens in the sheet, not on its own page
    await eventually(() => expect(search(app).get('sheet')).toMatch(/^nte_/));
    expect(app.path()).toContain('/calendar?');
    await eventually(() =>
      expect(noteSheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Design Review notes',
      ),
    );
    await eventually(() =>
      expect(document.activeElement?.closest('[role="textbox"][aria-label="Note"]')).not.toBeNull(),
    );
  });

  it("links an existing note as the event's from the section's Link", async () => {
    const tasks = new FakeTasks([], [], [fakeNote('nte_loose', 'Loose notes')]);
    const main = mainWith(store(), tasks);
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_review` });
    const note = () => document.querySelector<HTMLElement>('[data-testid="event-note"]');
    await eventually(() => expect(byText(note()!, 'button', 'Link')).not.toBeNull());
    click(byText(note()!, 'button', 'Link'));
    await eventually(() =>
      expect(byText(document.body, '[role="menuitem"]', 'Loose notes')).not.toBeNull(),
    );
    click(byText(document.body, '[role="menuitem"]', 'Loose notes'));
    await eventually(() => expect(note()?.textContent).toContain('Loose notes'));
    expect(byText(note()!, 'button', 'Add a note')).toBeNull();
  });

  it('creates an event on the day shown with E', async () => {
    const main = mainWith(store());
    startApp(main, { url: `/app/${WORK}/calendar?date=2026-06-24` });
    await eventually(() => expect(eventEl('Design Review')).toBeDefined());
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true }),
    );
    const dialog = () => document.querySelector<HTMLElement>('[data-testid="create-event"]');
    await eventually(() => expect(dialog()).not.toBeNull());
    setInput(dialog()!.querySelector('input[aria-label="Title"]')!, 'PKCE rollout sync');
    // the description in the rich text editor, as the event's sheet shows it
    editorOf(dialog()!).chain().focus().insertContent('Check the flag on mobile').run();
    click(byText(dialog()!, 'button', 'Create event'));
    await eventually(() => expect(main.callsTo('events.create')).toHaveLength(1));
    // Wednesday 9:00, for the setting's 30 minutes, on the first local calendar
    expect(main.callsTo('events.create')[0].input).toEqual({
      title: 'PKCE rollout sync',
      startAt: at(2, 9),
      endAt: DateTime.fromJSDate(at(2, 9)).plus({ minutes: 30 }).toJSDate(),
      allDay: false,
      calendarId: 'cal_work',
      description: 'Check the flag on mobile',
    });
    await eventually(() => expect(eventEl('PKCE rollout sync')).toBeDefined());
  });
});

// a double-click on an item on the grid: its sheet, straight away (a click opens its card)
function openInSheet(element: Element) {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, detail: 2 }));
  }
}

// the view's button ("Week ⌄"), then the view in its menu
async function chooseView(root: ParentNode, label: 'Day' | 'Week' | 'Month') {
  click(root.querySelector('button[aria-label^="View:"]'));
  let item: HTMLElement | null = null;
  await eventually(() => {
    item = byText(document.body, '[role="menuitemradio"]', label);
    expect(item).not.toBeNull();
  });
  click(item);
}

// types into an input as React sees it
function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

// docs/calendar/occurrence-links.md, "Mentions": an occurrence's Mentioned in
describe("an occurrence's Mentioned in", () => {
  it('lists what mentions the occurrence and its series, read by its series and start', async () => {
    const calendar = store();
    const main = mainWith(calendar);
    const start = at(2, 9);
    main.mentions.set(`evt_standup@${start.toISOString()}`, [
      {
        source: {
          type: 'note',
          id: 'nte_agenda' as never,
          title: 'Standup agenda',
          linkedEventId: null,
          linkedEventOriginalStart: null,
        },
        updatedAt: new Date(),
      },
    ]);
    startApp(main, {
      url: `/app/${WORK}/calendar?date=2026-06-22&sheet=evt_standup&originalStart=${start.toISOString()}`,
    });
    // a pill after its properties, as a task's sheet has: no section at the sheet's foot
    const pill = () => sheet()?.querySelector<HTMLElement>('[data-testid="mentions-pill"]');
    await eventually(() => expect(pill()?.textContent).toBe('1 mention'));
    expect(pill()!.closest('[aria-label="Links"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="mentions-section"]')).toBeNull();
    expect(main.callsTo('mentions.list').at(-1)?.input).toMatchObject({
      targetId: 'evt_standup',
      originalStart: start,
    });
  });
});
