import type { UpdateState } from '@common/types';

/** What the Version row's button does. */
export type UpdateAction = 'check' | 'install' | 'download';

export interface UpdateStatusLine {
  // what the row says under the version; null when there is nothing to say yet
  text: string | null;
  // the button, or null for none (a development build, which never updates)
  action: { kind: UpdateAction; label: string; disabled?: boolean } | null;
}

const CHECK = { kind: 'check', label: 'Check for updates' } as const;
const DOWNLOAD = { kind: 'download', label: 'Download' } as const;

/**
 * The Version row of Settings › Preferences for an update state: what it says and what its button
 * does. `checkedAt` is the last check's time as the row shows it ("10:42"), or null.
 */
export function updateStatusLine(state: UpdateState, checkedAt: string | null): UpdateStatusLine {
  if (state.mode === 'none') {
    return { text: 'A development build. It doesn’t update itself.', action: null };
  }
  const { progress } = state;
  switch (progress.status) {
    case 'idle':
      return { text: null, action: CHECK };
    case 'checking':
      return { text: 'Checking…', action: { ...CHECK, disabled: true } };
    case 'upToDate':
      return {
        text: checkedAt ? `Up to date. Last checked ${checkedAt}.` : 'Up to date.',
        action: CHECK,
      };
    case 'available':
      return {
        text: `${progress.version} is available. Download it from the website.`,
        action: DOWNLOAD,
      };
    case 'downloading':
      return {
        text: `Downloading ${progress.version}… ${progress.percent}%`,
        action: { ...CHECK, disabled: true },
      };
    case 'ready':
      return {
        text: `${progress.version} is ready. It installs when you restart or quit.`,
        action: { kind: 'install', label: 'Restart to update' },
      };
    case 'failed':
      if (progress.reason === 'offline') {
        return { text: 'Couldn’t check: there’s no internet connection.', action: CHECK };
      }
      return progress.version !== null
        ? {
            text: `${progress.version} couldn’t be installed. Download it from the website.`,
            action: DOWNLOAD,
          }
        : { text: 'Couldn’t check for updates. Try again later.', action: CHECK };
  }
}
