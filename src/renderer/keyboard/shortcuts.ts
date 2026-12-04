import type { Platform } from '@renderer/components/lib/platform';
import type { Command } from './commands';
import { entryAppliesInMode, type Keymap } from './keymap';
import { describeKeys, keyLabels } from './keys';
import type { Scope } from './scopes';

/** A row of the shortcuts dialog: a label and its bindings, each a list of key caps. */
export interface ShortcutRow {
  label: string;
  /** one entry per binding (`[['J'], ['K']]` for "Down / up"), each one label per stroke */
  bindings: string[][];
}

export interface ShortcutSection {
  title: string;
  rows: ShortcutRow[];
}

/** the section an entry without a `group` falls in */
export const SCOPE_GROUPS: Record<Scope, string> = {
  global: 'Everywhere',
  page: 'This page',
  list: 'Lists',
  board: 'Board',
  calendar: 'Calendar',
  sheet: 'Sheet',
  dialog: 'Dialogs',
  editor: 'Editor',
};

/**
 * The shortcuts dialog's sections, from the keymap's entries in `mode`: each row is an entry's
 * `label` or its command's title, and entries sharing a label share a row. An entry that is
 * `hidden`, or has no label and whose command isn't registered, is left out. The keymap's
 * `listed` keys (the ones components handle themselves) follow, as rows of their groups.
 */
export function shortcutSections(
  keymap: Keymap,
  commands: readonly Command[],
  mode: string,
  platform: Platform,
): ShortcutSection[] {
  const titles = new Map(commands.map((command) => [command.id, command.title]));
  const sections = new Map<string, Map<string, ShortcutRow>>();
  for (const title of keymap.groups ?? []) sections.set(title, new Map());
  for (const entry of keymap.entries) {
    if (entry.hidden || !entryAppliesInMode(entry, mode)) continue;
    const label = entry.label ?? titles.get(entry.command);
    if (label === undefined) continue;
    let bindings: string[];
    try {
      bindings = keyLabels(entry.keys, platform, { upperCase: keymap.upperCaseKeys ?? false });
    } catch {
      continue;
    }
    const title = entry.group ?? SCOPE_GROUPS[entry.scope];
    const rows = sections.get(title) ?? new Map<string, ShortcutRow>();
    sections.set(title, rows);
    const row = rows.get(label) ?? { label, bindings: [] };
    rows.set(label, row);
    row.bindings.push(bindings);
  }
  for (const listed of keymap.listed ?? []) {
    let bindings: string[][];
    try {
      bindings = listed.keys.map((keys) =>
        keyLabels(keys, platform, { upperCase: keymap.upperCaseKeys ?? false }),
      );
    } catch {
      continue;
    }
    const rows = sections.get(listed.group) ?? new Map<string, ShortcutRow>();
    sections.set(listed.group, rows);
    const row = rows.get(listed.label) ?? { label: listed.label, bindings: [] };
    rows.set(listed.label, row);
    row.bindings.push(...bindings);
  }
  return [...sections]
    .map(([title, rows]) => ({ title, rows: [...rows.values()] }))
    .filter(({ rows }) => rows.length > 0);
}

/** A section of the shortcuts dialog, and whether its keys are the page's it was opened on. */
export interface PlacedSection extends ShortcutSection {
  here: boolean;
}

/**
 * The sections in the order the dialog draws them where it was opened: those of the scopes active
 * there (`scopes`, from the command that opened it: the page's list, board or calendar, the
 * editor) first, marked `here`, then the rest as the keymap has them. Everywhere's keys apply on
 * every page, so it is never marked.
 */
export function placeSections(
  sections: readonly ShortcutSection[],
  scopes: readonly Scope[],
): PlacedSection[] {
  const titles = new Set(
    scopes.filter((scope) => scope !== 'global').map((scope) => SCOPE_GROUPS[scope]),
  );
  const placed = sections.map((section) => ({ ...section, here: titles.has(section.title) }));
  return [...placed.filter(({ here }) => here), ...placed.filter(({ here }) => !here)];
}

/**
 * The keys a command is bound to in `mode`, as the shortcuts dialog draws them (`g h`, `Ctrl+K`):
 * its first visible binding, or undefined when it has none. ⌘K shows them beside its "Go to" rows.
 */
export function commandShortcut(
  keymap: Keymap,
  commandId: string,
  mode: string,
  platform: Platform,
): string | undefined {
  const entry = keymap.entries.find(
    (candidate) =>
      candidate.command === commandId && !candidate.hidden && entryAppliesInMode(candidate, mode),
  );
  if (!entry) return undefined;
  try {
    return describeKeys(entry.keys, platform, { upperCase: keymap.upperCaseKeys ?? false });
  } catch {
    return undefined;
  }
}
