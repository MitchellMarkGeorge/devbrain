import type { Platform } from '@renderer/components/lib/platform';
import type {
  Command,
  CommandArgs,
  CommandContext,
  CommandRegistry,
  CommandResult,
  Resolved,
} from './commands';
import { entryAppliesInMode, keymapModes, type Keymap, type KeymapEntry } from './keymap';
import { parseKeys, strokeFromEvent, type Stroke } from './keys';
import { readScopes, type ActiveScopes } from './scopes';
import { isUndoable, type UndoStack } from './undo';

export const DEFAULT_SEQUENCE_TIMEOUT = 1000;

/** What the dispatcher is in the middle of, for a status line or a which-key popup. */
export interface KeyboardState {
  mode: string;
  /** the strokes of a sequence typed so far (`['g']` after `g`) */
  pending: readonly Stroke[];
  /** the count typed so far, when the keymap takes counts */
  count: number | undefined;
}

/** Where a key was typed: not in a typing target, in a form field, or in `contenteditable`. */
type TypingTarget = 'none' | 'input' | 'editor';

interface CompiledEntry {
  entry: KeymapEntry;
  strokes: Stroke[];
}

type Decision =
  | { kind: 'none' }
  | { kind: 'exact'; entry: CompiledEntry }
  | { kind: 'prefix'; fallback: CompiledEntry | undefined };

export interface KeyDispatcherOptions {
  keymap: Keymap;
  registry: CommandRegistry;
  undoStack: UndoStack;
  platform: Platform;
  /** the document scopes are read from; the global one by default */
  document?: Document;
  /** a command that threw or rejected; `console.error` by default */
  onError?: (error: unknown, command: Command) => void;
}

// input types that don't take text: keys pressed on them are not typing
const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

// An open menu or a select's list takes letters itself, to jump to the item they start ("n" for
// Notes): a key pressed in one is typed into it, as into an input. They are drawn outside the page
// (a portal), so no scope around them says so.
const TYPEAHEAD_POPUPS = '[role="menu"], [role="menubar"], [role="listbox"]';

function typingTarget(target: Element | null): TypingTarget {
  if (!target) return 'none';
  if (target.closest('[contenteditable]:not([contenteditable="false"])')) return 'editor';
  if (target.closest(TYPEAHEAD_POPUPS)) return 'input';
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return 'input';
  if (tag === 'INPUT') {
    const type = (target.getAttribute('type') ?? 'text').toLowerCase();
    return NON_TEXT_INPUTS.has(type) ? 'none' : 'input';
  }
  return 'none';
}

function allowedIn(entry: KeymapEntry, typing: TypingTarget, composing: boolean): boolean {
  if (composing) return entry.allowInTyping === true;
  if (typing === 'input') return entry.allowInTyping === true;
  if (typing === 'editor') return entry.allowInEditor === true;
  return true;
}

function startsWith(strokes: readonly Stroke[], prefix: readonly Stroke[]): boolean {
  return prefix.every((stroke, i) => strokes[i] === stroke);
}

function isPromise(value: unknown): value is Promise<unknown> {
  return typeof (value as Promise<unknown> | undefined)?.then === 'function';
}

/**
 * The one `keydown` listener (on the window, in the capture phase) that turns keys into commands.
 * It knows nothing of React: `KeyboardProvider` builds one and attaches it.
 *
 * For each key it:
 * 1. skips lone modifiers, and handles a held key's repeats apart (`handleRepeat`): only a
 *    binding marked `repeat` runs again;
 * 2. reads a count prefix when the keymap takes counts (`3`, `12`), outside typing targets;
 * 3. appends the stroke to the pending sequence;
 * 4. walks the active scopes from the innermost out, taking the first scope with a binding that
 *    is in the current mode, allowed where the key was typed, and whose command is registered and
 *    enabled: a binding these strokes start waits for the next stroke (or the timeout, after
 *    which a binding they complete in that scope runs), and one they complete runs. Of a
 *    command's registrations, the one bound to the innermost active scope's element runs, else
 *    the newest bound to none (`CommandRegistry.resolve`);
 * 5. with no such binding, drops the sequence and lets the key through.
 *
 * A key it uses has its default prevented and stops propagating.
 */
export class KeyDispatcher {
  private keymap: Keymap;
  private platform: Platform;
  private compiled: CompiledEntry[] = [];
  private state: KeyboardState;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly registry: CommandRegistry;
  private readonly undoStack: UndoStack;
  private readonly doc: Document;
  private onError!: (error: unknown, command: Command) => void;

  constructor(options: KeyDispatcherOptions) {
    this.keymap = options.keymap;
    this.platform = options.platform;
    this.registry = options.registry;
    this.undoStack = options.undoStack;
    this.doc = options.document ?? document;
    this.setOnError(options.onError);
    this.state = { mode: keymapModes(this.keymap)[0], pending: [], count: undefined };
    this.compile();
  }

  // ---------- configuration ----------

  /** swaps the keymap (the default one for Vim's); a mode the new one lacks becomes its first */
  setKeymap(keymap: Keymap): void {
    if (keymap === this.keymap) return;
    this.keymap = keymap;
    this.compile();
    const modes = keymapModes(keymap);
    this.clearSequence();
    this.setState({ mode: modes.includes(this.state.mode) ? this.state.mode : modes[0] });
  }

  setPlatform(platform: Platform): void {
    if (platform === this.platform) return;
    this.platform = platform;
    this.compile();
  }

  /** where a command that threw or rejected is reported; `console.error` when `undefined` */
  setOnError(onError: ((error: unknown, command: Command) => void) | undefined): void {
    this.onError =
      onError ?? ((error, command) => console.error(`Command ${command.id} failed:`, error));
  }

  /** listens on `target`'s `keydown` in the capture phase; returns the function that stops */
  attach(target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
    target.addEventListener('keydown', this.handleKeyDown, true);
    return () => {
      target.removeEventListener('keydown', this.handleKeyDown, true);
      this.clearSequence();
    };
  }

  // ---------- state ----------

  getState = (): KeyboardState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  setMode = (mode: string): void => {
    this.clearSequence();
    if (mode !== this.state.mode) this.setState({ mode });
  };

  // ---------- running commands ----------

  /**
   * Runs a command by id where focus is now, as ⌘K, the app menu and the `:` line do. Returns
   * whether it ran: `false` when it isn't registered or isn't enabled.
   */
  run = (commandId: string, args: CommandArgs = {}): boolean => {
    return this.execute(commandId, args, readScopes(this.doc.activeElement, this.doc));
  };

  // ---------- keys ----------

  handleKeyDown = (event: KeyboardEvent): void => {
    const stroke = strokeFromEvent(event);
    if (stroke === null) return;
    const target = this.targetOf(event);
    const typing = typingTarget(target);
    // the first key an IME takes can come before `isComposing` is set, but Chromium sends it as
    // `key: 'Process'`, which isn't a stroke (`strokeFromEvent`)
    const composing = event.isComposing;
    const where = readScopes(target, this.doc);

    if (event.repeat) {
      this.handleRepeat(event, stroke, where, typing, composing);
      return;
    }

    if (this.readsCount(stroke, typing, composing)) {
      this.stopTimer();
      this.setState({ count: (this.state.count ?? 0) * 10 + Number(stroke) });
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    const sequence = [...this.state.pending, stroke];
    const decision = this.decide(sequence, where, typing, composing);

    if (decision.kind === 'none') {
      const wasPending = this.state.pending.length > 0 || this.state.count !== undefined;
      this.clearSequence();
      // the key ended a sequence or count that matched nothing: it was meant for the keymap.
      // Not one typed into a field focused since the sequence began ("g", then a click in a
      // title): that key is the field's first character, and was swallowed
      if (wasPending && typing === 'none') {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (decision.kind === 'prefix') {
      this.stopTimer();
      this.setState({ pending: sequence });
      const fallback = decision.fallback;
      this.timer = setTimeout(() => {
        const count = this.state.count;
        this.clearSequence();
        if (fallback) this.runEntry(fallback.entry, count, where);
      }, this.keymap.sequenceTimeout ?? DEFAULT_SEQUENCE_TIMEOUT);
      return;
    }

    const count = this.state.count;
    this.clearSequence();
    this.runEntry(decision.entry.entry, count, where);
  };

  /**
   * A held key's repeat: it runs a binding that takes repeats (`KeymapEntry.repeat`) alone, as a
   * single stroke, and changes no pending sequence or count. A repeat of a key the keymap binds
   * here is swallowed, so a held ⌘⌫ or `x` acts once and the browser doesn't act on it either; one
   * it doesn't bind goes on to the page.
   */
  private handleRepeat(
    event: KeyboardEvent,
    stroke: Stroke,
    where: ActiveScopes,
    typing: TypingTarget,
    composing: boolean,
  ): void {
    const idle = this.state.pending.length === 0 && this.state.count === undefined;
    const decision = this.decide(
      idle ? [stroke] : [...this.state.pending, stroke],
      where,
      typing,
      composing,
    );
    if (decision.kind === 'none' && idle) return;
    event.preventDefault();
    event.stopPropagation();
    if (idle && decision.kind === 'exact' && decision.entry.entry.repeat) {
      this.runEntry(decision.entry.entry, undefined, where);
    }
  }

  private readsCount(stroke: Stroke, typing: TypingTarget, composing: boolean): boolean {
    if (!this.keymap.counts || typing !== 'none' || composing) return false;
    if (this.state.pending.length > 0 || !/^[0-9]$/.test(stroke)) return false;
    // a leading 0 is a key of its own (Vim's "start of line"); after a digit it's a digit
    return stroke !== '0' || this.state.count !== undefined;
  }

  private decide(
    sequence: readonly Stroke[],
    where: ActiveScopes,
    typing: TypingTarget,
    composing: boolean,
  ): Decision {
    for (const scope of where.scopes) {
      let exact: CompiledEntry | undefined;
      let prefix = false;
      for (const compiled of this.compiled) {
        const { entry, strokes } = compiled;
        if (entry.scope !== scope || !entryAppliesInMode(entry, this.state.mode)) continue;
        if (strokes.length < sequence.length || !startsWith(strokes, sequence)) continue;
        if (!allowedIn(entry, typing, composing) || !this.available(entry.command, where)) continue;
        if (strokes.length === sequence.length) exact ??= compiled;
        else prefix = true;
      }
      if (prefix) return { kind: 'prefix', fallback: exact };
      if (exact) return { kind: 'exact', entry: exact };
    }
    return { kind: 'none' };
  }

  /** the registration of `commandId` that runs here, and the context it runs with */
  private lookup(
    commandId: string,
    where: ActiveScopes,
  ): { command: Command; ctx: CommandContext } | undefined {
    const resolved = this.registry.resolve(commandId, where.elements);
    return resolved && { command: resolved.command, ctx: this.context(where, resolved) };
  }

  private available(commandId: string, where: ActiveScopes): boolean {
    const found = this.lookup(commandId, where);
    return found !== undefined && this.enabled(found.command, found.ctx);
  }

  private enabled(command: Command, ctx: CommandContext): boolean {
    try {
      return command.enabled?.(ctx) ?? true;
    } catch (error) {
      this.onError(error, command);
      return false;
    }
  }

  private runEntry(entry: KeymapEntry, count: number | undefined, where: ActiveScopes): void {
    const args: CommandArgs = { ...entry.args };
    if (count !== undefined) args.count = count;
    this.execute(entry.command, args, where);
  }

  private execute(commandId: string, args: CommandArgs, where: ActiveScopes): boolean {
    const found = this.lookup(commandId, where);
    if (!found || !this.enabled(found.command, found.ctx)) return false;
    const { command, ctx } = found;
    let result: CommandResult;
    try {
      result = command.run(ctx, args);
    } catch (error) {
      this.onError(error, command);
      return true;
    }
    if (isPromise(result)) {
      result.then(
        (value) => {
          if (isUndoable(value)) this.undoStack.push(value);
        },
        (error: unknown) => this.onError(error, command),
      );
    } else if (isUndoable(result)) {
      this.undoStack.push(result);
    }
    return true;
  }

  private context(where: ActiveScopes, resolved: Resolved): CommandContext {
    // a bound command's scope is its element; another's is the innermost active one of its name
    const scope =
      resolved.bound ?? where.elements.find(({ scope }) => scope === resolved.command.scope);
    return {
      platform: this.platform,
      mode: this.state.mode,
      setMode: this.setMode,
      scopes: where.scopes,
      ambient: scope?.ambient ?? false,
      undoStack: this.undoStack,
      run: (commandId, args = {}) => this.execute(commandId, args, where),
    };
  }

  // ---------- helpers ----------

  private compile(): void {
    const compiled: CompiledEntry[] = [];
    for (const entry of this.keymap.entries) {
      try {
        compiled.push({ entry, strokes: parseKeys(entry.keys, this.platform) });
      } catch (error) {
        console.error(`Keymap ${this.keymap.id}: skipping "${entry.keys}":`, error);
      }
    }
    this.compiled = compiled;
  }

  private targetOf(event: KeyboardEvent): Element | null {
    const target = event.target;
    if (target && typeof (target as Element).closest === 'function') return target as Element;
    return this.doc.activeElement;
  }

  private stopTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private clearSequence(): void {
    this.stopTimer();
    if (this.state.pending.length > 0 || this.state.count !== undefined) {
      this.setState({ pending: [], count: undefined });
    }
  }

  private setState(change: Partial<KeyboardState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}
