/**
 * Opens a copy of a seeded DevBrain folder, for the scripts that measure an experimental schema
 * (scripts/perf_spine.mts, scripts/perf_external_links.mts). An experiment, as they are.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { closeApp, openApp } from '@main/core';
import type { WorkspaceScope } from '@main/core/scope';
import { listWorkspaces, openWorkspace } from '@main/core/workspace';
import { devCipher } from '@main/runtime/dev-cipher';
import { openElectronSettingsStore } from '@main/runtime/settings-store';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface OpenCopy {
  scope: WorkspaceScope;
  sqlite: Database.Database;
  close: () => Promise<void>;
}

/** opens the workspace whose database is `file`, in the DevBrain folder `root`; it syncs nothing */
export async function openCopy(root: string, file: string): Promise<OpenCopy> {
  const app = await openApp({
    settingsStore: openElectronSettingsStore,
    path: root,
    createIfMissing: false,
  });
  const info = listWorkspaces(app, { limit: 100 }).items.find(
    (item) => path.join(item.path, 'db.sqlite') === file,
  );
  if (!info) throw new Error(`${root}: the copy's workspace isn't the one that would open`);
  const { scope } = await openWorkspace(
    app,
    {
      migrationsPath: path.join(REPO_ROOT, 'src/main/db/migrations'),
      cipher: devCipher,
      fetch: () => Promise.reject(new Error('No network in this script')),
    },
    info.id,
  );
  const sqlite = (scope.db as unknown as { $client: Database.Database }).$client;
  return { scope, sqlite, close: () => closeApp(app) };
}

/** brings a seed made before the newest migrations up to date, before its tables are changed */
export async function migrateCopy(root: string, file: string): Promise<void> {
  const copy = await openCopy(root, file);
  await copy.close();
}
