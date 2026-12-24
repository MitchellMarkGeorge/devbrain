import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { usePlatform, type Platform } from '@renderer/components/lib/platform';
import { CommandRegistry, type Command, type CommandArgs } from './commands';
import { KeyDispatcher, type KeyboardState } from './dispatcher';
import type { Keymap } from './keymap';
import { commandShortcut } from './shortcuts';
import { attachReturnFocus } from './return-focus';
import { UndoStack, type Undoable } from './undo';

interface KeyboardContextValue {
  registry: CommandRegistry;
  undoStack: UndoStack;
  dispatcher: KeyDispatcher;
  keymap: Keymap;
  platform: Platform;
}

const KeyboardContext = createContext<KeyboardContextValue | null>(null);

/** `app.undo`: takes back the newest entry of the undo stack. Registered by `KeyboardProvider`. */
export const UNDO_COMMAND_ID = 'app.undo';

export interface KeyboardProviderProps {
  /** the active keymap; swapping it (default for Vim) keeps the registry and the undo stack */
  keymap: Keymap;
  /** the platform `mod` is read for; the window frame's (`usePlatform`) by default */
  platform?: Platform;
  /** a command that threw or rejected; `console.error` by default */
  onError?: (error: unknown, command: Command) => void;
  /** the undo key took a change back: the app says which, as nothing else shows it did */
  onUndone?: (entry: Undoable) => void;
  /** the undo key's change couldn't be taken back; `console.error` by default */
  onUndoError?: (error: unknown) => void;
  children?: ReactNode;
}

/**
 * The keyboard layer: the command registry, the undo stack and the dispatcher listening on the
 * window. Mount one, around the app.
 */
export function KeyboardProvider({
  keymap,
  platform,
  onError,
  onUndone,
  onUndoError,
  children,
}: KeyboardProviderProps) {
  // the latest of each, for the undo command registered once
  const undoHandlers = useRef({ onUndone, onUndoError });
  useEffect(() => {
    undoHandlers.current = { onUndone, onUndoError };
  });
  const framePlatform = usePlatform();
  const activePlatform = platform ?? framePlatform;
  const [core] = useState(() => {
    const registry = new CommandRegistry();
    const undoStack = new UndoStack();
    const dispatcher = new KeyDispatcher({
      keymap,
      registry,
      undoStack,
      platform: activePlatform,
    });
    return { registry, undoStack, dispatcher };
  });

  useEffect(() => core.dispatcher.setKeymap(keymap), [core, keymap]);
  useEffect(() => core.dispatcher.setPlatform(activePlatform), [core, activePlatform]);
  useEffect(() => core.dispatcher.setOnError(onError), [core, onError]);
  useEffect(() => core.dispatcher.attach(window), [core]);
  useEffect(() => attachReturnFocus(window), []);
  useEffect(
    () =>
      core.registry.register([
        {
          id: UNDO_COMMAND_ID,
          title: 'Undo',
          scope: 'global',
          run: (ctx) => {
            ctx.undoStack.undo().then(
              (entry) => {
                if (entry) undoHandlers.current.onUndone?.(entry);
              },
              (error: unknown) => {
                const { onUndoError: report } = undoHandlers.current;
                if (report) report(error);
                else console.error('Undo failed:', error);
              },
            );
          },
          enabled: (ctx) => ctx.undoStack.size > 0,
        },
      ]),
    [core],
  );

  const value = useMemo(
    () => ({ ...core, keymap, platform: activePlatform }),
    [core, keymap, activePlatform],
  );
  return <KeyboardContext.Provider value={value}>{children}</KeyboardContext.Provider>;
}

export function useKeyboard(): KeyboardContextValue {
  const value = useContext(KeyboardContext);
  if (!value) throw new Error('useKeyboard needs a KeyboardProvider');
  return value;
}

/** What `useCommands` binds its commands to. */
export interface UseCommandsOptions {
  /**
   * the key scope's element they belong to: they run only while it is an active scope, and before
   * the same ids registered without one (`CommandRegistry`). `<KeyScope commands>` passes its own
   */
  element?: RefObject<Element | null>;
}

/**
 * Registers commands while the component is mounted. They re-register when an id, title or scope
 * changes; `run` and `enabled` are read from the latest render, so they may close over props and
 * state without memoising.
 *
 * Commands for a region (a list's keys) belong to its key scope: give them to the scope
 * (`<KeyScope name="list" commands={…}>`), so each region runs its own.
 */
export function useCommands(
  commands: readonly Command[],
  { element }: UseCommandsOptions = {},
): void {
  const keyboard = useContext(KeyboardContext);
  // a scope with no commands (a dialog's) may be drawn without the provider, as in Storybook
  if (!keyboard && commands.length > 0) throw new Error('useCommands needs a KeyboardProvider');
  const registry = keyboard?.registry;
  const latest = useRef(commands);
  useEffect(() => {
    latest.current = commands;
  });
  const signature = commands
    .map(({ id, title, scope }) => `${id}\u0000${title}\u0000${scope}`)
    .join('\n');
  useEffect(() => {
    if (!registry || latest.current.length === 0) return;
    const current = (i: number) => latest.current[i];
    return registry.register(
      latest.current.map(({ id, title, scope }, i) => ({
        id,
        title,
        scope,
        run: (ctx, args) => current(i).run(ctx, args),
        enabled: (ctx) => current(i).enabled?.(ctx) ?? true,
      })),
      element && { element: () => element.current },
    );
  }, [registry, signature, element]);
}

/** The commands registered now, for ⌘K and the shortcuts dialog. */
export function useCommandList(): readonly Command[] {
  const { registry } = useKeyboard();
  return useSyncExternalStore(registry.subscribe, registry.list);
}

/** The dispatcher's mode, pending sequence and count, for a status line or a which-key popup. */
export function useKeyboardState(): KeyboardState {
  const { dispatcher } = useKeyboard();
  return useSyncExternalStore(dispatcher.subscribe, dispatcher.getState);
}

/** The app's undo stack, for the toast's Undo button. */
export function useUndoStack(): UndoStack {
  return useKeyboard().undoStack;
}

/** The undo stack's entries, oldest first, re-rendering as they change. */
export function useUndoEntries(): readonly Undoable[] {
  const { undoStack } = useKeyboard();
  return useSyncExternalStore(undoStack.subscribe, undoStack.list);
}

/**
 * Runs a registered command by its id, as its key would (`KeyDispatcher.run`): ⌘K's "Go to" rows.
 * Returns false when it isn't registered or enabled.
 */
export function useRunCommand(): (commandId: string, args?: CommandArgs) => boolean {
  const { dispatcher } = useKeyboard();
  return useCallback((commandId, args) => dispatcher.run(commandId, args), [dispatcher]);
}

/** The active keymap. */
export function useKeymap(): Keymap {
  return useKeyboard().keymap;
}

/**
 * The keys `commandId` is bound to in the current mode, as a button shows them beside its label
 * (`C`, `S`, `⌘↵`): a lone letter in capitals, as the buttons draw keys. A menu item shows them as
 * typed (`{ as: 'menu' }`: `c`, `f`, so a letter never reads as Shift and the letter). Undefined
 * when it has none.
 */
export function useCommandShortcut(
  commandId: string,
  options: { as?: 'button' | 'menu' } = {},
): string | undefined {
  const { keymap, platform } = useKeyboard();
  const { mode } = useKeyboardState();
  const upperCaseKeys = options.as !== 'menu';
  return commandShortcut({ ...keymap, upperCaseKeys }, commandId, mode, platform);
}
