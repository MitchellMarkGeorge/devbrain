import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calendarCommands,
  createAppCommands,
  defaultKeymap,
  inArrowWidget,
  KeyboardProvider,
  KeyScope,
  parseKeys,
  shortcutSections,
  useCalendarCommands,
  useCommands,
  type CalendarCommandActions,
} from '@renderer/keyboard';
import { press } from './helpers';

// The calendar's keys in the default keymap, over a stand-in page in an ambient `calendar` scope.
// That they do what the page's buttons do, history entries included, is in the routing tests.

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
});

function actions() {
  return {
    today: vi.fn(),
    step: vi.fn(),
    setView: vi.fn(),
    newEvent: vi.fn(),
    newTask: vi.fn(),
    newNote: vi.fn(),
  };
}

function Page({ calendar, children }: { calendar: CalendarCommandActions; children?: ReactNode }) {
  useCalendarCommands(calendar);
  return createElement(KeyScope, { name: 'calendar', ambient: true }, children);
}

function App({ app, children }: { app: ReturnType<typeof actions>; children?: ReactNode }) {
  useCommands(createAppCommands({ newTask: app.newTask, newNote: app.newNote }));
  return createElement(Page, { calendar: app }, children);
}

function mount(children?: ReactNode) {
  const app = actions();
  act(() =>
    root.render(
      createElement(
        KeyboardProvider,
        { keymap: defaultKeymap, platform: 'macos' },
        createElement(App, { app }, children),
      ),
    ),
  );
  return app;
}

const key = (target: EventTarget, name: string) => act(() => void press(target, name));

describe('the calendar keys', () => {
  it.each([
    ['t', 'today', undefined],
    ['ArrowLeft', 'step', -1],
    ['ArrowRight', 'step', 1],
    ['k', 'step', -1],
    ['j', 'step', 1],
    ['d', 'setView', 'day'],
    ['w', 'setView', 'week'],
    ['m', 'setView', 'month'],
    ['e', 'newEvent', undefined],
  ] as const)('%s runs %s', (name, action, arg) => {
    const app = mount();
    const event = press(document.body, name);
    expect(event.defaultPrevented).toBe(true);
    expect(app[action]).toHaveBeenCalledTimes(1);
    if (arg !== undefined) expect(app[action]).toHaveBeenCalledWith(arg);
  });

  it('leave C and N to New task and New note', () => {
    const app = mount();
    key(document.body, 'c');
    key(document.body, 'n');
    expect(app.newTask).toHaveBeenCalledTimes(1);
    expect(app.newNote).toHaveBeenCalledTimes(1);
    expect(app.newEvent).not.toHaveBeenCalled();
    expect(app.step).not.toHaveBeenCalled();
  });

  it('don’t fire while typing in a field or the editor', () => {
    const app = mount([
      createElement('input', { key: 'input', 'aria-label': 'Title' }),
      createElement('div', { key: 'editor', contentEditable: true, 'aria-label': 'Notes' }),
    ]);
    const input = container.querySelector('input')!;
    const editor = container.querySelector('[contenteditable]')!;
    for (const target of [input, editor]) {
      for (const name of ['t', 'ArrowLeft', 'j', 'd', 'e']) {
        expect(press(target, name).defaultPrevented).toBe(false);
      }
    }
    expect([app.today, app.step, app.setView, app.newEvent].map((fn) => fn.mock.calls)).toEqual([
      [],
      [],
      [],
      [],
    ]);
  });

  it('leave ← and → to a widget that moves focus with them, such as the view switch', () => {
    const app = mount(
      createElement(
        'div',
        { 'data-slot': 'toggle-group' },
        createElement('button', { type: 'button' }, 'Week'),
      ),
    );
    const toggle = container.querySelector('button')!;
    toggle.focus();
    expect(press(toggle, 'ArrowRight').defaultPrevented).toBe(false);
    expect(app.step).not.toHaveBeenCalled();
    // its letters are still the calendar's
    key(toggle, 'm');
    expect(app.setView).toHaveBeenCalledWith('month');
  });

  it('go through once the page is gone', () => {
    const app = mount();
    act(() => root.render(createElement(KeyboardProvider, { keymap: defaultKeymap }, null)));
    expect(press(document.body, 't').defaultPrevented).toBe(false);
    expect(app.today).not.toHaveBeenCalled();
  });
});

describe('calendarCommands', () => {
  it('leaves out the commands whose action is not given', () => {
    expect(calendarCommands({ today: () => {} }).map((command) => command.id)).toEqual([
      'calendar.today',
    ]);
    expect(calendarCommands({}).length).toBe(0);
  });

  it('tells a widget that moves focus with arrows', () => {
    document.body.innerHTML =
      '<div role="grid"><button id="day"></button></div><div role="menu"><div id="item"></div></div>' +
      '<button id="plain"></button>';
    expect(inArrowWidget(document.getElementById('day'))).toBe(true);
    expect(inArrowWidget(document.getElementById('item'))).toBe(true);
    expect(inArrowWidget(document.getElementById('plain'))).toBe(false);
    expect(inArrowWidget(document.body)).toBe(false);
  });
});

describe('the default keymap’s calendar entries', () => {
  it('bind no key a global single key already has', () => {
    const strokes = (scope: string) =>
      defaultKeymap.entries
        .filter((entry) => entry.scope === scope)
        .map((entry) => parseKeys(entry.keys, 'macos').join(' '));
    const global = new Set(strokes('global'));
    // a global sequence's first key (G) would wait for the second
    const firsts = new Set([...global].map((keys) => keys.split(' ')[0]));
    for (const keys of strokes('calendar')) {
      expect(global.has(keys) || firsts.has(keys)).toBe(false);
    }
  });

  it('are listed in the shortcuts dialog’s Calendar section from any page', () => {
    const sections = shortcutSections(defaultKeymap, [], 'default', 'macos');
    const calendar = sections.find((section) => section.title === 'Calendar');
    expect(calendar?.rows).toEqual([
      { label: 'Today', bindings: [['t']] },
      { label: 'Previous / next', bindings: [['←'], ['→'], ['k'], ['j']] },
      { label: 'Day / week / month', bindings: [['d'], ['w'], ['m']] },
      { label: 'New event', bindings: [['e']] },
      { label: 'Open the focused event’s card, then its sheet', bindings: [['↵']] },
    ]);
  });
});
