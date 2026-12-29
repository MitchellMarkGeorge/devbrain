import { getDefaults, isRecord } from './defaults';
import type { OpenSettingsStore, SettingsStore } from './store';

/**
 * Opens the settings file of the DevBrain folder at `rootPath` with `openStore`, and writes the
 * default of every key it lacks. For building the app's scope (DevBrain): everything else reads
 * and writes the open file through the scope.
 */
export function openSettingsFile(rootPath: string, openStore: OpenSettingsStore): SettingsStore {
  const defaults = getDefaults(rootPath);
  const store = openStore(rootPath, defaults);
  fillMissing(store, defaults);
  return store;
}

// Writes the default of every key the file lacks, at any depth, as `withDefaults` reads them.
// electron-store fills in defaults only at the top level, so a file written before a setting was
// added has its group without it (`settings.calendar` with no `hideWeekends`), and reads would
// return it missing. Filling them in when the file opens gives every new setting its default,
// with nothing to do per key. A value the file has is never replaced.
function fillMissing(store: SettingsStore, defaults: Record<string, unknown>, prefix = ''): void {
  for (const [key, value] of Object.entries(defaults)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const stored = store.get(path);
    if (stored === undefined) store.set(path, value);
    else if (isRecord(value) && isRecord(stored)) fillMissing(store, value, path);
  }
}
