import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { settingsFileSchema, TaskPriority } from '@common/types';
import { recoverSettings } from '../../settings/recover';
import { getDefaults } from '../../settings/defaults';
import { openDevBrain } from '../../index';
import { WORKSPACE_OPTIONS } from '../utils';
import { openMemorySettingsStore } from '../__mocks__/memory-settings-store';

// A settings.json this version can't use as it is (a truncated file, a hand edit, a value a later
// version removed) is recovered, never a reason to refuse the DevBrain folder.

let rootPath: string;
let log: ReturnType<typeof vi.fn<(message: string) => void>>;

const settingsFile = () => path.join(rootPath, 'settings.json');
const readSettings = async () => JSON.parse(await fs.readFile(settingsFile(), 'utf8'));
const writeSettings = (content: unknown) =>
  fs.writeFile(settingsFile(), typeof content === 'string' ? content : JSON.stringify(content));
const corruptCopies = async () =>
  (await fs.readdir(rootPath)).filter((name) => name.startsWith('settings.json.corrupt-'));

// the defaults with a few values the user changed
function userSettings() {
  const file = getDefaults(rootPath);
  file.settings.theme = 'dark';
  file.settings.general.timeFormat = '24';
  file.settings.tasks.defaultPriority = TaskPriority.HIGH;
  file.settings.calendar.hideWeekends = true;
  file.state.lastWorkspaceId = 'wsp_1';
  return file;
}

beforeEach(async () => {
  rootPath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-settings-recover-'));
  log = vi.fn<(message: string) => void>();
});

afterEach(async () => {
  await fs.rm(rootPath, { recursive: true, force: true });
});

describe('recoverSettings', () => {
  it('leaves a valid file as it is', async () => {
    await writeSettings(userSettings());
    const before = await fs.readFile(settingsFile(), 'utf8');

    expect(await recoverSettings(rootPath, log)).toBeNull();

    expect(await fs.readFile(settingsFile(), 'utf8')).toBe(before);
    expect(await corruptCopies()).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });

  it('leaves a file missing settings added since as it is, for openSettingsFile to fill in', async () => {
    const file = userSettings();
    const calendar: Partial<typeof file.settings.calendar> = { ...file.settings.calendar };
    delete calendar.hideWeekends;
    await writeSettings({ settings: { ...file.settings, calendar } });

    expect(await recoverSettings(rootPath, log)).toBeNull();
    expect(await corruptCopies()).toEqual([]);
  });

  it('does nothing when there is no file', async () => {
    expect(await recoverSettings(rootPath, log)).toBeNull();
    expect(await fs.readdir(rootPath)).toEqual([]);
  });

  it('replaces truncated JSON with the defaults, keeping the file beside it', async () => {
    const truncated = JSON.stringify(userSettings()).slice(0, 40);
    await writeSettings(truncated);

    const recovery = await recoverSettings(rootPath, log);

    expect(recovery).toEqual({ kind: 'unreadable', keptAs: expect.any(String) });
    expect(await readSettings()).toEqual(getDefaults(rootPath));
    expect(await corruptCopies()).toEqual([recovery!.keptAs]);
    expect(await fs.readFile(path.join(rootPath, recovery!.keptAs), 'utf8')).toBe(truncated);
  });

  it.each([
    ['an array', []],
    ['a string', 'dark'],
    ['null', null],
  ])('replaces a file holding %s with the defaults', async (_, content) => {
    await writeSettings(JSON.stringify(content));

    const recovery = await recoverSettings(rootPath, log);

    expect(recovery).toMatchObject({ kind: 'not-an-object' });
    expect(await readSettings()).toEqual(getDefaults(rootPath));
    expect(await corruptCopies()).toHaveLength(1);
  });

  it('resets a wrong-typed value to its default, keeping every other value', async () => {
    const file = userSettings();
    await writeSettings({
      ...file,
      settings: { ...file.settings, general: { ...file.settings.general, openToLastPage: 'yes' } },
    });

    const recovery = await recoverSettings(rootPath, log);

    expect(recovery).toEqual({
      kind: 'values-reset',
      keptAs: expect.any(String),
      invalid: ['settings.general.openToLastPage'],
    });
    // openToLastPage is true by default
    expect(await readSettings()).toEqual(userSettings());
    expect(await corruptCopies()).toEqual([recovery!.keptAs]);
  });

  it('resets an enum value that no longer exists, keeping every other value', async () => {
    const file = userSettings();
    await writeSettings({
      ...file,
      settings: {
        ...file.settings,
        tasks: { ...file.settings.tasks, defaultView: 'timeline' },
        calendar: { ...file.settings.calendar, defaultView: 'year' },
      },
    });

    const recovery = await recoverSettings(rootPath, log);

    expect(recovery).toMatchObject({
      kind: 'values-reset',
      invalid: ['settings.tasks.defaultView', 'settings.calendar.defaultView'],
    });
    const written = await readSettings();
    expect(written).toEqual({
      ...file,
      settings: {
        ...file.settings,
        tasks: { ...file.settings.tasks, defaultView: 'list' },
        calendar: { ...file.settings.calendar, defaultView: 'week' },
      },
    });
    expect(settingsFileSchema.safeParse(written).success).toBe(true);
  });

  it('leaves a file whose only extra is an unknown key, at the top or nested, as it is', async () => {
    // a later version's settings, opened by this one; going back to that version keeps them
    const file = userSettings();
    const withNewer = {
      ...file,
      telemetry: true,
      settings: { ...file.settings, general: { ...file.settings.general, fontSize: 14 } },
    };
    await writeSettings(withNewer);

    expect(await recoverSettings(rootPath, log)).toBeNull();
    expect(await readSettings()).toEqual(withNewer);
    expect(await corruptCopies()).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });

  it('keeps unknown keys when it resets an invalid value', async () => {
    const file = userSettings();
    await writeSettings({
      ...file,
      telemetry: true,
      settings: {
        ...file.settings,
        theme: 'my-own-purple',
        general: { ...file.settings.general, fontSize: 14 },
      },
    });

    const recovery = await recoverSettings(rootPath, log);

    expect(recovery).toMatchObject({ kind: 'values-reset', invalid: ['settings.theme'] });
    expect(await readSettings()).toEqual({
      ...file,
      telemetry: true,
      settings: {
        ...file.settings,
        theme: getDefaults(rootPath).settings.theme,
        general: { ...file.settings.general, fontSize: 14 },
      },
    });
  });

  it('resets a whole group that is not an object, keeping the other groups', async () => {
    const file = userSettings();
    await writeSettings({ ...file, settings: { ...file.settings, calendar: 'week' } });

    const recovery = await recoverSettings(rootPath, log);

    expect(recovery).toMatchObject({ invalid: ['settings.calendar'] });
    const defaults = getDefaults(rootPath);
    expect(await readSettings()).toEqual({
      ...file,
      settings: { ...file.settings, calendar: defaults.settings.calendar },
    });
  });

  it('logs the kind of recovery and the setting paths, never the values', async () => {
    const file = userSettings();
    await writeSettings({
      ...file,
      secretNote: 'private-key-name',
      settings: { ...file.settings, theme: 'my-own-purple' },
    });

    await recoverSettings(rootPath, log);

    expect(log).toHaveBeenCalledOnce();
    const [message] = log.mock.calls[0];
    expect(message).toContain('settings.theme');
    expect(message).not.toContain('my-own-purple');
    expect(message).not.toContain('secretNote');
    expect(message).not.toContain('private-key-name');

    log.mockClear();
    await writeSettings('{"settings": {"theme": "my-own-purple"');
    await recoverSettings(rootPath, log);
    expect(log.mock.calls[0][0]).toContain('not valid JSON');
    expect(log.mock.calls[0][0]).not.toContain('my-own-purple');
  });
});

describe('DevBrain.open with a damaged settings.json', () => {
  it('opens the folder, with the settings it could keep', async () => {
    await fs.writeFile(path.join(rootPath, 'workspaces.json'), '{}');
    const file = userSettings();
    await writeSettings({ ...file, settings: { ...file.settings, theme: 'purple' } });
    const warn = vi.fn();

    const devBrain = await openDevBrain({
      settingsStore: openMemorySettingsStore,
      path: rootPath,
      workspace: WORKSPACE_OPTIONS,
      logger: { info: vi.fn(), warn, error: vi.fn() },
    });

    expect(warn).toHaveBeenCalledOnce();
    expect((await readSettings()).settings).toEqual({ ...file.settings, theme: 'system' });
    await devBrain.close();
  });

  it('opens the folder when settings.json is not JSON', async () => {
    await fs.writeFile(path.join(rootPath, 'workspaces.json'), '{}');
    await writeSettings('{"settings": ');

    const devBrain = await openDevBrain({
      settingsStore: openMemorySettingsStore,
      path: rootPath,
      workspace: WORKSPACE_OPTIONS,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    expect(await readSettings()).toEqual(getDefaults(rootPath));
    await devBrain.close();
  });
});
