import { placeSections } from '@renderer/keyboard/shortcuts';
import { describe, expect, it } from 'vitest';
import { commandShortcut, defaultKeymap, type Keymap } from '@renderer/keyboard';

describe('commandShortcut', () => {
  it("names a command's keys for the platform, as the shortcuts dialog does", () => {
    expect(commandShortcut(defaultKeymap, 'nav.tasks', 'default', 'macos')).toBe('g t');
    expect(commandShortcut(defaultKeymap, 'search.open', 'default', 'macos')).toBe('⌘K');
    expect(commandShortcut(defaultKeymap, 'search.open', 'default', 'windows')).toBe('Ctrl+K');
  });

  it('gives nothing for an unbound command, a hidden binding or another mode', () => {
    const keymap: Keymap = {
      id: 'test',
      title: 'Test',
      entries: [
        { scope: 'global', keys: 'g t', command: 'nav.tasks', hidden: true },
        { scope: 'global', keys: 'g h', command: 'nav.home', mode: 'normal' },
      ],
    };
    expect(commandShortcut(keymap, 'nav.tasks', 'default', 'macos')).toBeUndefined();
    expect(commandShortcut(keymap, 'nav.home', 'insert', 'macos')).toBeUndefined();
    expect(commandShortcut(keymap, 'nav.home', 'normal', 'macos')).toBe('g h');
    expect(commandShortcut(keymap, 'nav.notes', 'default', 'macos')).toBeUndefined();
  });
});

describe('placeSections', () => {
  const sections = ['Everywhere', 'Lists', 'Calendar', 'Board', 'Dialogs and search'].map(
    (title) => ({ title, rows: [{ label: title, bindings: [['x']] }] }),
  );
  // each title, marked "here" or "hidden" (not relevant, behind "Show all shortcuts")
  const order = (scopes: Parameters<typeof placeSections>[1]) =>
    placeSections(sections, scopes).map(({ title, here, relevant }) =>
      here ? `${title} (here)` : relevant ? title : `${title} (hidden)`,
    );

  it('puts the page’s sections first, and hides the other pages’', () => {
    expect(order(['board', 'global'])).toEqual([
      'Board (here)',
      'Everywhere',
      'Lists (hidden)',
      'Calendar (hidden)',
      'Dialogs and search',
    ]);
    expect(order(['list', 'calendar', 'global'])).toEqual([
      'Lists (here)',
      'Calendar (here)',
      'Everywhere',
      'Board (hidden)',
      'Dialogs and search',
    ]);
  });

  it('shows only the keys for every page where no part of a page has keys', () => {
    expect(order(['global'])).toEqual([
      'Everywhere',
      'Lists (hidden)',
      'Calendar (hidden)',
      'Board (hidden)',
      'Dialogs and search',
    ]);
  });
});
