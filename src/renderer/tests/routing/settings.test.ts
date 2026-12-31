import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import type { TaskImportSummary } from '@common/types';
import { trpc, queryClient } from '@renderer/ipc';
import type { Platform } from '@renderer/components/lib/platform';
import { FakeMain, workspace } from './fake-main';
import { byText, click, eventually, startApp, stopApps } from './harness';

// The settings: a page per section, listed in the settings' own sidebar (the open workspace's
// sections apart from every workspace's) with Back to app; older ?tab links; each control writing
// its one setting through settings.set at once; the workspace's name and colour, Delete workspace
// (typed, then onboarding), Reset settings, and Import with its summary.

const WORK = 'wsp_work' as WorkspaceId;

afterEach(() => stopApps());

function settingsPage(path = '/settings/general', platform?: Platform) {
  const main = new FakeMain([workspace(WORK, 'Work'), workspace('wsp_home', 'Home')], WORK);
  main.routes.set('settings.set', (args) => {
    const keys = (args.path as string).split('.').slice(1);
    const settings = {
      theme: 'system',
      general: main.settings,
      tasks: main.taskSettings,
      calendar: main.calendarSettings,
      reminders: main.reminderSettings,
    } as Record<string, unknown>;
    let node = settings;
    for (const key of keys.slice(0, -1)) node = node[key] as Record<string, unknown>;
    node[keys[keys.length - 1]] = args.value;
    return [{ ...settings, devBrainPath: '/brain' }, ['settings']];
  });
  const app = startApp(main, { url: `/app/${WORK}${path}`, platform });
  return { main, app };
}

const setCalls = (main: FakeMain) => main.callsTo('settings.set').map((call) => call.input);
const control = (label: string) =>
  document.querySelector<HTMLElement>(`[aria-label="${label}"]`) ?? undefined;

const settingsNav = () => document.querySelector<HTMLElement>('nav[aria-label="Settings"]')!;

describe('the settings', () => {
  it('show a section a page, and another from their sidebar', async () => {
    const { app } = settingsPage();
    await eventually(() => expect(control('Workspace name')).toBeDefined());
    expect(app.text()).toContain('Delete workspace');
    // the preferences are every workspace's, on a page of their own
    expect(app.text()).not.toContain('Appearance');
    click(byText(settingsNav(), 'a', 'Calendar'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/calendar`));
    await eventually(() => expect(app.text()).toContain('Hide weekends'));
  });

  it("list the open workspace's sections apart from every workspace's, in place of the app's sidebar", async () => {
    settingsPage();
    await eventually(() => expect(settingsNav()).not.toBeNull());
    const groups = [...settingsNav().querySelectorAll('[role="group"]')]
      .map((group) => group.getAttribute('aria-label'))
      .filter((label) => label === 'Current workspace' || label === 'All workspaces');
    expect(groups).toEqual(['Current workspace', 'All workspaces']);
    const links = [...settingsNav().querySelectorAll('a')].map((a) => a.textContent);
    expect(links).toEqual([
      'General',
      'Integrations',
      'Import & export',
      'General',
      'Tasks',
      'Calendar',
      'Data & storage',
    ]);
    expect(document.querySelector('nav[aria-label="Main"]')).toBeNull();
  });

  it("open General at /settings, and an older link's ?tab at its section", async () => {
    const { app } = settingsPage('/settings');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/general`));
    stopApps();
    const older = settingsPage('/settings?tab=data_storage');
    await eventually(() => expect(older.app.path()).toBe(`/app/${WORK}/settings/data-storage`));
    stopApps();
    const bad = settingsPage('/settings?tab=everything');
    await eventually(() => expect(bad.app.path()).toBe(`/app/${WORK}/settings/general`));
  });

  it('send an older Integrations link to its section', async () => {
    const { app } = settingsPage('/integrations');
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/integrations`));
  });

  it('draw their sidebar at once beside a section still loading, which shows its own loading state', async () => {
    const { main, app } = settingsPage('/tasks');
    await eventually(() => expect(document.querySelector('nav[aria-label="Main"]')).not.toBeNull());
    const release = main.hold('integrations.list');
    const navigation = app.router.navigate({
      to: '/app/$workspaceId/settings/integrations',
      params: { workspaceId: WORK },
    });
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="integrations-loading"]')).not.toBeNull(),
    );
    // the settings' sidebar, not the app's with the last page still marked
    expect(settingsNav()).not.toBeNull();
    expect(document.querySelector('nav[aria-label="Main"]')).toBeNull();
    // the section's own frame: its title and every integration's name, before anything is read
    expect(app.text()).toContain('Linear');
    release();
    await navigation;
    await eventually(() =>
      expect(app.container.querySelector('[data-testid="integrations-loading"]')).toBeNull(),
    );
  });

  it('go Back to app, to the page they were opened from', async () => {
    const { app } = settingsPage('/tasks');
    // the sidebar footer's Settings icon, named by its label
    const settingsLink = () => app.container.querySelector<HTMLElement>('a[aria-label="Settings"]');
    await eventually(() => expect(settingsLink()).toBeTruthy());
    click(settingsLink()!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/general`));
    await eventually(() => expect(settingsNav()).not.toBeNull());
    click(byText(settingsNav(), 'a', 'Tasks')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/settings/tasks`));
    click(byText(settingsNav(), 'button', 'Back to app')!);
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
    await eventually(() => expect(document.querySelector('nav[aria-label="Main"]')).not.toBeNull());
  });

  it('writes one setting at a time, showing it at once', async () => {
    const { main } = settingsPage('/settings/calendar');
    await eventually(() => expect(control('Hide weekends')).toBeDefined());
    const hold = main.hold('settings.set');
    click(control('Hide weekends')!);
    // optimistic: the switch shows the new value before main has answered
    await eventually(() =>
      expect(queryClient.getQueryData(trpc.settings.get.queryKey())?.calendar.hideWeekends).toBe(
        true,
      ),
    );
    await eventually(() =>
      expect(control('Hide weekends')!.hasAttribute('data-checked')).toBe(true),
    );
    hold();
    await eventually(() =>
      expect(setCalls(main)).toEqual([{ path: 'settings.calendar.hideWeekends', value: true }]),
    );
    expect(main.calendarSettings.hideWeekends).toBe(true);
  });

  it('turn reminders off on the Calendar page', async () => {
    const { main } = settingsPage('/settings/calendar');
    await eventually(() => expect(control('Remind me')).toBeDefined());
    expect(control('Remind me')!.hasAttribute('data-checked')).toBe(true);
    expect(control('First reminder')).toBeDefined();
    click(control('Remind me')!);
    await eventually(() =>
      expect(setCalls(main)).toEqual([{ path: 'settings.reminders.enabled', value: false }]),
    );
    expect(main.reminderSettings.enabled).toBe(false);
    await eventually(() => expect(control('Remind me')!.hasAttribute('data-checked')).toBe(false));
  });

  it('sends a test notification from the Calendar page, and says what became of it', async () => {
    const { main } = settingsPage('/settings/calendar');
    main.notificationTestResult = 'unsupported';
    await eventually(() => expect(byText(document.body, 'button', 'Send test')).toBeTruthy());
    expect(document.body.textContent).toContain(
      "Check that your computer shows DevBrain's reminders.",
    );
    click(byText(document.body, 'button', 'Send test'));
    await eventually(() =>
      expect(document.body.textContent).toContain("This computer can't show notifications"),
    );
    expect(main.callsTo('notifications.sendTest')).toHaveLength(1);
    click(byText(document.body, 'button', 'Open'));
    await eventually(() => expect(main.callsTo('notifications.openSettings')).toHaveLength(1));
  });

  it('sets the confirmations and the time format in Preferences', async () => {
    const { main } = settingsPage('/settings/preferences');
    await eventually(() => expect(control('Ask before deleting forever')).toBeDefined());
    click(control('Ask before deleting forever')!);
    click(byText(control('Time format')!, 'button', '24 hour'));
    await eventually(() =>
      expect(setCalls(main)).toEqual([
        { path: 'settings.general.confirmBeforeDeleting', value: false },
        { path: 'settings.general.timeFormat', value: '24' },
      ]),
    );
  });

  it('offers None as the default due date in Tasks', async () => {
    const { main } = settingsPage('/settings/tasks');
    await eventually(() => expect(control('Default due date')).toBeDefined());
    const option = (label: string) => byText(document.body, '[role="option"]', label);
    click(control('Default due date')!);
    await eventually(() => expect(option('None')).not.toBeNull());
    click(option('None'));
    await eventually(() =>
      expect(setCalls(main)).toEqual([{ path: 'settings.tasks.defaultDueDate', value: 'none' }]),
    );
    await eventually(() => expect(control('Default due date')!.textContent).toContain('None'));
  });

  it('chooses what a new subtask takes from its parent in Tasks', async () => {
    const { main } = settingsPage('/settings/tasks');
    await eventually(() => expect(control("Subtasks take their parent's project")).toBeDefined());
    // each is on until it is turned off
    for (const what of ['project', 'link', 'due date']) {
      expect(control(`Subtasks take their parent's ${what}`)!.hasAttribute('data-checked')).toBe(
        true,
      );
    }
    click(control("Subtasks take their parent's project")!);
    click(control("Subtasks take their parent's link")!);
    await eventually(() =>
      expect(setCalls(main)).toEqual([
        { path: 'settings.tasks.subtaskInheritanceRules.project', value: false },
        { path: 'settings.tasks.subtaskInheritanceRules.link', value: false },
      ]),
    );
    expect(main.taskSettings.subtaskInheritanceRules).toEqual({
      project: false,
      link: false,
      dueDate: true,
    });
  });

  it('renames the workspace when the name field is left', async () => {
    const { main } = settingsPage();
    main.routes.set('workspaces.update', (args) => {
      const found = main.workspaces.find((w) => w.id === args.id)!;
      Object.assign(found, args);
      return [found, ['workspace']];
    });
    await eventually(() => expect(control('Workspace name')).toBeDefined());
    const input = control('Workspace name') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    input.focus();
    setValue.call(input, 'Day job');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
    await eventually(() => expect(main.callsTo('workspaces.update')).toHaveLength(1));
    expect(main.callsTo('workspaces.update')[0].input).toEqual({ id: WORK, name: 'Day job' });
  });

  it('gives up a name being typed on Escape, saving nothing', async () => {
    const { main } = settingsPage();
    await eventually(() => expect(control('Workspace name')).toBeDefined());
    const input = control('Workspace name') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    input.focus();
    setValue.call(input, 'Day job');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await eventually(() => expect(input.value).toBe('Work'));
    expect(document.activeElement).not.toBe(input);
    expect(main.callsTo('workspaces.update')).toEqual([]);
  });

  it('deletes the workspace once its name is typed, then goes to onboarding', async () => {
    const { main, app } = settingsPage();
    await eventually(() => expect(app.text()).toContain('Delete workspace'));
    click(byText(app.container, 'button', 'Delete workspace'));
    const dialog = () => document.querySelector('[role="alertdialog"]')!;
    await eventually(() => expect(dialog().textContent).toContain('Type "Work" to confirm'));
    const action = byText(dialog(), 'button', 'Delete workspace')!;
    expect(action.hasAttribute('disabled') || action.hasAttribute('data-disabled')).toBe(true);
    const input = dialog().querySelector('input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, 'Work');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await eventually(() => expect(action.hasAttribute('data-disabled')).toBe(false));
    click(action);
    await eventually(() => expect(main.callsTo('workspaces.delete')).toHaveLength(1));
    await eventually(() => expect(app.path()).toMatch(/^\/onboarding/));
    expect(main.workspaces.map((w) => w.id)).toEqual(['wsp_home']);
  });

  it('resets the settings after asking, from Data & storage', async () => {
    const { main, app } = settingsPage('/settings/data-storage');
    main.routes.set('settings.reset', () => [
      {
        theme: 'system',
        devBrainPath: '/brain',
        general: main.settings,
        tasks: main.taskSettings,
        calendar: main.calendarSettings,
      },
      ['settings'],
    ]);
    await eventually(() => expect(app.text()).toContain('Reset settings'));
    click(byText(app.container, 'button', 'Reset settings'));
    await eventually(() => expect(document.body.textContent).toContain('Reset settings?'));
    click(byText(document.querySelector('[role="alertdialog"]')!, 'button', 'Reset settings'));
    await eventually(() => expect(main.callsTo('settings.reset')).toHaveLength(1));
    await eventually(() => expect(document.body.textContent).toContain('Settings reset'));
  });

  it('shows the data folder in Data & storage', async () => {
    const { app } = settingsPage('/settings/data-storage');
    await eventually(() => expect(app.text()).toContain('Data folder'));
    expect(app.text()).toContain('/brain');
    expect(byText(app.container, 'button', 'Show in Finder')).not.toBeNull();
  });

  it('names the file manager for the platform', async () => {
    const { app } = settingsPage('/settings/data-storage', 'windows');
    await eventually(() => expect(app.text()).toContain('Data folder'));
    expect(byText(app.container, 'button', 'Show in Explorer')).not.toBeNull();
    expect(app.text()).not.toContain('Finder');
  });

  it('offers Launch at login on macOS and Windows, not on Linux, where it does nothing', async () => {
    const mac = settingsPage('/settings/preferences');
    await eventually(() => expect(control('Launch at login')).toBeDefined());
    expect(mac.app.text()).toContain('Open DevBrain when you log in.');
    expect(mac.app.text()).not.toContain('Mac');
    stopApps();
    const linux = settingsPage('/settings/preferences', 'linux');
    await eventually(() => expect(control('Reopen last page')).toBeDefined());
    expect(control('Launch at login')).toBeUndefined();
    expect(linux.app.text()).not.toContain('Launch at login');
  });

  it('says the workspace is deleted from this computer, as the platform names it', async () => {
    const { app } = settingsPage('/settings/general', 'linux');
    await eventually(() => expect(app.text()).toContain('Delete workspace'));
    click(byText(app.container, 'button', 'Delete workspace'));
    await eventually(() =>
      expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
        'Everything in Work is deleted from this computer:',
      ),
    );
  });

  it('imports tasks and shows what was left out, with View tasks', async () => {
    const { main, app } = settingsPage('/settings/import-export');
    const summary: TaskImportSummary = {
      created: 42,
      skipped: [],
      errors: [
        { row: 12, title: null, message: 'No title' },
        { row: 30, title: 'Ship', message: 'Unknown status "Blocked"' },
      ],
      warnings: [],
    };
    main.routes.set('transfer.importTasks', () => [summary, ['task']]);
    await eventually(() => expect(app.text()).toContain('Import tasks'));
    click(byText(app.container, 'button', 'Choose file'));
    await eventually(() => expect(document.body.textContent).toContain('Imported 42 tasks'));
    expect(document.body.textContent).toContain('2 rows were skipped.');
    expect(document.body.textContent).toContain('Row 30');
    click(byText(document.body, 'button', 'View tasks'));
    await eventually(() => expect(app.path()).toBe(`/app/${WORK}/tasks`));
  });

  it("says nothing when an import's file dialog is cancelled", async () => {
    const { main, app } = settingsPage('/settings/import-export');
    main.routes.set('transfer.importNotes', () => [null, []]);
    await eventually(() => expect(app.text()).toContain('Import notes'));
    click(byText(app.container, 'button', 'Choose files'));
    await eventually(() => expect(main.callsTo('transfer.importNotes')).toHaveLength(1));
    expect(document.body.textContent).not.toContain('Imported');
  });

  it('exports notes and says where', async () => {
    const { main, app } = settingsPage('/settings/import-export');
    main.routes.set('transfer.exportNotes', () => [
      { path: '/Users/me/Downloads/DevBrain notes', count: 12, errors: [] },
      [],
    ]);
    await eventually(() => expect(app.text()).toContain('Export notes'));
    const buttons = [...app.container.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Export',
    );
    click(buttons[buttons.length - 1]);
    await eventually(() => expect(document.body.textContent).toContain('Exported 12 notes'));
    expect(document.body.textContent).toContain('Saved to DevBrain notes.');
    // Show in Finder sends the path the export returned
    main.routes.set('app.showFile', () => [undefined, []]);
    // the toast's, not the data folder's above it
    const shows = [...document.querySelectorAll('button')].filter(
      (button) => button.textContent === 'Show in Finder',
    );
    click(shows[shows.length - 1]);
    await eventually(() => expect(main.callsTo('app.showFile')).toHaveLength(1));
    expect(main.callsTo('app.showFile')[0].input).toEqual({
      path: '/Users/me/Downloads/DevBrain notes',
    });
  });
});
