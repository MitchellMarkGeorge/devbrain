import { describe, it, expect, vi } from 'vitest';
import { getDefaults } from '../../settings/defaults';
import { getSetting, openSettingsFile, resetSettings, setSetting } from '../../settings';
import type { OpenSettingsStore } from '../../settings';
import { openMemorySettingsStore } from '../__mocks__/memory-settings-store';
import { testAppScope } from '../utils';

describe('settings', () => {
  it('returns a default setting value', () => {
    // the theme follows the system by default
    expect(getSetting(testAppScope(), 'settings.theme')).toBe('system');
  });

  it('returns a nested default value', () => {
    expect(getSetting(testAppScope(), 'settings.general.timeFormat')).toBe('12');
  });

  it('writes a setting', () => {
    const app = testAppScope();
    setSetting(app, 'settings.general.timeFormat', '24');
    expect(getSetting(app, 'settings.general.timeFormat')).toBe('24');
  });

  it("keeps each scope's settings apart", () => {
    const a = testAppScope();
    const b = testAppScope();
    setSetting(a, 'settings.general.timeFormat', '24');
    expect(getSetting(b, 'settings.general.timeFormat')).toBe('12');
  });

  it('resets every setting to its default, keeping the app state', () => {
    const app = testAppScope();
    const defaults = structuredClone(getSetting(app, 'settings'));
    setSetting(app, 'settings.general.timeFormat', '24');
    setSetting(app, 'state.lastWorkspaceId', 'wsp_1');
    const changes: unknown[] = [];
    app.changes.add((change) => changes.push(change));

    resetSettings(app);

    expect(getSetting(app, 'settings')).toEqual(defaults);
    expect(getSetting(app, 'state.lastWorkspaceId')).toBe('wsp_1');
    expect(changes).toEqual([{ area: 'settings', type: 'updated', settings: defaults }]);
  });

  describe('changes', () => {
    it('sends every setting after a write under settings', () => {
      const app = testAppScope();
      const changes: unknown[] = [];
      app.changes.add((change) => changes.push(change));
      setSetting(app, 'settings.theme', 'light');
      expect(changes).toEqual([
        {
          area: 'settings',
          type: 'updated',
          settings: expect.objectContaining({ theme: 'light' }),
        },
      ]);
    });

    it('sends nothing for a write to the app state', () => {
      const app = testAppScope();
      const listener = vi.fn();
      app.changes.add(listener);
      setSetting(app, 'state.lastWorkspaceId', 'wsp_1');
      expect(listener).not.toHaveBeenCalled();
    });
  });

  it('fills in what the file lacks when it opens, at any depth, keeping what it has', () => {
    // a file from before calendar.hideWeekends
    const defaults = getDefaults('/fake/path');
    const { hideWeekends, ...calendar } = defaults.settings.calendar;
    const older = {
      ...defaults,
      settings: { ...defaults.settings, calendar: { ...calendar, firstDayOfWeek: 'sunday' } },
    };
    const openOlder: OpenSettingsStore = (rootPath) =>
      openMemorySettingsStore(rootPath, older as unknown as typeof defaults);

    const file = openSettingsFile('/fake/path', openOlder);

    expect(file.get('settings.calendar.hideWeekends')).toBe(hideWeekends);
    expect(file.get('settings.calendar.firstDayOfWeek')).toBe('sunday');
  });
});
