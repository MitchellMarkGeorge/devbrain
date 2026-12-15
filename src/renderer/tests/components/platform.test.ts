import { describe, expect, it } from 'vitest';
import {
  ariaKeyShortcuts,
  formatKeys,
  platformFromNode,
  platformWords,
} from '@renderer/components/lib/platform';

describe('platformFromNode', () => {
  it('maps Node platforms, with every other one keeping a system frame', () => {
    expect(platformFromNode('darwin')).toBe('macos');
    expect(platformFromNode('win32')).toBe('windows');
    expect(platformFromNode('linux')).toBe('linux');
    expect(platformFromNode('freebsd')).toBe('linux');
  });
});

describe('platformWords', () => {
  it('names the file manager and the computer as each platform does', () => {
    expect(platformWords('macos')).toEqual({ fileManager: 'Finder', computer: 'this Mac' });
    expect(platformWords('windows')).toEqual({ fileManager: 'Explorer', computer: 'this PC' });
    expect(platformWords('linux')).toEqual({
      fileManager: 'File Manager',
      computer: 'this computer',
    });
  });
});

describe('formatKeys', () => {
  it('leaves macOS notation as it is on macOS', () => {
    expect(formatKeys('⌘⇧X', 'macos')).toBe('⌘⇧X');
  });

  it('names the modifiers off macOS, Ctrl first', () => {
    for (const platform of ['windows', 'linux'] as const) {
      expect(formatKeys('⌘K', platform)).toBe('Ctrl+K');
      expect(formatKeys('⌘\\', platform)).toBe('Ctrl+\\');
      expect(formatKeys('⌘⇧X', platform)).toBe('Ctrl+Shift+X');
      expect(formatKeys('⇧⌘X', platform)).toBe('Ctrl+Shift+X');
      expect(formatKeys('⌥⌘N', platform)).toBe('Ctrl+Alt+N');
      expect(formatKeys('⇧2', platform)).toBe('Shift+2');
      expect(formatKeys('⌘,', platform)).toBe('Ctrl+,');
    }
  });

  it('names the keys only macOS draws as glyphs, inside a chord', () => {
    expect(formatKeys('⌘↵', 'windows')).toBe('Ctrl+Enter');
    expect(formatKeys('⌘⌫', 'windows')).toBe('Ctrl+Backspace');
  });

  it('leaves lone keys and sequences alone', () => {
    expect(formatKeys('↵', 'windows')).toBe('↵');
    expect(formatKeys('F', 'linux')).toBe('F');
    expect(formatKeys('G T', 'windows')).toBe('G T');
    expect(formatKeys('Esc', 'windows')).toBe('Esc');
  });

  it('names a lone modifier', () => {
    expect(formatKeys('⌘', 'windows')).toBe('Ctrl');
  });
});

describe('ariaKeyShortcuts', () => {
  it('names ⌘ as Meta on macOS and Control elsewhere, as aria-keyshortcuts writes them', () => {
    expect(ariaKeyShortcuts('⌘K', 'macos')).toBe('Meta+K');
    expect(ariaKeyShortcuts('⌘K', 'windows')).toBe('Control+K');
    expect(ariaKeyShortcuts('⌘K', 'linux')).toBe('Control+K');
    expect(ariaKeyShortcuts('⌘⇧X', 'macos')).toBe('Meta+Shift+X');
    expect(ariaKeyShortcuts('⌘↵', 'windows')).toBe('Control+Enter');
    expect(ariaKeyShortcuts('?', 'windows')).toBe('?');
  });

  it('names keys already written for Windows and Linux, and gives no form for a sequence', () => {
    expect(ariaKeyShortcuts('Ctrl+Backspace', 'windows')).toBe('Control+Backspace');
    expect(ariaKeyShortcuts('Shift+1', 'linux')).toBe('Shift+1');
    expect(ariaKeyShortcuts('⇧1', 'macos')).toBe('Shift+1');
    expect(ariaKeyShortcuts('Esc', 'macos')).toBe('Escape');
    expect(ariaKeyShortcuts('G T', 'macos')).toBeUndefined();
  });
});
