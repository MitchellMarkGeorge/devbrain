import { generateId, isId, type IntegrationId, type WorkspaceId } from '@common/ids';
import { hexColorSchema } from '@common/color';
import {
  defaultWorkspaceSettings,
  lastPageSchema,
  Page,
  workspaceIdOfPage,
  workspaceSettingsSchema,
  type WorkspaceInfo,
  type WorkspaceSettings,
} from '@common/types';
import type { DotPathValue, DotPaths } from '../settings/types';
import type {
  CreateWorkspaceOptions,
  DeleteWorkspaceOptions,
  UpdateWorkspaceOptions,
  WorkspaceOptions,
} from './types';
import {
  describeWorkspace,
  parseRegistry,
  RECOVERED_COLOR,
  REGISTRY_FILE,
  registryEntry,
  writeRegistry,
  type WorkspaceRegistry,
} from './registry';
import { readManifest, writeManifest, type WorkspaceManifest } from './manifest';
import { Workspace } from './workspace';
import path from 'node:path';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { directoryExists, isErrnoException, isNotFound } from '../local/utils';
import {
  FileExistsError,
  InvalidInputError,
  NotFoundError,
  WorkspaceDataMissingError,
  WorkspaceImportError,
  WorkspaceIsOpenError,
  WorkspaceNotOpenError,
  WorkspaceTrashError,
} from '../shared/errors';
import { paginateArray, PageOptions } from '../shared/pagination';
import { ChangeListener, ChangeListeners } from '../shared/changes';

// a workspace folder holds its database here
const WORKSPACE_DB_FILE = 'db.sqlite';
// Left behind in a folder by SQLite or by Workspace.open, and never copied by import: the shared
// memory index is rebuilt on open, and the backup is of the other computer's last open. The WAL
// (db.sqlite-wal) is copied, as it can hold committed writes not yet in db.sqlite.
const NOT_IMPORTED = new Set([`${WORKSPACE_DB_FILE}-shm`, `${WORKSPACE_DB_FILE}.backup`]);

// A workspace was registered (created here, or imported from a folder) or renamed/recoloured, or
// the open workspace changed. Opening sends `opening` first, before anything closes, then
// `opened` once the workspace is current, or `openFailed` when it could not be opened. Opening one
// while another is open sends `closed` for the old one in between, once it has closed, in the
// order the transitions ran: opening, closed, opened. The app shows its splash from `opening` on.
// `removed` says a workspace left the list without its folder being touched (remove).
export type WorkspaceChange =
  | { type: 'created'; workspace: WorkspaceInfo }
  | { type: 'imported'; workspace: WorkspaceInfo }
  | { type: 'updated'; workspace: WorkspaceInfo }
  | { type: 'removed'; workspaceId: WorkspaceId }
  | { type: 'opening'; workspaceId: WorkspaceId }
  | { type: 'opened'; workspace: Workspace }
  | { type: 'openFailed'; workspaceId: WorkspaceId }
  | { type: 'closed'; workspaceId: WorkspaceId };

// TODO: opening a workspace again after it has been openedn should be as cheap as possible
// if possible, workspaces should be "cached" here

export class WorkspaceService {
  private current: Workspace | null = null;
  private transition: Promise<unknown> = Promise.resolve();
  private workspacesFilePath: string;
  private readonly changes: ChangeListeners<WorkspaceChange>;

  get currentWorkspace(): Workspace | null {
    return this.current;
  }

  // Only lifecycle transitions queue. A rejected transition must not poison later calls.
  private serialize<T>(action: () => Promise<T>): Promise<T> {
    const result = this.transition.then(action);
    this.transition = result.catch(() => {});
    return result;
  }

  constructor(
    private rootPath: string,
    // handed to every workspace this opens or creates
    private readonly workspaceOptions: WorkspaceOptions,
  ) {
    this.workspacesFilePath = path.join(rootPath, REGISTRY_FILE);
    this.changes = new ChangeListeners('Workspace', { logger: workspaceOptions.logger });
  }

  /**
   * Sends `created` or `imported` once a workspace is registered, `updated` once its new name or
   * colour is in its manifest, `removed` once one is out of the registry (remove), `opening` as an open starts (once the workspace is known to exist),
   * `opened` once it is current or `openFailed` when it could not be opened, and `closed` once
   * the current one has closed, by open, close or delete. Returns a function that unsubscribes the
   * listener.
   */
  onChange(listener: ChangeListener<WorkspaceChange>): () => void {
    return this.changes.add(listener);
  }

  // workspaces.json: where each workspace's folder is (registry.ts), with a display copy of its
  // name and colour. Those are the folder's manifest's; getById and listAll put the two together.
  private readWorkspaceFile(): WorkspaceRegistry {
    try {
      return parseRegistry(fsSync.readFileSync(this.workspacesFilePath, 'utf8'));
    } catch (error) {
      if (isNotFound(error)) return {} as WorkspaceRegistry;
      throw error;
    }
  }

  // atomic, and keeps a backup that DevBrain.open restores from (see recoverRegistry)
  private writeWorkspaceFile(registry: WorkspaceRegistry): void {
    writeRegistry(this.rootPath, registry);
  }

  listAll(page: PageOptions = {}): Page<WorkspaceInfo> {
    const sorted = this.describeAll().sort(
      (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    return paginateArray(
      sorted,
      'created',
      (w) => w.createdAt,
      (w) => w.id,
      page,
    );
  }

  getById(id: WorkspaceId): WorkspaceInfo {
    const entry = this.readWorkspaceFile()[id];
    if (!entry) throw new NotFoundError(id);
    return describeWorkspace(entry);
  }

  getByName(name: string): WorkspaceInfo | null {
    return this.describeAll().find((info) => info.name === name) ?? null;
  }

  // every registered workspace with its manifest's details; reads one small file per workspace
  private describeAll(): WorkspaceInfo[] {
    return Object.values(this.readWorkspaceFile()).map(describeWorkspace);
  }

  /**
   * Registers a new workspace and creates its database, running migrations, then closes it.
   * Creating never opens a workspace: open it to use it. Returns its info.
   */
  async create(options: CreateWorkspaceOptions): Promise<WorkspaceInfo> {
    const id = generateId('workspace');
    const workspacePath = path.join(this.rootPath, 'workspaces', id);

    // create workspace path with workspace id
    await fs.mkdir(workspacePath, { recursive: true });

    const workspaceInfo: WorkspaceInfo = {
      id,
      name: options.name,
      color: options.color,
      path: workspacePath,
      createdAt: Date.now(),
      lastOpenedAt: null,
      lastPage: null,
      settings: defaultWorkspaceSettings(),
      folderMissing: false,
    };

    // The database first, then the registry: a workspace is registered only once it can be opened.
    // If any step fails, nothing is registered, and the half-made directory goes too, or
    // recoverRegistry would register it again from the directories it finds.
    try {
      // create workspace db file and run migrations, then close it until it is opened
      const workspace = await Workspace.create(workspaceInfo, this.workspaceOptions);
      await workspace.close();
      // the name and colour are kept in the folder, so they travel with it (manifest.ts)
      writeManifest(workspacePath, workspaceInfo);
      const workspaces = this.readWorkspaceFile();
      workspaces[id] = registryEntry(workspaceInfo);
      this.writeWorkspaceFile(workspaces);
    } catch (error) {
      await fs.rm(workspacePath, { recursive: true, force: true });
      throw error;
    }
    this.changes.emit({ type: 'created', workspace: workspaceInfo });
    return workspaceInfo;
  }

  /**
   * Renames or recolours a workspace, open or not, and returns its updated info. The name is
   * trimmed and must not be empty; the colour must be #rrggbb. Any colour is accepted, not only the
   * six the settings screen offers: workspaces created or recovered before keep theirs. When this
   * is the open workspace, its `info` changes too. The two are stored in the workspace's folder
   * (manifest.ts), so a copy taken from now on carries them. Writes nothing and sends nothing when
   * neither value changes.
   *
   * Throws InvalidInputError for an empty name or an invalid colour, NotFoundError for an unknown
   * id, and WorkspaceDataMissingError when the workspace's folder is gone.
   */
  update(id: WorkspaceId, options: UpdateWorkspaceOptions): Promise<WorkspaceInfo> {
    return this.serialize(async () => this.updateWorkspace(id, options));
  }

  private updateWorkspace(id: WorkspaceId, { name, color }: UpdateWorkspaceOptions): WorkspaceInfo {
    const trimmedName = name?.trim();
    if (trimmedName === '') throw new InvalidInputError('A workspace name cannot be empty');
    if (color !== undefined && !hexColorSchema.safeParse(color).success) {
      throw new InvalidInputError(`Not a #rrggbb colour: ${color}`);
    }
    const info = this.getById(id);
    const updated: WorkspaceInfo = {
      ...info,
      name: trimmedName ?? info.name,
      color: color ?? info.color,
    };
    if (updated.name === info.name && updated.color === info.color) return info;

    try {
      writeManifest(updated.path, updated);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
    }
    // then the registry's display copy, so the new name lists even once the folder is gone
    const workspaces = this.readWorkspaceFile();
    const entry = workspaces[id];
    if (entry) {
      workspaces[id] = registryEntry({ ...entry, ...updated, path: entry.path });
      this.writeWorkspaceFile(workspaces);
    }
    if (this.current?.info.id === id) {
      Object.assign(this.current.info, { name: updated.name, color: updated.color });
    }
    this.changes.emit({ type: 'updated', workspace: updated });
    return updated;
  }

  /**
   * Remembers the page the app was on in a workspace, for "Reopen last page", in its folder's
   * manifest (manifest.ts), so it moves with the folder. Main calls it as the workspace closes,
   * with the page from the window's URL (runtime/last-page.ts). Synchronous and unqueued, so it can
   * run inside the `closed` change of a close the queue is running. Sends no change: the page is
   * read when a workspace opens. Writes nothing when the page is unchanged.
   *
   * The page names its workspace (`/app/wsp_…/tasks`), and must name this one.
   *
   * Throws InvalidInputError for a page outside the app or of another workspace, NotFoundError
   * for an unknown id, and WorkspaceDataMissingError when the workspace's folder is gone.
   */
  setLastPage(id: WorkspaceId, page: string): void {
    if (!lastPageSchema.safeParse(page).success) {
      throw new InvalidInputError('Not a page in the app');
    }
    if (workspaceIdOfPage(page) !== id) {
      throw new InvalidInputError('Not a page of this workspace');
    }
    const info = this.getById(id);
    if (info.lastPage === page) return;
    try {
      writeManifest(info.path, { ...info, lastPage: page });
    } catch (error) {
      if (!isNotFound(error)) throw error;
      throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
    }
    if (this.current?.info.id === id) this.current.info.lastPage = page;
  }

  /**
   * Writes one of a workspace's own settings, or one group of them ('calendar'), by its dot path
   * ('calendar.showTasks'), in its folder's manifest (manifest.ts), leaving the others as they are.
   * The workspace's counterpart of SettingsService.set. When this is the open workspace, its `info`
   * changes too. Synchronous, as a settings write is. Writes nothing and sends nothing when the
   * value is unchanged.
   *
   * Throws InvalidInputError when the settings with the value are not what the schema takes,
   * NotFoundError for an unknown id, and WorkspaceDataMissingError when the workspace's folder is
   * gone.
   */
  setSetting<P extends DotPaths<WorkspaceSettings>>(
    id: WorkspaceId,
    path: P,
    value: DotPathValue<WorkspaceSettings, P>,
  ): WorkspaceInfo {
    const info = this.getById(id);
    const parsed = workspaceSettingsSchema.safeParse(
      withValueAt(info.settings, path.split('.'), value),
    );
    if (!parsed.success) throw new InvalidInputError(`Not a value for ${path}`);
    const updated: WorkspaceInfo = { ...info, settings: parsed.data };
    if (JSON.stringify(updated.settings) === JSON.stringify(info.settings)) return info;
    try {
      writeManifest(updated.path, updated);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
    }
    if (this.current?.info.id === id) this.current.info.settings = updated.settings;
    this.changes.emit({ type: 'updated', workspace: updated });
    return updated;
  }

  /**
   * Deletes the open workspace: disconnects its integrations, which revokes their grants at the
   * providers and needs the database open, then closes it, moves its folder to the OS trash
   * (the `trash` option) and removes its registry entry, sending `removed`. Closing comes before
   * the trash, so nothing writes to the database once it is there; the entry goes only once the
   * folder has. Before the trash the folder is renamed, within its parent, to the workspace's name
   * (`Work (DevBrain workspace)`), so it can be told apart in the trash; when that fails it goes as
   * it is. A folder put back from the trash is added again with import, which copies it in.
   *
   * When the trash fails, the folder is put back under its own name and the workspace stays
   * listed, closed and whole: WorkspaceTrashError. Delete it again with `permanently` to remove
   * the folder for good (`fs.rm`), which a workspace that isn't open allows: its integrations were
   * disconnected by the delete that failed. Never falls back to that on its own.
   *
   * `unopenable` deletes a workspace that can't be opened (a damaged database, one a newer DevBrain
   * migrated) as it is: trashed the same way, with nothing tried on its database, so its
   * integrations are not disconnected (the renderer says what to revoke by hand). Core can't tell
   * whether a workspace opens, so the caller says so; the open-error page is the only one that does.
   *
   * Throws NotFoundError for an unknown id, WorkspaceNotOpenError for a workspace that isn't the
   * open one (open it first) unless `permanently` or `unopenable`, and WorkspaceDataMissingError
   * when its folder is gone.
   */
  delete(id: WorkspaceId, options: DeleteWorkspaceOptions = {}): Promise<void> {
    return this.serialize(() => this.deleteWorkspace(id, options));
  }

  private async deleteWorkspace(
    id: WorkspaceId,
    { permanently = false, unopenable = false }: DeleteWorkspaceOptions,
  ): Promise<void> {
    // throws NotFoundError when the id is not in the registry
    const workspaceInfo = this.getById(id);
    const workspace = this.current?.info.id === id ? this.current : null;
    if (workspace === null && !permanently && !unopenable) throw new WorkspaceNotOpenError(id);

    // throw error if there is no workspace directory to delete
    if (!(await directoryExists(workspaceInfo.path))) {
      throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
    }

    // disconnect its integrations while its database is open, then close it: nothing may write
    // to the database once it is in the trash
    if (workspace) {
      await this.disconnectAll(workspace);
      await this.closeCurrent();
    }

    if (permanently) {
      // the database, its WAL and backup, the manifest and every note file, for good
      await fs.rm(workspaceInfo.path, { recursive: true, force: true });
    } else {
      await this.moveToTrash(workspaceInfo);
    }

    const workspaces = this.readWorkspaceFile();
    delete workspaces[id];
    this.writeWorkspaceFile(workspaces);
    this.changes.emit({ type: 'removed', workspaceId: id });
  }

  // Renames the folder to the workspace's name, then trashes it. On a failed trash, renames it
  // back; when even that fails, the entry follows the folder to its new name, so it stays listed
  // where it is. Throws WorkspaceTrashError.
  private async moveToTrash(info: WorkspaceInfo): Promise<void> {
    const trash = this.workspaceOptions.trash ?? noTrash;
    const named = await renameForTrash(info);
    try {
      await trash(named);
    } catch (error) {
      if (named !== info.path) {
        try {
          await fs.rename(named, info.path);
        } catch {
          const workspaces = this.readWorkspaceFile();
          const entry = workspaces[info.id];
          if (entry) {
            workspaces[info.id] = { ...entry, path: named };
            this.writeWorkspaceFile(workspaces);
          }
        }
      }
      throw new WorkspaceTrashError(info.id, error);
    }
  }

  /**
   * Removes a workspace from the list (workspaces.json and its backup) and sends `removed`. Only
   * the registry changes: the folder is never touched, whether it is gone, can't be opened (too
   * new, damaged) or is fine, so its data stays for when DevBrain can read it, and **Open folder…**
   * adds it back (its manifest carries the id). Its integrations are not disconnected, as that
   * needs the database open: the renderer says what to revoke by hand.
   *
   * Throws NotFoundError for an unknown id, and WorkspaceIsOpenError for the open workspace
   * (delete it, or open another first).
   */
  remove(id: WorkspaceId): Promise<void> {
    return this.serialize(async () => this.removeWorkspace(id));
  }

  private removeWorkspace(id: WorkspaceId): void {
    const workspaces = this.readWorkspaceFile();
    if (!workspaces[id]) throw new NotFoundError(id);
    if (this.current?.info.id === id) throw new WorkspaceIsOpenError(id);
    delete workspaces[id];
    this.writeWorkspaceFile(workspaces);
    this.changes.emit({ type: 'removed', workspaceId: id });
  }

  /**
   * Disconnects every integration of a workspace about to be deleted, so each revokes its grant at
   * its provider. Keeping local copies is the least work, as the database goes next anyway. Best
   * effort: an integration that fails to disconnect does not stop the delete.
   */
  private async disconnectAll(workspace: Workspace): Promise<void> {
    let integrations: { id: IntegrationId }[];
    try {
      integrations = workspace.integrations.list();
    } catch {
      return;
    }
    for (const { id } of integrations) {
      try {
        await workspace.integrations.disconnect(id, { keepLocalCopies: true });
      } catch {
        // the delete goes ahead
      }
    }
  }

  open(id: WorkspaceId): Promise<Workspace> {
    return this.serialize(() => this.openWorkspace(id));
  }

  /**
   * Returns the open workspace, or, while none is open, opens the one `chooseId` picks: null when it
   * picks none. Queued with the other transitions, so a second call waits for the first and finds
   * its workspace open rather than opening it again. Throws what open throws.
   */
  openIfNoneOpen(chooseId: () => WorkspaceId | null): Promise<Workspace | null> {
    return this.serialize(async () => {
      if (this.current) return this.current;
      const id = chooseId();
      return id === null ? null : this.openWorkspace(id);
    });
  }

  private async openWorkspace(id: WorkspaceId): Promise<Workspace> {
    // 1. get info from the registry (throws NotFoundError when absent)
    const workspaceInfo = this.getById(id);

    // 2. make sure the workspace directory exists
    if (!(await directoryExists(workspaceInfo.path))) {
      throw new WorkspaceDataMissingError(id, 'No workspace data found');
    }

    // from here the open changes what is open: listeners show it as opening until `opened`, or
    // `openFailed` once nothing is open
    this.changes.emit({ type: 'opening', workspaceId: id });
    let workspace: Workspace;
    try {
      // 3. close the workspace open now, if any: only one syncs at a time, and its runs settle
      // first
      await this.closeCurrent();

      // 4. open/initalize the workspace object
      workspace = await Workspace.open(workspaceInfo, this.workspaceOptions);

      try {
        // refreshes the display copy too, from the manifest just read
        const workspaces = this.readWorkspaceFile();
        workspaces[id] = registryEntry({
          ...workspaceInfo,
          path: workspaces[id]?.path ?? workspaceInfo.path,
          lastOpenedAt: Date.now(),
        });
        this.writeWorkspaceFile(workspaces);
        workspace.sync.start();
        workspace.startIndexes();
        this.current = workspace;
      } catch (error) {
        await workspace.close();
        throw error;
      }
    } catch (error) {
      this.changes.emit({ type: 'openFailed', workspaceId: id });
      throw error;
    }
    this.changes.emit({ type: 'opened', workspace });
    return workspace;
  }

  /**
   * Adds an existing workspace folder to the list, such as one copied or synced from another
   * computer, and returns its info. It is not opened: open it next to use it.
   *
   * The folder is copied into this DevBrain folder (`workspaces/<id>`) and the copy is what gets
   * registered, so the chosen folder is never changed: not migrated, not written to by sync, and
   * not removed by a later delete. A folder already at that place (one dropped into `workspaces/`
   * by hand) is registered where it is.
   *
   * The id, name and colour come from the folder's manifest (manifest.ts); without one the id is
   * the folder's name when that is a workspace id, else a new one, the name is the folder's name
   * and the colour grey. The copy's database is opened once, which migrates an older one (with the
   * usual backup and restore), and integrations whose credentials can't be decrypted here move to
   * needs_reauth. Then the copy gets a manifest and the registry an entry.
   *
   * Throws InvalidInputError for a relative path; WorkspaceImportError for a folder that is not a
   * workspace (`not_a_workspace`), one already in the list by id or by folder (`already_added`),
   * or one that can't be read (`unreadable`); FileExistsError when `workspaces/<id>` is already
   * taken by an unregistered folder; and what opening throws: WorkspaceTooNewError for a database
   * from a newer DevBrain, WorkspaceMigrationError. On any failure nothing is registered and the
   * copy is removed.
   */
  import(folderPath: string): Promise<WorkspaceInfo> {
    return this.serialize(() => this.importFolder(folderPath));
  }

  private async importFolder(folderPath: string): Promise<WorkspaceInfo> {
    if (!path.isAbsolute(folderPath)) {
      throw new InvalidInputError(`The folder path must be absolute: ${folderPath}`);
    }
    const source = await realFolder(folderPath);
    const dbPath = path.join(source, WORKSPACE_DB_FILE);
    await assertReadableFile(dbPath, source);

    let manifest: WorkspaceManifest | null;
    try {
      manifest = readManifest(source);
    } catch (error) {
      throw unreadable(error, source);
    }
    const folderName = path.basename(source);
    const id =
      manifest?.id ?? (isId('workspace', folderName) ? folderName : generateId('workspace'));

    const registry = this.readWorkspaceFile();
    const sameId = registry[id];
    if (sameId) {
      throw new WorkspaceImportError(
        'already_added',
        `This workspace is already in your list as "${describeWorkspace(sameId).name}"`,
        id,
      );
    }
    for (const info of Object.values(registry).map(describeWorkspace)) {
      if ((await realFolder(info.path).catch(() => info.path)) === source) {
        throw new WorkspaceImportError(
          'already_added',
          `This folder is already in your list as "${info.name}"`,
          info.id,
        );
      }
    }

    const workspacesPath = path.join(this.rootPath, 'workspaces');
    const destination = path.join(await realFolder(workspacesPath).catch(() => workspacesPath), id);
    const inPlace = destination === source;
    if (!inPlace) {
      // checked before the copy, so a folder that never was a workspace is never copied
      if (!Workspace.isWorkspaceDatabase(dbPath, this.workspaceOptions.migrationsPath))
        throw notAWorkspace(source);
      if (fsSync.existsSync(destination)) throw new FileExistsError(destination);
    }

    const info: WorkspaceInfo = {
      id,
      name: manifest?.name ?? folderName,
      color: manifest?.color ?? RECOVERED_COLOR,
      path: destination,
      createdAt: manifest?.createdAt ?? Date.now(),
      lastOpenedAt: null,
      // the page it was on where it came from
      lastPage: manifest?.lastPage ?? null,
      // and its own settings
      settings: manifest?.settings ?? defaultWorkspaceSettings(),
      folderMissing: false,
    };

    try {
      if (!inPlace) await copyWorkspaceFolder(source, destination);
      else if (!Workspace.isWorkspaceDatabase(dbPath, this.workspaceOptions.migrationsPath))
        throw notAWorkspace(source);
      // Migrates an older database, and refuses one from a newer DevBrain. Opened on the side, not
      // through openWorkspace: the open workspace stays current and nothing sends opened or
      // closed, and as the ChangeTracker listens only to the current workspace's services, what
      // changes in this copy (needs_reauth below) reaches no window.
      const workspace = await Workspace.open(info, this.workspaceOptions);
      try {
        await workspace.integrations.markUnreadableNeedsReauth();
      } finally {
        await workspace.close();
      }
      writeManifest(destination, info);
      const workspaces = this.readWorkspaceFile();
      workspaces[id] = registryEntry(info);
      this.writeWorkspaceFile(workspaces);
    } catch (error) {
      // only ever the copy this made; a folder registered in place is the user's and stays
      if (!inPlace) await fs.rm(destination, { recursive: true, force: true });
      throw error;
    }
    this.changes.emit({ type: 'imported', workspace: info });
    return info;
  }

  /**
   * Closes the open workspace, if any, once its sync runs have settled, so nothing writes to its
   * database after this resolves. The app calls it on quit.
   */
  close(): Promise<void> {
    return this.serialize(() => this.closeCurrent());
  }

  // Closes the current workspace, waiting for its sync runs to settle. Sends `closed` even when
  // closing fails: the workspace is no longer current either way.
  private async closeCurrent(): Promise<void> {
    const current = this.currentWorkspace;
    if (!current) return;
    this.current = null;
    try {
      await current.close();
    } finally {
      this.changes.emit({ type: 'closed', workspaceId: current.info.id });
    }
  }
}

// where no trash was given: every delete asks to delete permanently
const noTrash = async (): Promise<void> => {
  throw new Error('No trash is available');
};

// Characters a folder name can't hold on one of the three systems, and control characters
// eslint-disable-next-line no-control-regex
const UNSAFE_IN_NAME = /[<>:"/\\|?*\u0000-\u001f]/g;
const TRASH_SUFFIX = ' (DevBrain workspace)';

/** The workspace's name as a folder name: what no system allows replaced, trimmed, kept short. */
export function folderNameFor(name: string): string {
  const safe = name
    .replace(UNSAFE_IN_NAME, '-')
    // Windows drops trailing dots and spaces
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 100)
    .trim();
  return safe === '' || safe === '.' || safe === '..' ? 'Workspace' : safe;
}

// Renames the workspace's folder within its parent to `<name> (DevBrain workspace)`, adding a
// number when that is taken, and returns its path; the path as it was when the rename fails (an
// antivirus holding a file on Windows) or every name is taken.
async function renameForTrash(info: WorkspaceInfo): Promise<string> {
  const parent = path.dirname(info.path);
  const base = folderNameFor(info.name);
  for (let n = 1; n <= 20; n += 1) {
    const candidate = path.join(parent, `${base}${n === 1 ? '' : ` ${n}`}${TRASH_SUFFIX}`);
    // rename would replace an empty folder there, so take only a free name
    if (fsSync.existsSync(candidate)) continue;
    try {
      await fs.rename(info.path, candidate);
      return candidate;
    } catch {
      return info.path;
    }
  }
  return info.path;
}

function notAWorkspace(folder: string): WorkspaceImportError {
  return new WorkspaceImportError(
    'not_a_workspace',
    `${path.basename(folder)} is not a DevBrain workspace folder: it has no workspace database`,
  );
}

// a permission error reading the folder or its files; anything else is thrown as it is
function unreadable(error: unknown, folder: string): unknown {
  if (isErrnoException(error) && (error.code === 'EACCES' || error.code === 'EPERM')) {
    return new WorkspaceImportError(
      'unreadable',
      `DevBrain doesn't have permission to read ${path.basename(folder)}`,
    );
  }
  return error;
}

// The folder's real path, symlinks resolved, so two paths to one folder compare equal. Throws
// WorkspaceImportError for nothing there (`not_a_workspace`), a file, or a folder that can't be
// read (`unreadable`).
async function realFolder(folderPath: string): Promise<string> {
  let real: string;
  try {
    real = await fs.realpath(folderPath);
    if (!(await fs.stat(real)).isDirectory()) throw notAWorkspace(folderPath);
    await fs.access(real, fs.constants.R_OK | fs.constants.X_OK);
  } catch (error) {
    if (isNotFound(error)) {
      throw new WorkspaceImportError('not_a_workspace', `There is no folder at ${folderPath}`);
    }
    throw unreadable(error, folderPath);
  }
  return real;
}

// the folder's database must be a file this process can read
async function assertReadableFile(filePath: string, folder: string): Promise<void> {
  try {
    if (!(await fs.stat(filePath)).isFile()) throw notAWorkspace(folder);
    await fs.access(filePath, fs.constants.R_OK);
  } catch (error) {
    if (isNotFound(error)) throw notAWorkspace(folder);
    throw unreadable(error, folder);
  }
}

// Copies the whole folder (database, WAL, notes) except what NOT_IMPORTED lists. Never overwrites:
// `destination` must not exist yet.
async function copyWorkspaceFolder(source: string, destination: string): Promise<void> {
  try {
    await fs.cp(source, destination, {
      recursive: true,
      errorOnExist: true,
      force: false,
      filter: (from) => path.dirname(from) !== source || !NOT_IMPORTED.has(path.basename(from)),
    });
  } catch (error) {
    throw unreadable(error, source);
  }
}

// `node` with the value at `keys` replaced, every object on the way copied
function withValueAt(node: unknown, keys: string[], value: unknown): unknown {
  if (keys.length === 0) return value;
  const [key, ...rest] = keys;
  const record = (node ?? {}) as Record<string, unknown>;
  return { ...record, [key]: withValueAt(record[key], rest, value) };
}
