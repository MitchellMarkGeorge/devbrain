import type { MenuItemConstructorOptions } from 'electron';
import type { DevBrain } from '@main/core';
import { MenuActions, buildMenuTemplate } from './menu-template';

// The app's menu bar: the platform's standard menus, plus DevBrain's own commands, of two kinds.
//
// - The window's commands (New Task, New Note, Settings…, Find…, Go to › a page, Import and
//   Export) run in the window: the item sends `app.command` with the keyboard layer's command id,
//   and the window runs that command from its registry, as its keys or buttons would. An import
//   or export there is the Settings buttons' own flow: the same route, which asks for the file,
//   and the same summary dialog, toast and error toast. On Windows and Linux their accelerators
//   show the default keymap's keys; the window's keyboard layer handles those keys itself
//   (registerAccelerator: false), so C and N still type in a field and ⌘K is still Link in the
//   editor. macOS can't show a key without the menu taking it (registerAccelerator is Linux and
//   Windows only), so there these items show none. Sequences (G T) can't be accelerators, so Go
//   to's items show none anywhere. Settings… (⌘,) has no key in the keymap, so the menu owns that
//   one on every platform.
// - The rest (open a workspace folder, sync, show a folder) run in main against core, as their IPC
//   routes would, and core announces what it changed, so the renderer refetches through the
//   ChangeTracker as for any background change.
//
// The template (menu-template.ts) is built from plain state, so tests can check it without
// Electron; the commands main runs are in menu-actions.ts; installAppMenu
// rebuilds it whenever the open workspace changes, which enables or disables the commands that
// need one. On Windows the title bar's menu button pops up this same menu (app.showMenu).

export interface AppMenuDeps {
  setApplicationMenu: (template: MenuItemConstructorOptions[]) => void;
  platform: NodeJS.Platform;
  appName: string;
  isPackaged: boolean;
  devBrain: Pick<DevBrain, 'currentWorkspace' | 'workspaces'> | null;
  actions: MenuActions;
}

/**
 * Sets the app's menu, and sets it again whenever a workspace opens, closes, or the open one is
 * renamed, so its commands are enabled only while one is open. Returns the function that stops
 * following the workspaces.
 */
export function installAppMenu(deps: AppMenuDeps): () => void {
  const { devBrain } = deps;
  const apply = () =>
    deps.setApplicationMenu(
      buildMenuTemplate({
        platform: deps.platform,
        appName: deps.appName,
        isPackaged: deps.isPackaged,
        actions: deps.actions,
        state: {
          devBrainLoaded: devBrain !== null,
          workspaceName: devBrain?.currentWorkspace?.info.name ?? null,
        },
      }),
    );
  apply();
  return devBrain ? devBrain.workspaces.onChange(() => apply()) : () => {};
}
