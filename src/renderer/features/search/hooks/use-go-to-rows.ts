import { useMemo } from 'react';
import { commandShortcut, useCommandList, useKeyboard, useKeyboardState } from '@renderer/keyboard';
import { Row, PAGE_ICONS } from '../components/SearchRow';

/** The registry's "go to a page" commands, with the keys the keymap binds them to. */
export function useGoToRows(): Row[] {
  const commands = useCommandList();
  const { keymap, platform } = useKeyboard();
  const { mode } = useKeyboardState();
  return useMemo(
    () =>
      commands
        .filter(({ id }) => id in PAGE_ICONS)
        .map((command) => ({
          kind: 'command' as const,
          key: command.id,
          command,
          shortcut: commandShortcut(keymap, command.id, mode, platform),
        })),
    [commands, keymap, mode, platform],
  );
}
