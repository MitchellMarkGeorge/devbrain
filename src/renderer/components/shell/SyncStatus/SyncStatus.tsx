import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import {
  Alert,
  Success,
  Time,
  Offline,
  Connect,
  SignIn,
  Reload,
  NoConnection,
  type IconComponent,
} from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Spinner } from '../../ui/Spinner';
import { Tooltip } from '../../ui/Tooltip';
import styles from './SyncStatus.module.css';

/**
 * What `sync.status` reports: the last run, one in flight, a failure, a provider's back-off, or no
 * network; `off` while an integration is set up but nothing syncs (it is turned off, or every source
 * is); or `none` while no integration is set up.
 */
export type SyncState =
  | 'synced'
  | 'syncing'
  | 'error'
  | 'signed-out'
  | 'rate-limited'
  | 'offline'
  | 'off'
  | 'none';

// a sync in flight draws `ui/Spinner` instead
const ICONS: Record<Exclude<SyncState, 'syncing'>, IconComponent> = {
  synced: Success,
  error: Alert,
  'signed-out': SignIn,
  'rate-limited': Time,
  offline: NoConnection,
  off: Offline,
  none: Connect,
};

export interface SyncStatusProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  state: SyncState;
  /**
   * The line's text; each state has its own default, short enough for the footer's row: "Syncing…",
   * "Sync failed", "Signed out", "Paused" with "9:15 AM" a gap after it (pass `retryAt`), "Offline", "Sync off",
   * "Set up sync". All but the first two say the rest in a tooltip. `synced` draws nothing
   */
  children?: ReactNode;
  /** when a rate-limited provider can be asked again: "9:15 AM" */
  retryAt?: string;
  /** opens Integrations */
  onOpen?: () => void;
  /** `error` shows a Retry icon button after the line (`sync.now`) */
  onRetry?: () => void;
}

function defaultText(state: SyncState, retryAt?: string): ReactNode {
  switch (state) {
    case 'synced':
      return null;
    case 'syncing':
      return 'Syncing…';
    case 'error':
      return 'Sync failed';
    case 'signed-out':
      return 'Signed out';
    case 'rate-limited':
      // the time a step quieter after a gap, as short as the footer's row needs
      return retryAt ? (
        <>
          Paused<span className={styles.retryAt}>{retryAt}</span>
        </>
      ) : (
        'Paused'
      );
    case 'offline':
      return 'Offline';
    case 'off':
      return 'Sync off';
    case 'none':
      return 'Set up sync';
  }
}

/** What the short line leaves out, in its tooltip. */
function detail(state: SyncState, retryAt?: string): string | undefined {
  switch (state) {
    case 'signed-out':
      return 'An account needs you to sign in again. Reconnect it in Integrations';
    case 'rate-limited':
      return retryAt ? `Syncing resumes at ${retryAt}` : 'Syncing resumes shortly';
    case 'offline':
      return 'Syncing resumes when you reconnect';
    case 'off':
      return 'Syncing is turned off. Turn it back on in Integrations';
    case 'none':
      return 'Sync tasks and events from your tools';
    default:
      return undefined;
  }
}

/**
 * The sync line in the sidebar's footer row, after Trash, Settings and Help, shown only while a
 * sync needs attention: a sync that went well (`synced`) says nothing, and the row keeps only its
 * actions. Otherwise a 16px state icon and a 12px line that shortens rather than wraps. A failure
 * adds a Retry icon after it. Clicking the line opens Integrations.
 */
export const SyncStatus = forwardRef<HTMLDivElement, SyncStatusProps>(function SyncStatus(
  { state, children, retryAt, onOpen, onRetry, className, ...props },
  ref,
) {
  if (state === 'synced') return null;
  const text = children ?? defaultText(state, retryAt);
  const more = children ? undefined : detail(state, retryAt);
  const line = (
    <button type="button" className={styles.main} onClick={onOpen}>
      {state === 'syncing' ? (
        <Spinner size={16} className={styles.icon} />
      ) : (
        <Icon icon={ICONS[state]} size={16} className={styles.icon} />
      )}
      <span className={styles.text}>{text}</span>
    </button>
  );
  return (
    <div
      ref={ref}
      role="status"
      data-state={state}
      className={cn(styles.status, className)}
      {...props}
    >
      {more ? (
        <Tooltip content={more} side="top">
          {line}
        </Tooltip>
      ) : (
        line
      )}
      {state === 'error' && onRetry && (
        <IconButton
          size="sm"
          tone="muted"
          icon={Reload}
          label="Retry sync"
          tooltipSide="top"
          className={styles.retry}
          onClick={onRetry}
        />
      )}
    </div>
  );
});
