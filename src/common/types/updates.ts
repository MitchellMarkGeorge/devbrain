// How a copy of DevBrain gets a newer version (docs/releasing.md, "Updates"):
// - install: it downloads the update and installs it on a restart (macOS, Windows, an AppImage);
// - none: it never looks (a development build, or a Linux copy that isn't an AppImage).
export type UpdateMode = 'install' | 'none';

// Where the last check, or the update it found, has got to.
export type UpdateProgress =
  // nothing checked since the app started
  | { status: 'idle' }
  | { status: 'checking' }
  // the last check found nothing newer
  | { status: 'upToDate' }
  // `percent` of the download so far, 0 to 100
  | { status: 'downloading'; version: string; percent: number }
  // downloaded and checked: a restart installs it, as does the next quit
  | { status: 'ready'; version: string }
  // The check or the download failed: with no connection (`offline`), or any other way (`error`:
  // the log has it). `version` is the update that couldn't be downloaded or installed, when one
  // was found; it can still be installed from the website.
  | { status: 'failed'; reason: 'offline' | 'error'; version: string | null };

export interface UpdateState {
  // the version running
  currentVersion: string;
  mode: UpdateMode;
  progress: UpdateProgress;
  // when a check last finished, as an ISO time; null before the first
  checkedAt: string | null;
}
