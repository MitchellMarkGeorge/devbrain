import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appSettingsSchema, settingsFileSchema, type SettingsFile } from '@common/types';

import { getSetting, setSetting } from '@main/core/settings';
import { openElectronSettingsStore } from '../../runtime/settings-store';
import { closeApp, openApp, type AppScope } from '@main/core';

// A settings.json written before a setting was added, opened by this version through the app's own
// electron-store, which fills in defaults only at the top level: the setting reads as its default,
// and the file gets it.

let tmpDir: string;
let rootPath: string;
let app: AppScope | null = null;

const open = (createIfMissing: boolean) =>
  openApp({
    settingsStore: openElectronSettingsStore,
    path: rootPath,
    createIfMissing,
  });

const settingsFile = () => path.join(rootPath, 'settings.json');
const readFile = async () => JSON.parse(await fs.readFile(settingsFile(), 'utf8'));

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-settings-'));
  rootPath = path.join(tmpDir, 'brain');
});

afterEach(async () => {
  if (app) await closeApp(app);
  app = null;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// a DevBrain folder whose settings.json is what `edit` makes of the one this version writes
async function folderWithOldFile(edit: (file: SettingsFile) => unknown): Promise<void> {
  await fs.rm(rootPath, { recursive: true, force: true });
  await closeApp(await open(true));
  await fs.writeFile(settingsFile(), JSON.stringify(edit(await readFile())));
}

// `record` without `key`
function without<T extends object, K extends keyof T>(record: T, key: K): Omit<T, K> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

describe('an old settings file', () => {
  it('opens, reading settings added since as their defaults and keeping the values it has', async () => {
    // no calendar.hideWeekends, no tasks group, no state, and a setting the user changed
    await folderWithOldFile(({ settings }) => ({
      settings: {
        ...without(settings, 'tasks'),
        calendar: { ...without(settings.calendar, 'hideWeekends'), firstDayOfWeek: 'sunday' },
      },
    }));

    app = await open(false);

    expect(getSetting(app, 'settings.calendar')).toEqual({
      defaultEventDuration: '15m',
      defaultView: 'week',
      firstDayOfWeek: 'sunday',
      hideWeekends: false,
      onlyScheduledTasks: false,
    });
    expect(getSetting(app, 'settings.tasks.showCompletedTasks')).toBe(true);
    expect(getSetting(app, 'state.lastWorkspaceId')).toBeNull();
    expect(appSettingsSchema.safeParse(getSetting(app, 'settings')).success).toBe(true);

    // and the file now has every key, so the next open reads it whole
    const written = await readFile();
    expect(settingsFileSchema.safeParse(written).success).toBe(true);
    expect(written.settings.calendar).toMatchObject({
      hideWeekends: false,
      firstDayOfWeek: 'sunday',
    });
  });

  it('keeps a value the user set for a newer setting', async () => {
    const first = await open(true);
    setSetting(first, 'settings.calendar.hideWeekends', true);
    await closeApp(first);

    app = await open(false);
    expect(getSetting(app, 'settings.calendar.hideWeekends')).toBe(true);
  });

  it('opens with a wrong value, which takes its default, keeping the rest', async () => {
    await folderWithOldFile((file) => ({
      ...file,
      settings: {
        ...file.settings,
        theme: 'purple',
        calendar: { ...file.settings.calendar, firstDayOfWeek: 'sunday' },
      },
    }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    app = await open(false);

    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(getSetting(app, 'settings.theme')).toBe('system');
    expect(getSetting(app, 'settings.calendar.firstDayOfWeek')).toBe('sunday');
    expect(settingsFileSchema.safeParse(await readFile()).success).toBe(true);
  });

  it('opens with no settings object, which gets every default', async () => {
    await folderWithOldFile((file) => without(file, 'settings'));
    app = await open(false);
    expect(appSettingsSchema.safeParse(getSetting(app, 'settings')).success).toBe(true);
  });

  it('opens after a truncated file, with the defaults', async () => {
    await folderWithOldFile((file) => file);
    const content = await fs.readFile(settingsFile(), 'utf8');
    await fs.writeFile(settingsFile(), content.slice(0, content.length / 2));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    app = await open(false);

    warn.mockRestore();
    expect(getSetting(app, 'settings.theme')).toBe('system');
    expect(settingsFileSchema.safeParse(await readFile()).success).toBe(true);
  });
});
