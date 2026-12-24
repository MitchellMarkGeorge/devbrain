import fs from 'fs/promises';
import path from 'node:path';
import { isJunk } from 'junk';
import { isErrnoException, isNotFound } from '../local/fs';
import { inspectRegistry, type RegistryInspection } from '../workspace/registry';

// What is at a DevBrain folder's path: nothing, an empty directory (junk files such as .DS_Store
// aside), or something else, which only validation can tell apart from a DevBrain folder.
export type DevBrainFolderState = 'missing' | 'empty' | 'present';

export async function devBrainFolderState(rootPath: string): Promise<DevBrainFolderState> {
  let entries: string[];
  try {
    entries = await fs.readdir(rootPath);
  } catch (error) {
    if (isNotFound(error)) return 'missing';
    // not a directory, or unreadable: validation says which
    return 'present';
  }
  return entries.every(isJunk) ? 'empty' : 'present';
}

export type ValidationResult = { valid: true } | { valid: false; error: string };

export async function validateDevBrainFolderStructure(rootPath: string): Promise<ValidationResult> {
  // 1. must be an absolute path
  if (rootPath && !path.isAbsolute(rootPath)) {
    return { valid: false, error: 'Provided rootPath must be absolute' };
  }

  // 2. path must exist, be accessible, and be a directory
  let rootPathStat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    rootPathStat = await fs.stat(rootPath);
  } catch (error) {
    if (isErrnoException(error)) {
      if (error.code === 'ENOENT') {
        return { valid: false, error: 'Provided rootPath does not exist in file system' };
      }
      return { valid: false, error: `Unable to access provided rootPath: ${error.message}` };
    }
    return { valid: false, error: `Unexpected error occured: ${error}` };
  }

  if (!rootPathStat.isDirectory()) {
    return { valid: false, error: 'Provided rootPath must be a directory' };
  }

  // 3. a readable settings file must exist. What it holds is not checked: DevBrain.open keeps
  //    every valid value in it and resets the rest (see recoverSettings), so a damaged file never
  //    locks the user out
  try {
    await fs.readFile(path.join(rootPath, 'settings.json'));
  } catch (error) {
    if (isNotFound(error))
      return { valid: false, error: 'No settings.json file in provided rootPath' };
    const reason = isErrnoException(error) ? error.code : 'unknown error';
    return { valid: false, error: `Unable to read settings.json: ${reason}` };
  }

  // 4. a valid workspaces registry must exist, or be recoverable from its backup or the workspace
  //    directories; DevBrain.open then restores it (see recoverRegistry)
  let inspection: RegistryInspection;
  try {
    inspection = await inspectRegistry(rootPath);
  } catch (error) {
    return { valid: false, error: `Unable to read workspaces.json: ${error}` };
  }
  const { registry, recoverableFrom } = inspection;
  if (registry.state === 'missing' && recoverableFrom === null) {
    return { valid: false, error: 'No workspaces.json file in provided rootPath' };
  }

  // 5. validate other paths in folder (can only have workspaces)
  // 5. validate workspace folders
  //   const rootPathDir = await fs.opendir(rootPath);

  //   for await (const item of rootPathDir) {
  //     if (isJunk(item.name)) continue;
  //     if (item.name === "settings.json" && item.isFile()) continue;
  //     // only allowed directories are the workspaces
  //     if (item.isDirectory() && !['workspaces', 'logs'].includes(item.name))
  //   }

  return { valid: true };
}
