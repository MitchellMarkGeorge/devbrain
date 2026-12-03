import path from 'node:path';

// The third-party notices file's name, in the packaged app's resources (electron-builder.yml's
// extraResources) and in dist/, where npm run build writes it (scripts/generate_notices.mts)
export const NOTICES_FILE = 'THIRD_PARTY_NOTICES.txt';

export interface NoticesPathOptions {
  // app.isPackaged
  isPackaged: boolean;
  // process.resourcesPath: where electron-builder puts the file in the packaged app, outside the
  // asar, so the system's text viewer can open it
  resourcesPath: string;
  // the repository, in development
  repoRoot: string;
}

/** The third-party notices file Help › Third-Party Notices opens. */
export function noticesPath(options: NoticesPathOptions): string {
  if (options.isPackaged) return path.join(options.resourcesPath, NOTICES_FILE);
  return path.join(options.repoRoot, 'dist', NOTICES_FILE);
}
