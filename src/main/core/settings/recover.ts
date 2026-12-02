import fs from 'node:fs/promises';
import path from 'node:path';
import { settingsFileSchema, type SettingsFile } from '@common/types';
import { writeFileAtomicSync } from '../local/atomic';
import { isNotFound } from '../local/utils';
import { getDefaults, isRecord, withDefaults } from './defaults';

export const SETTINGS_FILE = 'settings.json';

// What recoverSettings did to a settings.json it could not read as it was:
// - unreadable: not JSON (a truncated file, a bad hand edit); replaced with the defaults
// - not-an-object: JSON, but not an object; replaced with the defaults
// - values-reset: an object with values this version can't use (a wrong type, an option a later
//   version removed) or keys it doesn't know; those take their defaults and the rest are kept
// In each case the file as it was is kept beside it as `keptAs`.
export type SettingsRecovery =
  | { kind: 'unreadable'; keptAs: string }
  | { kind: 'not-an-object'; keptAs: string }
  | { kind: 'values-reset'; keptAs: string; invalid: string[]; unknown: number };

/**
 * Makes the DevBrain folder's settings.json one this version can open, as `settingsOf` does for a
 * workspace's manifest and recoverRegistry for workspaces.json, so a damaged file never locks the
 * user out of their workspaces. A file that is not JSON, or not an object, is replaced with the
 * defaults. In an object, every value that matches the schema is kept, field by field at any depth,
 * and every other one (a wrong type, an enum value that no longer exists, a key this version doesn't
 * know) is replaced with its default, or dropped when it has none. A value the file lacks is left
 * for SettingsService to fill in, as for a file written before a setting was added: that alone is
 * not a recovery, and leaves the file as it is.
 *
 * Before anything is changed, the file is copied beside it as `settings.json.corrupt-<time>`, and
 * the new file is written atomically. Logs each recovery by kind, never the file's contents.
 * Returns what was done, or null when there was nothing to do or no file to read. Throws other read
 * errors, and what the copy or the write throws.
 */
export async function recoverSettings(
  rootPath: string,
  log: (message: string) => void = console.warn,
): Promise<SettingsRecovery | null> {
  const filePath = path.join(rootPath, SETTINGS_FILE);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }

  const defaults = getDefaults(rootPath);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const keptAs = await replace(rootPath, defaults);
    log(`${SETTINGS_FILE} was not valid JSON; kept it as ${keptAs} and reset every setting.`);
    return { kind: 'unreadable', keptAs };
  }

  if (!isRecord(parsed)) {
    const keptAs = await replace(rootPath, defaults);
    log(`${SETTINGS_FILE} did not hold an object; kept it as ${keptAs} and reset every setting.`);
    return { kind: 'not-an-object', keptAs };
  }

  const found: Found = { invalid: [], unknown: 0 };
  const kept = keepValid(parsed, defaults, [], defaults, found);
  if (found.invalid.length === 0 && found.unknown === 0) return null;

  const keptAs = await replace(rootPath, withDefaults(kept, defaults));
  const parts = [
    found.invalid.length > 0
      ? `${found.invalid.length} invalid value(s) (${found.invalid.join(', ')})`
      : null,
    found.unknown > 0 ? `${found.unknown} unknown key(s)` : null,
  ].filter((part) => part !== null);
  log(
    `${SETTINGS_FILE} had ${parts.join(' and ')}; kept it as ${keptAs}, reset those to their ` +
      'defaults and kept every other setting.',
  );
  return { kind: 'values-reset', keptAs, ...found };
}

interface Found {
  // the dot paths of the settings whose values were invalid; paths from the schema, not the file
  invalid: string[];
  // how many keys the schema doesn't have; not named, as the user wrote them
  unknown: number;
}

// The values of `stored` that are valid where they stand in the file, at any depth; `defaults` is
// the defaults at `at`, and `root` all of them, which a value is checked within.
function keepValid(
  stored: Record<string, unknown>,
  defaults: Record<string, unknown>,
  at: string[],
  root: SettingsFile,
  found: Found,
): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const key of Object.keys(stored)) {
    if (!Object.hasOwn(defaults, key)) found.unknown += 1;
  }
  for (const [key, fallback] of Object.entries(defaults)) {
    if (!Object.hasOwn(stored, key)) continue;
    const value = stored[key];
    const keyPath = [...at, key];
    if (isRecord(fallback)) {
      if (isRecord(value)) kept[key] = keepValid(value, fallback, keyPath, root, found);
      else found.invalid.push(keyPath.join('.'));
    } else if (isValidAt(root, keyPath, value)) {
      kept[key] = value;
    } else {
      found.invalid.push(keyPath.join('.'));
    }
  }
  return kept;
}

// whether `value` is valid at `keyPath`: the defaults with it in place match the schema
function isValidAt(defaults: SettingsFile, keyPath: string[], value: unknown): boolean {
  const candidate = structuredClone(defaults) as unknown as Record<string, unknown>;
  let parent = candidate;
  for (const key of keyPath.slice(0, -1)) parent = parent[key] as Record<string, unknown>;
  parent[keyPath[keyPath.length - 1]] = value;
  return settingsFileSchema.safeParse(candidate).success;
}

// keeps a copy of settings.json beside it and writes `content` over it; returns the copy's name
async function replace(rootPath: string, content: unknown): Promise<string> {
  const keptAs = `${SETTINGS_FILE}.corrupt-${Date.now()}`;
  // a copy, so a failed write below leaves the file as it was rather than missing
  await fs.copyFile(path.join(rootPath, SETTINGS_FILE), path.join(rootPath, keptAs));
  // tabs, as electron-store writes it
  writeFileAtomicSync(path.join(rootPath, SETTINGS_FILE), JSON.stringify(content, null, '\t'));
  return keptAs;
}
