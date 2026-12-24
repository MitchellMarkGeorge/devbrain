import { forwardRef, type ReactNode } from 'react';
import { relativeTime, useFormat } from '../../lib/format';
import { Button } from '../../ui/Button';
import { OpenExternal } from '../../ui/icons';
import { Progress } from '../../ui/Progress';
import { SettingsRow, type SettingsRowProps } from '../SettingsGroup';
import styles from './UpdateRow.module.css';

/**
 * Where DevBrain is with updating itself:
 *
 * - `idle`: nothing newer was found at `checkedAt`, or it has never checked (`null`).
 * - `available`: a newer version, not downloaded. `install` says how to get it: `app`, DevBrain
 *   downloads it; `browser`, it can't update itself here, and the download page has the installer.
 * - `downloading`: `percent` is null until the first figure.
 * - `ready`: downloaded, waiting for a restart or the next quit.
 * - `restarting`: closing to install it.
 * - `failed`: at `step`; `version` once one was found.
 */
export type UpdateState =
  | { type: 'idle'; checkedAt: Date | null }
  | { type: 'checking' }
  | { type: 'available'; version: string; install: 'app' | 'browser' }
  | { type: 'downloading'; version: string; percent: number | null }
  | { type: 'ready'; version: string }
  | { type: 'restarting'; version: string }
  | { type: 'failed'; step: 'check' }
  | { type: 'failed'; step: 'download' | 'install'; version: string };

export interface UpdateRowProps extends Omit<
  SettingsRowProps,
  'label' | 'description' | 'value' | 'control' | 'leading' | 'danger' | 'stacked' | 'compact'
> {
  /** the version running: "1.2.0" */
  currentVersion: string;
  state: UpdateState;
  /** Check for updates, and Try again after a failed check */
  onCheck?: () => void;
  /** Download, and Try again after a failed download */
  onDownload?: () => void;
  /** Restart to update */
  onRestart?: () => void;
  /** Get the update: the download page in the browser, where DevBrain can't install it itself */
  onOpenDownloadPage?: () => void;
  /** What's new: the new version's release notes in the browser */
  onOpenReleaseNotes?: (version: string) => void;
}

/** What the state says under the version. The percentage is not in it: it would be read at each step. */
function useDescription(state: UpdateState): string {
  const { now } = useFormat('minute');
  switch (state.type) {
    case 'idle':
      return state.checkedAt
        ? `You have the latest version. Checked ${relativeTime(state.checkedAt.getTime() - now.getTime())}.`
        : 'Not checked for updates yet.';
    case 'checking':
      return 'Checking for updates…';
    case 'available':
      return `Version ${state.version} is available.`;
    case 'downloading':
      return `Downloading version ${state.version}…`;
    case 'ready':
      return `Version ${state.version} is ready. It installs when you restart or quit.`;
    case 'restarting':
      return `Restarting to install version ${state.version}…`;
    case 'failed':
      if (state.step === 'check') return 'Couldn’t check for updates. Check your connection.';
      if (state.step === 'download') return `Couldn’t download version ${state.version}.`;
      return `Couldn’t install version ${state.version}. Install it from the download page.`;
  }
}

/**
 * Settings' updates row: the version running, where the update is, and the one thing to do about
 * it. Every state is the same row at the same height, so nothing moves as an update goes from found
 * to ready; what changed is announced (`role="status"`), the download's percentage left out.
 */
export const UpdateRow = forwardRef<HTMLDivElement, UpdateRowProps>(function UpdateRow(
  {
    currentVersion,
    state,
    onCheck,
    onDownload,
    onRestart,
    onOpenDownloadPage,
    onOpenReleaseNotes,
    ...props
  },
  ref,
) {
  const description = useDescription(state);

  const getUpdate = (
    <Button trailingIcon={OpenExternal} onClick={onOpenDownloadPage}>
      Get the update
    </Button>
  );
  const whatsNew = (version: string) => (
    <Button variant="ghost" onClick={() => onOpenReleaseNotes?.(version)}>
      What’s new
    </Button>
  );

  const control = (): ReactNode => {
    switch (state.type) {
      case 'idle':
      case 'checking':
        return (
          <Button
            disabled={state.type === 'checking'}
            // keeps focus on the button just pressed while it checks
            focusableWhenDisabled
            onClick={onCheck}
          >
            Check for updates
          </Button>
        );
      case 'available':
        return (
          <>
            {whatsNew(state.version)}
            {state.install === 'app' ? <Button onClick={onDownload}>Download</Button> : getUpdate}
          </>
        );
      case 'downloading':
        return (
          <div className={styles.progress}>
            <Progress
              className={styles.bar}
              aria-label={`Downloading version ${state.version}`}
              value={state.percent}
            />
            <span className={styles.percent} aria-hidden>
              {state.percent !== null && `${Math.floor(state.percent)}%`}
            </span>
          </div>
        );
      case 'ready':
      case 'restarting':
        return (
          <>
            {whatsNew(state.version)}
            <Button
              variant="primary"
              disabled={state.type === 'restarting'}
              focusableWhenDisabled
              onClick={onRestart}
            >
              Restart to update
            </Button>
          </>
        );
      case 'failed':
        if (state.step === 'install') return getUpdate;
        return <Button onClick={state.step === 'check' ? onCheck : onDownload}>Try again</Button>;
    }
  };

  return (
    <SettingsRow
      ref={ref}
      data-state={state.type}
      label={`DevBrain ${currentVersion}`}
      description={<span role="status">{description}</span>}
      control={control()}
      {...props}
    />
  );
});
