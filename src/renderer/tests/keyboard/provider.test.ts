import { act, createElement, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAppCommands,
  defaultKeymap,
  KeyboardProvider,
  KeyScope,
  shortcutSections,
  ShortcutsDialog,
  useCommands,
  useKeyboardState,
  type AppCommandActions,
  type Command,
  type KeyboardState,
} from '@renderer/keyboard';
import { ModalProvider, useModals, type ModalProps } from '@renderer/app/modals';
import { keymap, press } from './helpers';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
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

function render(node: ReactNode) {
  act(() => root.render(node));
}

function Commands({ commands, children }: { commands: Command[]; children?: ReactNode }) {
  useCommands(commands);
  return children ?? null;
}

function actions(): AppCommandActions {
  return {
    openSearch: vi.fn(),
    newTask: vi.fn(),
    newNote: vi.fn(),
    goTo: vi.fn(),
    openShortcuts: vi.fn(),
    toggleSidebar: vi.fn(),
  };
}

describe('the default keymap', () => {
  it.each([
    [['k'], { meta: true }, 'openSearch', undefined],
    [['c'], {}, 'newTask', undefined],
    [['n'], {}, 'newNote', undefined],
    [['g', 'h'], {}, 'goTo', 'home'],
    [['g', 't'], {}, 'goTo', 'tasks'],
    [['g', 'p'], {}, 'goTo', 'projects'],
    [['g', 'n'], {}, 'goTo', 'notes'],
    [['g', 'c'], {}, 'goTo', 'calendar'],
    [['g', 'i'], {}, 'goTo', 'integrations'],
    [['g', 's'], {}, 'goTo', 'settings'],
    [['g', 'x'], {}, 'goTo', 'trash'],
    [['?'], { shift: true }, 'openShortcuts', undefined],
    [['\\'], { meta: true, code: 'Backslash' }, 'toggleSidebar', undefined],
  ] as const)('%j runs %s', (keys, options, action, arg) => {
    const app = actions();
    render(
      createElement(
        KeyboardProvider,
        { keymap: defaultKeymap, platform: 'macos' },
        createElement(Commands, { commands: createAppCommands(app) }),
      ),
    );
    for (const key of keys) act(() => press(document.body, key, options));
    expect(app[action]).toHaveBeenCalledTimes(1);
    if (arg) expect(app.goTo).toHaveBeenCalledWith(arg);
  });

  it('reads mod as Ctrl off macOS', () => {
    const app = actions();
    render(
      createElement(
        KeyboardProvider,
        { keymap: defaultKeymap, platform: 'windows' },
        createElement(Commands, { commands: createAppCommands(app) }),
      ),
    );
    act(() => press(document.body, 'k', { ctrl: true }));
    expect(app.openSearch).toHaveBeenCalledTimes(1);
  });

  it('draws the shortcuts sheet’s sections', () => {
    const commands = createAppCommands(actions());
    const [everywhere] = shortcutSections(defaultKeymap, commands, 'default', 'macos');
    expect(everywhere.title).toBe('Everywhere');
    expect(everywhere.rows.slice(0, 4)).toEqual([
      { label: 'Search', bindings: [['⌘K'], ['/']] },
      { label: 'New task', bindings: [['c']] },
      { label: 'New note', bindings: [['n']] },
      { label: 'Go to Home', bindings: [['g', 'h']] },
    ]);
  });
});

describe('createAppCommands', () => {
  it('leaves out the commands whose action is not given, so their keys go through', () => {
    const goTo = vi.fn();
    render(
      createElement(
        KeyboardProvider,
        { keymap: defaultKeymap, platform: 'macos' },
        createElement(Commands, { commands: createAppCommands({ goTo }) }),
      ),
    );
    expect(press(document.body, 'c').defaultPrevented).toBe(false);
    expect(press(document.body, 'k', { meta: true }).defaultPrevented).toBe(false);
    act(() => press(document.body, 'g'));
    act(() => press(document.body, 't'));
    expect(goTo).toHaveBeenCalledWith('tasks');
    const titles = createAppCommands({ goTo }).map((c) => c.title);
    expect(titles).toEqual([
      'Go to Home',
      'Go to Focus',
      'Go to Tasks',
      'Go to Projects',
      'Go to Notes',
      'Go to Calendar',
      'Go to Integrations',
      'Go to Settings',
      'Go to Trash',
    ]);
  });
});

describe('shortcutSections', () => {
  const commands: Command[] = [
    { id: 'list.down', title: 'Down', scope: 'list', run: () => {} },
    { id: 'list.up', title: 'Up', scope: 'list', run: () => {} },
  ];

  it('merges entries sharing a label, groups by scope, and skips hidden and other modes', () => {
    const map = keymap(
      [
        { scope: 'list', mode: 'normal', keys: 'j', command: 'list.down', label: 'Down / up' },
        { scope: 'list', mode: 'normal', keys: 'k', command: 'list.up', label: 'Down / up' },
        { scope: 'list', mode: 'normal', keys: 'arrowdown', command: 'list.down', hidden: true },
        { scope: 'list', mode: 'visual', keys: 'j', command: 'list.down' },
        { scope: 'global', keys: 'x', command: 'unregistered' },
      ],
      { modes: ['normal', 'visual'], upperCaseKeys: false },
    );
    expect(shortcutSections(map, commands, 'normal', 'macos')).toEqual([
      { title: 'Lists', rows: [{ label: 'Down / up', bindings: [['j'], ['k']] }] },
    ]);
  });
});

describe('the shortcuts dialog’s listed keys', () => {
  it('follow the keymap’s entries as rows of their groups, named for the platform', () => {
    const map = keymap([{ scope: 'global', keys: 'c', command: 'task.new', label: 'New task' }], {
      groups: ['Everywhere', 'Board', 'Dialogs'],
      listed: [
        { group: 'Dialogs', label: 'Create', keys: ['mod+enter'] },
        { group: 'Board', label: 'Move the card', keys: ['arrowleft', 'arrowright'] },
        { group: 'Board', label: 'Broken', keys: ['nope+x'] },
      ],
    });
    expect(shortcutSections(map, [], 'default', 'windows')).toEqual([
      { title: 'Everywhere', rows: [{ label: 'New task', bindings: [['c']] }] },
      { title: 'Board', rows: [{ label: 'Move the card', bindings: [['←'], ['→']] }] },
      { title: 'Dialogs', rows: [{ label: 'Create', bindings: [['⌃↵']] }] },
    ]);
  });

  it('give the default keymap the board’s and the dialogs’ sections', () => {
    const commands = createAppCommands(actions());
    const titles = shortcutSections(defaultKeymap, commands, 'default', 'macos').map(
      (section) => section.title,
    );
    expect(titles).toEqual(['Everywhere', 'Lists', 'Calendar', 'Board', 'Dialogs and search']);
  });
});

describe('useCommands', () => {
  it('registers while mounted and unregisters on unmount', () => {
    const run = vi.fn();
    const map = keymap([{ scope: 'global', keys: 'x', command: 'demo' }]);
    const command: Command = { id: 'demo', title: 'Demo', scope: 'global', run };
    render(
      createElement(
        KeyboardProvider,
        { keymap: map },
        createElement(Commands, { commands: [command] }),
      ),
    );
    act(() => press(document.body, 'x'));
    expect(run).toHaveBeenCalledTimes(1);

    render(createElement(KeyboardProvider, { keymap: map }));
    act(() => press(document.body, 'x'));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs the latest render’s closure without re-registering', () => {
    const seen: number[] = [];
    const map = keymap([{ scope: 'global', keys: 'x', command: 'demo' }]);
    const tree = (value: number) =>
      createElement(
        KeyboardProvider,
        { keymap: map },
        createElement(Commands, {
          commands: [
            {
              id: 'demo',
              title: 'Demo',
              scope: 'global',
              run: () => {
                seen.push(value);
              },
            },
          ],
        }),
      );
    render(tree(1));
    render(tree(2));
    act(() => press(document.body, 'x'));
    expect(seen).toEqual([2]);
  });
});

describe('KeyScope', () => {
  it('scopes keys to focus inside it, and a dialog scope is modal', () => {
    const down = vi.fn();
    const map = keymap([
      { scope: 'list', keys: 'j', command: 'list.down' },
      { scope: 'global', keys: 'c', command: 'task.new' },
    ]);
    const newTask = vi.fn();
    const commands: Command[] = [
      { id: 'list.down', title: 'Down', scope: 'list', run: down },
      { id: 'task.new', title: 'New task', scope: 'global', run: newTask },
    ];
    const tree = (dialog: boolean) =>
      createElement(
        KeyboardProvider,
        { keymap: map },
        createElement(
          Commands,
          { commands },
          createElement(KeyScope, { name: 'list' }, createElement('button', { id: 'row' })),
          dialog &&
            createElement(KeyScope, { name: 'dialog' }, createElement('button', { id: 'ok' })),
        ),
      );
    render(tree(false));
    const row = document.getElementById('row')!;
    expect(row.parentElement?.getAttribute('data-key-scope')).toBe('list');
    act(() => press(row, 'j'));
    expect(down).toHaveBeenCalledTimes(1);

    render(tree(true));
    act(() => press(row, 'j'));
    act(() => press(document.getElementById('ok')!, 'c'));
    expect(down).toHaveBeenCalledTimes(1);
    expect(newTask).not.toHaveBeenCalled();
  });
});

describe('useKeyboardState', () => {
  it('follows the pending sequence', () => {
    const states: KeyboardState[] = [];
    function Status() {
      states.push(useKeyboardState());
      return null;
    }
    const map = keymap([{ scope: 'global', keys: 'g t', command: 'nav.tasks' }]);
    render(
      createElement(
        KeyboardProvider,
        { keymap: map },
        createElement(Commands, {
          commands: [{ id: 'nav.tasks', title: 'Tasks', scope: 'global', run: () => {} }],
        }),
        createElement(Status),
      ),
    );
    act(() => press(document.body, 'g'));
    expect(states[states.length - 1].pending).toEqual(['g']);
    act(() => press(document.body, 't'));
    expect(states[states.length - 1].pending).toEqual([]);
  });
});

describe('ShortcutsDialog', () => {
  it('opens through useModals, blocks the keys under it, and is removed once closed', async () => {
    const app = actions();
    let mounted = false;
    // the modal useModals draws: unmounted only once the provider drops it
    function Mounted(props: ModalProps) {
      useEffect(() => {
        mounted = true;
        return () => {
          mounted = false;
        };
      }, []);
      return createElement(ShortcutsDialog, props);
    }
    function Page() {
      const modals = useModals();
      useCommands(
        createAppCommands({
          ...app,
          openShortcuts: () => modals.open((props) => createElement(Mounted, props)),
        }),
      );
      return null;
    }
    // as in the root layout: the keyboard above the dialogs, which render outside the page
    render(
      createElement(
        KeyboardProvider,
        { keymap: defaultKeymap, platform: 'macos' },
        createElement(ModalProvider, null, createElement(Page)),
      ),
    );

    act(() => press(document.body, '?', { shift: true }));
    const title = () => document.body.querySelector('h2');
    await vi.waitFor(() => expect(title()?.textContent).toBe('Keyboard shortcuts'));
    expect(mounted).toBe(true);
    expect(document.body.textContent).toContain('Go to Tasks');

    // the dialog is modal: C doesn't reach the global scope under it
    act(() => press(document.activeElement ?? document.body, 'c'));
    expect(app.newTask).not.toHaveBeenCalled();

    act(() => press(document.activeElement ?? document.body, 'Escape'));
    await vi.waitFor(() => expect(title()).toBeNull());
    await vi.waitFor(() => expect(mounted).toBe(false));
    act(() => press(document.body, 'c'));
    expect(app.newTask).toHaveBeenCalledTimes(1);
  });
});
