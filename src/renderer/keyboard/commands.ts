import type { Platform } from '@renderer/components/lib/platform';
import type { ActiveScope, Scope } from './scopes';
import type { Undoable, UndoStack } from './undo';

/** What a command is run with: the keymap entry's `args`, and the count typed before its keys. */
export interface CommandArgs {
  /** the count prefix (`3j`), when the keymap takes counts and one was typed */
  count?: number;
  [arg: string]: unknown;
}

/** What a command can see and do beyond its own closure. */
export interface CommandContext {
  platform: Platform;
  /** the keyboard's mode: one implicit mode in the default keymap; Vim's `normal`, `insert`, … */
  mode: string;
  setMode: (mode: string) => void;
  /** the scopes active where it ran, innermost first */
  scopes: readonly Scope[];
  /**
   * whether its scope is active only ambiently: focus is in no key scope at all (on nothing, in
   * the sidebar, on a sheet's buttons), not inside the scope. A command acting on what has focus
   * (a list's focused row) does nothing then, as nothing of its own has focus
   */
  ambient: boolean;
  undoStack: UndoStack;
  /** runs another command by id, as if its keys were pressed in the same place */
  run: (commandId: string, args?: CommandArgs) => boolean;
}

export type CommandResult = void | Undoable | Promise<void | Undoable>;

/**
 * Something the app can do, independent of keys. ⌘K, the shortcuts dialog, the app menu and later
 * Vim's `:` line all read the one registry, and keymaps bind keys to commands by `id`.
 */
export interface Command {
  /** `nav.tasks`, `task.new`, `list.down` */
  id: string;
  /** shown in ⌘K and the shortcuts dialog: "Go to Tasks" */
  title: string;
  /** where it applies */
  scope: Scope;
  /** does it; an `Undoable` it returns (or resolves to) goes on the undo stack */
  run: (ctx: CommandContext, args: CommandArgs) => CommandResult;
  /** whether it can run now; a disabled command's keys fall through to outer scopes */
  enabled?: (ctx: CommandContext) => boolean;
}

/** How commands are registered. */
export interface RegisterOptions {
  /**
   * the key scope's element they belong to (`<KeyScope commands>` passes its own): they then run
   * only while that element is an active scope, and before the same ids registered without one
   */
  element?: () => Element | null;
}

interface Registration {
  command: Command;
  element?: () => Element | null;
}

function newest(
  stack: readonly Registration[],
  matches: (registration: Registration) => boolean,
): Registration | undefined {
  for (let i = stack.length - 1; i >= 0; i--) if (matches(stack[i])) return stack[i];
  return undefined;
}

/** A command chosen to run where a key was pressed, and the active scope it was bound to. */
export interface Resolved {
  command: Command;
  /** the active scope whose element it is bound to; none for a command bound to no element */
  bound?: ActiveScope;
}

/**
 * The commands registered now. Several registrations of one id stack:
 *
 * - one bound to a key scope's element (`RegisterOptions.element`) runs while that element is an
 *   active scope, the innermost such scope first: each list runs its own `list.down`, the one with
 *   focus or else the ambient one, however many lists are mounted;
 * - otherwise the newest registration bound to no element runs, until it is unregistered: a
 *   page's `page.duplicate` replaces nothing for good.
 *
 * A registration bound to an element that isn't active never runs.
 */
export class CommandRegistry {
  private readonly stacks = new Map<string, Registration[]>();
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly Command[] = [];

  /** registers commands and returns the function that unregisters them */
  register(commands: readonly Command[], options: RegisterOptions = {}): () => void {
    const registrations = commands.map((command) => ({ command, element: options.element }));
    for (const registration of registrations) {
      const stack = this.stacks.get(registration.command.id) ?? [];
      stack.push(registration);
      this.stacks.set(registration.command.id, stack);
    }
    this.changed();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      for (const registration of registrations) {
        const stack = this.stacks.get(registration.command.id);
        if (!stack) continue;
        const index = stack.lastIndexOf(registration);
        if (index !== -1) stack.splice(index, 1);
        if (stack.length === 0) this.stacks.delete(registration.command.id);
      }
      this.changed();
    };
  }

  /** the newest registration of `id`, wherever it applies (⌘K's and the dialog's listing) */
  get(id: string): Command | undefined {
    const stack = this.stacks.get(id);
    return stack?.[stack.length - 1]?.command;
  }

  /**
   * The registration of `id` that runs with `active` the active scopes' elements (innermost first,
   * from `readScopes`): the newest bound to the innermost of them, else the newest bound to none.
   */
  resolve(id: string, active: readonly ActiveScope[]): Resolved | undefined {
    const stack = this.stacks.get(id);
    if (!stack) return undefined;
    if (stack.some((registration) => registration.element)) {
      for (const scope of active) {
        const found = newest(stack, (registration) => registration.element?.() === scope.element);
        if (found) return { command: found.command, bound: scope };
      }
    }
    const unbound = newest(stack, (registration) => !registration.element);
    return unbound && { command: unbound.command };
  }

  /** the live commands, one per id; a new array after every change (for `useSyncExternalStore`) */
  list = (): readonly Command[] => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    this.snapshot = [...this.stacks.values()].map((stack) => stack[stack.length - 1].command);
    for (const listener of this.listeners) listener();
  }
}
