import { afterEach, describe, expect, it } from 'vitest';
import type { TaskId, WorkspaceId } from '@common/ids';
import { TaskStatus } from '@common/types';
import { FakeMain, workspace } from './fake-main';
import { fakeTask, FakeTasks } from './fake-tasks';
import { byText, click, eventually, menuItem, rightClick, startApp, stopApps } from './harness';

// The tasks board (?view=board): a column per status, and the task sheet at ?sheet=tsk_….

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

// happy-dom lays nothing out, and the harness measures every element as the whole window: lay the
// columns side by side instead (each 480 wide, 32 apart), with each card inside its column, so
// dnd-kit can tell which column a dragged card is over.
function layOutColumns() {
  const base = Element.prototype.getBoundingClientRect;
  const rect = (left: number) => {
    const box = {
      x: left,
      y: 0,
      top: 0,
      left,
      width: 480,
      height: 768,
      right: left + 480,
      bottom: 768,
    };
    return { ...box, toJSON: () => box } as DOMRect;
  };
  const columnRect = (section: Element) => {
    const all = [...document.querySelectorAll('section[aria-label]')];
    return rect(all.indexOf(section) * 512);
  };
  for (const prototype of [Element.prototype, HTMLElement.prototype]) {
    prototype.getBoundingClientRect = function getBoundingClientRect(this: Element) {
      const section = this.closest('section[aria-label]');
      return section ? columnRect(section) : base.call(this);
    };
  }
  return () => {
    for (const prototype of [Element.prototype, HTMLElement.prototype]) {
      prototype.getBoundingClientRect = base;
    }
  };
}

function press(target: Element, code: string) {
  const key = code === 'Space' ? ' ' : code;
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }),
  );
}

const cardIn = (column: string, title: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(`section[aria-label="${column}"] [data-task-id]`),
  ].find((el) => el.textContent?.includes(title));

function board(url = `/app/${WORK}/tasks?view=board`) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(
    WORK,
    new FakeTasks([
      fakeTask('tsk_plan', 'Plan the launch'),
      fakeTask('tsk_build', 'Build the page', { status: TaskStatus.IN_PROGRESS }),
      fakeTask('tsk_ship', 'Ship it', { status: TaskStatus.COMPLETED }),
    ]),
  );
  return { main, app: startApp(main, { url }) };
}

const columns = (container: HTMLElement) =>
  [...container.querySelectorAll('section[aria-label]')].map((column) =>
    column.getAttribute('aria-label'),
  );

const card = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-task-id]')].find((el) =>
    el.textContent?.includes(title),
  );

// dnd-kit starts a drag a render after the key that picks the card up, and listens for the next
// keys a moment after that: wait for the drag's first announcement ("Picked up …", replaced at
// once by "… is over Not started."), then that moment, rather than a fixed delay, which a busy
// machine can outrun
async function pickedUp(title: string) {
  await eventually(() =>
    expect(document.body.textContent).toMatch(new RegExp(`Picked up ${title}\\.|${title} is over`)),
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('the board', () => {
  it("opens a card's menu on a right-click, the card itself being the right-click area", async () => {
    const { main } = board();
    await eventually(() => expect(card('Build the page')).toBeDefined());
    rightClick(card('Build the page')!);
    const favorite = await menuItem('Favorite');
    expect(document.querySelector('[data-popup-open]')).toBe(card('Build the page'));
    click(favorite);
    await eventually(() =>
      expect(main.callsTo('tasks.setFavorite').map((call) => call.input)).toEqual([
        { id: 'tsk_build', favorite: true },
      ]),
    );
  });

  it('opens no menu on a right-click of the space around the cards', async () => {
    board();
    await eventually(() => expect(card('Build the page')).toBeDefined());
    rightClick(document.querySelector('[data-key-scope="board"]'));
    rightClick(document.querySelector('section[aria-label="In progress"]'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('shows the open statuses as columns, each with its tasks', async () => {
    const { app } = board();
    await eventually(() => expect(app.text()).toContain('Build the page'));
    expect(columns(app.container)).toEqual(['Not started', 'In progress']);
    expect(app.text()).toContain('Plan the launch');
    expect(app.text()).not.toContain('Ship it');
  });

  it('shows one column for a single status', async () => {
    const { app } = board(`/app/${WORK}/tasks?view=board&status=completed`);
    await eventually(() => expect(app.text()).toContain('Ship it'));
    expect(columns(app.container)).toEqual(['Completed']);
  });

  it("shows a subtask as a card of its own, in its status's column, with its parent's pill", async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks([
        fakeTask('tsk_plan', 'Plan the launch'),
        fakeTask('tsk_draft', 'Draft the post', {
          status: TaskStatus.IN_PROGRESS,
          parentTaskId: 'tsk_plan' as TaskId,
          parentTask: {
            id: 'tsk_plan' as TaskId,
            title: 'Plan the launch',
            status: TaskStatus.NOT_STARTED,
          },
        }),
      ]),
    );
    startApp(main, { url: `/app/${WORK}/tasks?view=board` });
    await eventually(() => expect(cardIn('In progress', 'Draft the post')).toBeDefined());
    expect(cardIn('In progress', 'Draft the post')!.textContent).toContain('Plan the launch');
    expect(cardIn('Not started', 'Plan the launch')).toBeDefined();
  });

  it('opens a card in the sheet, and Back closes it', async () => {
    const { app } = board();
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    card('Plan the launch')!.click();
    await eventually(() => expect(app.path()).toContain('sheet=tsk_plan'));
    const sheet = () => document.querySelector('[data-testid="task-sheet"]');
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toHaveProperty(
        'value',
        'Plan the launch',
      ),
    );
    app.router.history.back();
    await eventually(() => expect(app.path()).not.toContain('sheet='));
    await eventually(() => expect(sheet()).toBeNull());
  });

  it("reads what a card's sheet draws from before the sheet opens", async () => {
    const { app, main } = board();
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    const sheet = () => document.querySelector('[data-testid="task-sheet"]');
    // what the loader had read when the sheet was first drawn
    const read = new Promise<string[]>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!sheet()) return;
        observer.disconnect();
        resolve(main.calls.map((call) => call.path));
      });
      observer.observe(document.body, { subtree: true, childList: true });
    });
    card('Plan the launch')!.click();
    await eventually(() => expect(app.path()).toContain('sheet=tsk_plan'));
    // the task, its subtasks, its note and what mentions it
    expect(await read).toEqual(
      expect.arrayContaining(['tasks.get', 'tasks.subtree', 'notes.list', 'mentions.list']),
    );
  });

  it('draws the task in its sheet as its narrow page does: pill rows, with no list of named rows', async () => {
    board();
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    card('Plan the launch')!.click();
    const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
    const properties = () => sheet()?.querySelector<HTMLElement>('[aria-label="Properties"]');
    await eventually(() => expect(properties()).toBeTruthy());
    // the page's pills, not a list naming each value: one row that wraps, its properties first
    // and "+ Add" last, after whatever it connects to
    expect(properties()!.getAttribute('role')).toBe('group');
    const row = properties()!.parentElement!;
    expect(row.firstElementChild).toBe(properties());
    expect(row.lastElementChild?.getAttribute('aria-label')).toBe('Add property');
    expect(sheet()!.querySelector('dl')).toBeNull();
    // nor the sections the pills replaced
    expect(sheet()!.textContent).not.toContain('Mentioned in');
    expect(sheet()!.querySelector('[data-testid="mentions-section"]')).toBeNull();
  });

  it("shows one month in the sheet's dates picker, which two are wider than", async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks([fakeTask('tsk_dated', 'Dated task', { dueDate: '2026-06-24' as never })]),
    );
    startApp(main, { url: `/app/${WORK}/tasks?view=board&sheet=tsk_dated` });
    const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
    const due = () => sheet()?.querySelector<HTMLElement>('[aria-label^="Due date"]');
    await eventually(() => expect(due()).toBeTruthy());
    click(due()!);
    const picker = () => document.querySelector<HTMLElement>('[aria-label="Start and due dates"]');
    await eventually(() => expect(picker()).not.toBeNull());
    expect(picker()!.querySelectorAll('table')).toHaveLength(1);
    // its quick ranges are still there, above the dates
    expect(byText(picker()!, 'button', 'Next 7 days')).toBeTruthy();
  });

  it('closes the sheet with × or Esc after another card, as an entry of its own', async () => {
    const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
    const title = () =>
      sheet()?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')?.value;
    for (const how of ['button', 'key'] as const) {
      const { app } = board();
      await eventually(() => expect(card('Plan the launch')).toBeDefined());
      card('Plan the launch')!.click();
      await eventually(() => expect(title()).toBe('Plan the launch'));
      card('Build the page')!.click();
      await eventually(() => expect(title()).toBe('Build the page'));
      // the card already shown adds no entry
      const entries = app.router.history.length;
      card('Build the page')!.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(app.router.history.length).toBe(entries);

      if (how === 'button') click(sheet()!.querySelector('button[aria-label="Close"]'));
      else press(document.body, 'Escape');
      // closed, not back at the card before
      await eventually(() => expect(app.path()).not.toContain('sheet='));
      await eventually(() => expect(sheet()).toBeNull());
      expect(app.router.history.length).toBe(entries + 1);
      // Back undoes the close, then each card
      app.router.history.back();
      await eventually(() => expect(app.path()).toContain('sheet=tsk_build'));
      app.router.history.back();
      await eventually(() => expect(app.path()).toContain('sheet=tsk_plan'));
      stopApps();
    }
  });

  it('keeps the sheet through a toolbar change, and closes the same way after', async () => {
    const { app } = board();
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    card('Plan the launch')!.click();
    await eventually(() => expect(app.path()).toContain('sheet=tsk_plan'));
    const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
    await eventually(() => expect(sheet()).not.toBeNull());
    // a filter, as the toolbar writes one: in place of this entry
    await app.router.navigate({
      to: '.',
      search: (previous: object) => ({ ...previous, status: 'all' }),
      replace: true,
    } as never);
    await eventually(() => expect(app.path()).toContain('status=all'));
    expect(app.path()).toContain('sheet=tsk_plan');
    click(sheet()!.querySelector('button[aria-label="Close"]'));
    await eventually(() => expect(app.path()).not.toContain('sheet='));
    expect(app.path()).toContain('status=all');
    app.router.history.back();
    await eventually(() => expect(app.path()).toContain('sheet=tsk_plan'));
    expect(app.path()).toContain('status=all');
  });

  it('shows no sheet in the list, whatever the URL says, or for a param sheets had before', async () => {
    const sheet = () => document.querySelector('[data-sheet]');
    const list = board(`/app/${WORK}/tasks?view=list&sheet=tsk_plan`);
    await eventually(() => expect(list.app.text()).toContain('Plan the launch'));
    expect(sheet()).toBeNull();
    stopApps();
    const older = board(`/app/${WORK}/tasks?view=board&open=tsk_plan`);
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    expect(sheet()).toBeNull();
    expect(older.app.router.state.location.search).not.toHaveProperty('sheet');
  });

  it('moves a card to another column from the keyboard, setting its status', async () => {
    const restore = layOutColumns();
    try {
      const { main } = board();
      await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
      const card = cardIn('Not started', 'Plan the launch')!;
      card.focus();
      press(card, 'Space');
      await pickedUp('Plan the launch');
      press(card, 'ArrowRight');
      await eventually(() =>
        expect(document.body.textContent).toContain('Plan the launch is over In progress.'),
      );
      press(card, 'Space');
      await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
      expect(main.callsTo('tasks.updateStatus')[0].input).toEqual({
        id: 'tsk_plan',
        status: TaskStatus.IN_PROGRESS,
      });
      // the card moves at once, and stays once the columns refetch
      await eventually(() => expect(cardIn('In progress', 'Plan the launch')).toBeDefined());
      expect(cardIn('Not started', 'Plan the launch')).toBeUndefined();
    } finally {
      restore();
    }
  });

  it('dims the column a card moves to under a panel naming the sort, not its own', async () => {
    const restore = layOutColumns();
    try {
      board(`/app/${WORK}/tasks?view=board&sort=due_date`);
      await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
      const panelIn = (column: string) =>
        document.querySelector<HTMLElement>(`section[aria-label="${column}"] [data-drop]`);
      const card = cardIn('Not started', 'Plan the launch')!;
      card.focus();
      press(card, 'Space');
      await pickedUp('Plan the launch');
      // over its own column: nothing changes there
      expect(panelIn('Not started')).toBeNull();
      press(card, 'ArrowRight');
      await eventually(() =>
        expect(panelIn('In progress')?.textContent).toBe('Moves to In progress, by due date'),
      );
      press(card, 'ArrowLeft');
      await eventually(() => expect(panelIn('In progress')).toBeNull());
      expect(panelIn('Not started')).toBeNull();
      press(card, 'Escape');
      await eventually(() =>
        expect(document.body.textContent).toContain('Plan the launch was put back.'),
      );
      expect(document.querySelector('[data-drop]')).toBeNull();
    } finally {
      restore();
    }
  });

  it('puts a picked-up card back with Escape', async () => {
    const restore = layOutColumns();
    try {
      const { main } = board();
      await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
      const card = cardIn('Not started', 'Plan the launch')!;
      card.focus();
      press(card, 'Space');
      await pickedUp('Plan the launch');
      press(card, 'ArrowRight');
      press(card, 'Escape');
      await eventually(() =>
        expect(document.body.textContent).toContain('Plan the launch was put back.'),
      );
      expect(main.callsTo('tasks.updateStatus')).toHaveLength(0);
      expect(cardIn('Not started', 'Plan the launch')).toBeDefined();
    } finally {
      restore();
    }
  });
});

describe("the board's keys", () => {
  // four cards in Not started (one with two subtasks, each a card of its own), one in In progress
  function keysBoard(url = `/app/${WORK}/tasks?view=board`) {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks([
        fakeTask('tsk_plan', 'Plan the launch'),
        fakeTask('tsk_draft', 'Draft the post', { parentTaskId: 'tsk_plan' as TaskId }),
        fakeTask('tsk_review', 'Review the post', { parentTaskId: 'tsk_plan' as TaskId }),
        fakeTask('tsk_docs', 'Write the docs'),
        fakeTask('tsk_build', 'Build the page', { status: TaskStatus.IN_PROGRESS }),
      ]),
    );
    return { main, app: startApp(main, { url }) };
  }
  const key = (name: string, target: Element = document.activeElement ?? document.body) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  // a board's card: a list item, not the sheet's subtask rows
  // a card: a row of a column's grid (the sheet's subtasks are rows too, of their own list)
  const focusedCard = () =>
    document.activeElement?.closest('[data-board-cards] [role="row"][data-task-id]');
  const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
  const subtask = (title: string) =>
    [...(sheet()?.querySelectorAll<HTMLElement>('[role="row"]') ?? [])].find((el) =>
      el.textContent?.includes(title),
    );
  const firstIn = (column: string) =>
    document.querySelector<HTMLElement>(`section[aria-label="${column}"] [data-task-id]`);

  it('move through a column and across columns from arriving, without a click', async () => {
    keysBoard();
    await eventually(() => expect(cardIn('In progress', 'Build the page')).toBeDefined());
    const first = firstIn('Not started')!;
    expect(key('ArrowDown', document.body).defaultPrevented).toBe(true);
    await eventually(() => expect(focusedCard()).toBe(first));
    key('ArrowDown');
    await eventually(() => expect(focusedCard()).not.toBe(first));
    expect(focusedCard()?.closest('section')?.getAttribute('aria-label')).toBe('Not started');
    const cards = document.querySelectorAll('section[aria-label="Not started"] [data-task-id]');
    const last = cards[cards.length - 1];
    key('ArrowRight');
    await eventually(() => expect(focusedCard()).toBe(cardIn('In progress', 'Build the page')));
    key('ArrowLeft');
    // to the card at the same place in the next column: the first, as Build the page is
    await eventually(() => expect(focusedCard()).toBe(first));
    key('End');
    await eventually(() => expect(focusedCard()).toBe(last));
    key('Home');
    await eventually(() => expect(focusedCard()).toBe(first));
  });

  it('move with j and k too, and keep moving while held', async () => {
    keysBoard();
    await eventually(() => expect(cardIn('In progress', 'Build the page')).toBeDefined());
    const cards = document.querySelectorAll('section[aria-label="Not started"] [data-task-id]');
    key('j', document.body);
    await eventually(() => expect(focusedCard()).toBe(cards[0]));
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'j', repeat: true, bubbles: true, cancelable: true }),
    );
    await eventually(() => expect(focusedCard()).toBe(cards[1]));
    key('k');
    await eventually(() => expect(focusedCard()).toBe(cards[0]));
  });

  it('select down a column with Shift+↓, and every card with ⌘A, as a list does', async () => {
    const { app } = keysBoard();
    await eventually(() => expect(cardIn('In progress', 'Build the page')).toBeDefined());
    const first = firstIn('Not started')!;
    first.focus();
    first.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await eventually(() => expect(app.text()).toContain('2 selected'));
    expect(focusedCard()).toBe(
      document.querySelectorAll('section[aria-label="Not started"] [data-task-id]')[1],
    );
    const all = new KeyboardEvent('keydown', {
      key: 'a',
      code: 'KeyA',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.activeElement!.dispatchEvent(all);
    expect(all.defaultPrevented).toBe(true);
    await eventually(() => expect(app.text()).toContain('5 selected'));
    key('Escape');
    await eventually(() => expect(app.text()).not.toContain('selected'));
  });

  it('mix with ticking cards by hand: Shift+↑ unselects them, and Shift-click goes on from it', async () => {
    const { app } = keysBoard();
    await eventually(() => expect(cardIn('In progress', 'Build the page')).toBeDefined());
    const cards = () => [
      ...document.querySelectorAll<HTMLElement>('section[aria-label="Not started"] [data-task-id]'),
    ];
    const selected = () => cards().map((el) => el.getAttribute('aria-selected') === 'true');
    const box = (index: number) => cards()[index].querySelector<HTMLElement>('[role="checkbox"]')!;
    const shiftUp = () =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowUp',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    for (const index of [0, 1, 2]) {
      // the browser focuses the checkbox a click lands on
      box(index).focus();
      click(box(index));
      await eventually(() => expect(app.text()).toContain(`${index + 1} selected`));
    }
    shiftUp();
    await eventually(() => expect(selected()).toEqual([true, true, false, false]));
    shiftUp();
    await eventually(() => expect(selected()).toEqual([true, false, false, false]));
    // from the card the keys reached, not the one ticked last
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      box(3).dispatchEvent(new MouseEvent(type, { bubbles: true, shiftKey: true }));
    }
    await eventually(() => expect(selected()).toEqual([true, true, true, true]));
  });

  it("take ↑ from nothing to the first column's last card", async () => {
    keysBoard();
    await eventually(() => expect(cardIn('In progress', 'Build the page')).toBeDefined());
    key('ArrowUp', document.body);
    const cards = document.querySelectorAll('section[aria-label="Not started"] [data-task-id]');
    await eventually(() => expect(focusedCard()).toBe(cards[cards.length - 1]));
  });

  it('open the focused card with ↵ and set its status with 2, but not from outside a card', async () => {
    const { app, main } = keysBoard();
    await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
    for (const name of ['Enter', '2', 'f']) {
      expect(key(name, document.body).defaultPrevented).toBe(false);
    }
    expect(main.callsTo('tasks.updateStatus')).toEqual([]);

    cardIn('Not started', 'Plan the launch')!.focus();
    key('2');
    await eventually(() => expect(main.callsTo('tasks.updateStatus')).toHaveLength(1));
    expect(main.callsTo('tasks.updateStatus')[0].input).toEqual({
      id: 'tsk_plan',
      status: TaskStatus.IN_PROGRESS,
    });
    await eventually(() => expect(cardIn('In progress', 'Plan the launch')).toBeDefined());
    cardIn('In progress', 'Plan the launch')!.focus();
    key('Enter');
    await eventually(() =>
      expect(new URL(app.path(), 'http://x').searchParams.get('sheet')).toBe('tsk_plan'),
    );
  });

  it("keep the board's keys with its sheet open, and leave the sheet's subtasks theirs", async () => {
    keysBoard(`/app/${WORK}/tasks?view=board&sheet=tsk_plan`);
    await eventually(() => expect(subtask('Review the post')).toBeDefined());
    await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
    // from the sheet's buttons, ↓ is the board's
    const button = sheet()!.querySelector<HTMLElement>('button')!;
    button.focus();
    key('ArrowDown', button);
    await eventually(() => expect(focusedCard()).toBe(firstIn('Not started')));
    // in the sheet's subtasks, ↓ is theirs
    subtask('Draft the post')!.focus();
    key('ArrowDown');
    await eventually(() =>
      expect(document.activeElement?.closest('[role="row"]')).toBe(subtask('Review the post')),
    );
    expect(focusedCard()).toBeFalsy();
  });

  it("take no keys while typing in the sheet's title", async () => {
    const { main } = keysBoard(`/app/${WORK}/tasks?view=board&sheet=tsk_build`);
    await eventually(() =>
      expect(sheet()?.querySelector('textarea[aria-label="Title"]')).toBeTruthy(),
    );
    const title = sheet()!.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')!;
    title.focus();
    for (const name of ['ArrowDown', 'ArrowRight', 'Home', '2', 'f']) key(name, title);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(focusedCard()).toBeFalsy();
    expect(main.callsTo('tasks.updateStatus')).toEqual([]);
  });

  it('give ← and → to a picked-up card, which moves rather than focus', async () => {
    const restore = layOutColumns();
    try {
      keysBoard();
      await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
      const card = cardIn('Not started', 'Plan the launch')!;
      card.focus();
      press(card, 'Space');
      await pickedUp('Plan the launch');
      press(card, 'ArrowRight');
      await eventually(() =>
        expect(document.body.textContent).toContain('Plan the launch is over In progress.'),
      );
      // focus stayed on the picked-up card: the board's → didn't move it to Build the page
      expect(focusedCard()).toBe(card);
      press(card, 'Escape');
      await eventually(() =>
        expect(document.body.textContent).toContain('Plan the launch was put back.'),
      );
    } finally {
      restore();
    }
  });
});

describe("the board's columns", () => {
  it("counts each column's cards once they are all loaded", async () => {
    const { app } = board();
    await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
    const header = (column: string) =>
      app.container.querySelector(`section[aria-label="${column}"]`)?.textContent ?? '';
    await eventually(() => expect(header('Not started')).toContain('Not started1'));
  });

  it('counts a column from core before its pages have loaded', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    // more than a page (100) in Not started
    main.taskStores.set(
      WORK,
      new FakeTasks(
        Array.from({ length: 130 }, (_, i) =>
          fakeTask(`tsk_many${String(i).padStart(3, '0')}` as TaskId, `Task ${i}`),
        ),
      ),
    );
    // the list answers one page at a time, its cursor saying more are to come
    main.routes.set('tasks.list', (args) => {
      const items = main.taskStores.get(WORK)!.list((args.filter ?? {}) as never);
      return [{ items: items.slice(0, Number(args.limit ?? 100)), nextCursor: 'more' }, []];
    });
    const app = startApp(main, { url: `/app/${WORK}/tasks?view=board` });
    const header = () =>
      app.container.querySelector('section[aria-label="Not started"]')?.textContent ?? '';
    await eventually(() => expect(header()).toContain('Not started130'));
    expect(main.callsTo('tasks.count').length).toBeGreaterThan(0);
  });

  it('folds Completed from its "…", kept in the settings file, and unfolds it from the strip', async () => {
    const { app, main } = board(`/app/${WORK}/tasks?view=board&status=all`);
    main.routes.set('settings.set', (args) => {
      (main.taskSettings as Record<string, unknown>).boardCompletedFolded = args.value;
      return [
        {
          theme: 'system',
          general: main.settings,
          tasks: main.taskSettings,
          calendar: main.calendarSettings,
          devBrainPath: '/brain',
        },
        ['settings'],
      ];
    });
    await eventually(() => expect(cardIn('Completed', 'Ship it')).toBeDefined());
    click(app.container.querySelector('[aria-label="Completed: more"]'));
    click(await menuItem('Fold'));
    await eventually(() =>
      expect(main.callsTo('settings.set').at(-1)?.input).toEqual({
        path: 'settings.tasks.boardCompletedFolded',
        value: true,
      }),
    );
    await eventually(() =>
      expect(app.container.querySelector('section[aria-label="Completed, folded"]')).not.toBeNull(),
    );
    // named with what it shows ("Completed, 1"), then what it does
    click(app.container.querySelector('[aria-label="Completed, 1, unfold"]'));
    await eventually(() =>
      expect(main.callsTo('settings.set').at(-1)?.input).toMatchObject({ value: false }),
    );
  });

  it('selects cards, shows the bar over the board, and opens its pickers with their keys', async () => {
    const { app } = board();
    await eventually(() => expect(cardIn('Not started', 'Plan the launch')).toBeDefined());
    click(app.container.querySelector('[aria-label="Select Plan the launch"]'));
    await eventually(() => expect(app.text()).toContain('1 selected'));
    expect(document.querySelector('button[aria-keyshortcuts="S"]')?.textContent).toBe('Status');
    const card = cardIn('Not started', 'Plan the launch')!;
    // a card is a row of its column's grid, named by its title, with its selection as aria-selected
    expect(card.getAttribute('role')).toBe('row');
    expect(card.getAttribute('aria-selected')).toBe('true');
    expect(cardIn('In progress', 'Build the page')?.getAttribute('aria-selected')).toBe('false');
    expect(card.querySelector(':scope > [role="gridcell"]')).not.toBeNull();
    expect(document.getElementById(card.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Plan the launch',
    );
    const grid = card.closest('[role="grid"]')!;
    expect(grid.getAttribute('aria-label')).toBe('Not started');
    expect(grid.getAttribute('aria-multiselectable')).toBe('true');
    card.focus();
    press(card, 's');
    await eventually(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  });
});

describe("the board's task sheet", () => {
  const sheet = () => document.querySelector<HTMLElement>('[data-testid="task-sheet"]');
  const title = () =>
    sheet()?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')?.value;
  const more = () => click(sheet()!.querySelector('button[aria-label="More actions"]'));

  function withTasks(...tasks: ReturnType<typeof fakeTask>[]) {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    const store = new FakeTasks(tasks);
    main.taskStores.set(WORK, store);
    // a copy each time, as IPC sends one: never the stored row, which a restore changes in place
    main.routes.set('tasks.get', (args) => [
      structuredClone(store.tasks.find((task) => task.id === args.id)),
      [],
    ]);
    return { main, app: startApp(main, { url: `/app/${WORK}/tasks?view=board` }) };
  }

  it('lifts the card whose task the sheet shows, and lets it down when the sheet closes', async () => {
    const { app } = board();
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    expect(card('Plan the launch')!.hasAttribute('data-open')).toBe(false);
    card('Plan the launch')!.click();
    await eventually(() => expect(card('Plan the launch')!.hasAttribute('data-open')).toBe(true));
    expect(card('Build the page')!.hasAttribute('data-open')).toBe(false);
    // another card takes it over
    card('Build the page')!.click();
    await eventually(() => expect(card('Build the page')!.hasAttribute('data-open')).toBe(true));
    expect(card('Plan the launch')!.hasAttribute('data-open')).toBe(false);
    click(sheet()!.querySelector('button[aria-label="Close"]'));
    await eventually(() => expect(app.path()).not.toContain('sheet='));
    await eventually(() => expect(card('Build the page')!.hasAttribute('data-open')).toBe(false));
  });

  it('stars the task from its "…" menu, where the page has its star', async () => {
    const { main } = board(`/app/${WORK}/tasks?view=board&sheet=tsk_plan`);
    await eventually(() => expect(title()).toBe('Plan the launch'));
    more();
    click(await menuItem('Favorite'));
    await eventually(() =>
      expect(main.callsTo('tasks.setFavorite').map((call) => call.input)).toEqual([
        { id: 'tsk_plan', favorite: true },
      ]),
    );
  });

  it('moves the task to the trash from "…", closing; Back shows it in the trash', async () => {
    const { app, main } = board(`/app/${WORK}/tasks?view=board&sheet=tsk_plan`);
    await eventually(() => expect(title()).toBe('Plan the launch'));
    more();
    click(await menuItem('Move to trash'));
    await eventually(() => expect(main.callsTo('archive.archiveTask')).toHaveLength(1));
    await eventually(() => expect(app.path()).not.toContain('sheet='));
    app.router.history.back();
    await eventually(() => expect(app.path()).toContain('sheet=tsk_plan'));
    // shown as its page shows it: when it went, read-only, Restore in the header
    await eventually(() => expect(sheet()?.textContent).toContain('Trashed'));
    expect(sheet()!.querySelector('textarea[aria-label="Title"]')).toBeNull();
    expect(byText(sheet()!, 'button', 'Restore')).not.toBeNull();
  });

  it('restores a task in the trash, or deletes it for good, its entry replaced', async () => {
    const trashed = () =>
      fakeTask('tsk_old', 'Old idea', { archivedAt: new Date(2026, 5, 20) as never });
    {
      const { app, main } = withTasks(fakeTask('tsk_plan', 'Plan the launch'), trashed());
      await app.router.navigate({ to: '.', search: { view: 'board', sheet: 'tsk_old' } } as never);
      await eventually(() => expect(byText(sheet()!, 'button', 'Restore')).not.toBeNull());
      click(byText(sheet()!, 'button', 'Restore'));
      await eventually(() =>
        expect(main.callsTo('archive.restoreTask').map((call) => call.input)).toEqual([
          { id: 'tsk_old' },
        ]),
      );
      // back as it was: its title editable again
      await eventually(() => expect(title()).toBe('Old idea'));
      stopApps();
    }
    const { app, main } = withTasks(fakeTask('tsk_plan', 'Plan the launch'), trashed());
    await app.router.navigate({ to: '.', search: { view: 'board', sheet: 'tsk_old' } } as never);
    await eventually(() => expect(byText(sheet()!, 'button', 'Delete forever')).not.toBeNull());
    const entries = app.router.history.length;
    click(byText(sheet()!, 'button', 'Delete forever'));
    const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
    await eventually(() => expect(alert()?.textContent).toContain('Delete task forever?'));
    click(byText(alert()!, 'button', 'Delete forever'));
    await eventually(() =>
      expect(main.callsTo('tasks.delete').map((call) => call.input)).toEqual([{ id: 'tsk_old' }]),
    );
    await eventually(() => expect(app.path()).not.toContain('sheet='));
    // replaced, as a deleted event's is: nothing to go back to
    expect(app.router.history.length).toBe(entries);
  });

  it('opens a subtask in the same sheet, as an entry of its own', async () => {
    const { app } = withTasks(
      fakeTask('tsk_plan', 'Plan the launch'),
      fakeTask('tsk_draft', 'Draft the post', { parentTaskId: 'tsk_plan' as TaskId }),
    );
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    card('Plan the launch')!.click();
    await eventually(() => expect(title()).toBe('Plan the launch'));
    const row = () =>
      [...sheet()!.querySelectorAll<HTMLElement>('[data-task-id]')].find((el) =>
        el.textContent?.includes('Draft the post'),
      );
    await eventually(() => expect(row()).toBeDefined());
    row()!.click();
    await eventually(() => expect(app.path()).toContain('sheet=tsk_draft'));
    await eventually(() => expect(title()).toBe('Draft the post'));
    app.router.history.back();
    await eventually(() => expect(app.path()).toContain('sheet=tsk_plan'));
  });

  it('focuses the sheet when it shows another item, as what had focus is gone', async () => {
    const { app } = withTasks(
      fakeTask('tsk_plan', 'Plan the launch'),
      fakeTask('tsk_draft', 'Draft the post', { parentTaskId: 'tsk_plan' as TaskId }),
    );
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    card('Plan the launch')!.click();
    const row = () =>
      [...sheet()!.querySelectorAll<HTMLElement>('[data-task-id]')].find((el) =>
        el.textContent?.includes('Draft the post'),
      );
    await eventually(() => expect(row()).toBeDefined());
    row()!.focus();
    row()!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    await eventually(() => expect(app.path()).toContain('sheet=tsk_draft'));
    await eventually(() => expect(title()).toBe('Draft the post'));
    await eventually(() => expect(document.activeElement).toBe(sheet()));
  });

  it('docked, goes on to its header with Tab past the last control, not back into the middle', async () => {
    // a wide window, where the sheet docks beside the board: not modal, so not a focus trap
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(WORK, new FakeTasks([fakeTask('tsk_plan', 'Plan the launch')]));
    startApp(main, { url: `/app/${WORK}/tasks?view=board`, windowSize: 'wide' });
    await eventually(() => expect(card('Plan the launch')).toBeDefined());
    card('Plan the launch')!.click();
    await eventually(() => expect(title()).toBe('Plan the launch'));
    const tabbable = () =>
      [
        ...sheet()!.querySelectorAll<HTMLElement>(
          'button, input, [tabindex], [contenteditable="true"]',
        ),
      ].filter((el) => el.tabIndex >= 0 && !el.hasAttribute('data-base-ui-focus-guard'));
    const last = tabbable().at(-1)!;
    const tab = (target: HTMLElement, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event;
    };
    last.focus();
    expect(tab(last).defaultPrevented).toBe(true);
    // the header's first control: its "…"
    expect(document.activeElement).toBe(tabbable()[0]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('More actions');
    // Shift+Tab is the browser's, out to the page; Tab from the middle too
    expect(tab(tabbable()[0], true).defaultPrevented).toBe(false);
    expect(tab(tabbable()[1]).defaultPrevented).toBe(false);
  });
});
