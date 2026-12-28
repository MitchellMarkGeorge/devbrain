import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { TaskStatus } from '@common/types';
import { Toast as BaseToast } from '@base-ui/react/toast';
import { Alert, Close, Warning } from '../icons';
import { Button } from '../Button';
import { Icon } from '../Icon';
import { IconButton } from '../IconButton';
// the one ui component that draws an entity: success is the completed status circle (Toast.md)
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { StatusIcon } from '../../entities/StatusIcon';
import styles from './Toast.module.css';

export type ToastTone = 'success' | 'warning' | 'error';

// success is the filled completed circle; error the destructive alert circle
const TONES: Record<ToastTone, ReactNode> = {
  success: <StatusIcon status={TaskStatus.COMPLETED} className={styles.icon} />,
  warning: <Icon icon={Warning} className={`${styles.icon} ${styles.warning}`} />,
  error: <Icon icon={Alert} className={`${styles.icon} ${styles.error}`} />,
};

// how long a toast stays (Toast.md): with an action or an error, long enough to read and reach it
const SHORT_TIMEOUT = 5000;
const LONG_TIMEOUT = 8000;

/** The app's toast queue: add toasts from anywhere, including outside React. */
export const toastManager = BaseToast.createToastManager();

export interface ToastOptions {
  title: ReactNode;
  description?: ReactNode;
  /** `success` (status-completed), `warning` (warning), `error` (destructive) */
  tone?: ToastTone;
  /**
   * a 24px default button: offer Undo for reversible actions, Retry for a failed sync. `keys` is
   * its shortcut, written as on macOS ("⌘Z"): its `aria-keyshortcuts`, not drawn.
   */
  action?: { label: ReactNode; onClick: () => void; keys?: string };
  /**
   * ms before it closes; 0 keeps it open. By default 8000 for one with an action (Undo, Open,
   * Retry: time to read it and reach the button) or an error, 5000 for the rest.
   */
  timeout?: number;
}

/**
 * Shows a toast; returns its id (for `toastManager.close(id)`).
 * `toast({ title: 'Task moved to trash', action: { label: 'Undo', onClick: restore } })`
 */
export function toast({ title, description, tone, action, timeout }: ToastOptions): string {
  return toastManager.add({
    title,
    description,
    type: tone,
    timeout: timeout ?? (tone === 'error' || action ? LONG_TIMEOUT : SHORT_TIMEOUT),
    priority: tone === 'error' ? 'high' : 'low',
    actionProps: action && { children: action.label, onClick: action.onClick },
    data: action?.keys ? { keys: action.keys } : undefined,
  });
}

/** The toast manager inside React, with the reactive list of toasts. */
export const useToast = BaseToast.useToastManager;

/**
 * Wrap the app once: it holds the queue and draws the toasts at the window's bottom right, 20px
 * from its edges, as glass capsules. Toasts stack: the newest in front, the two before it peeking
 * 10px above it, each 20px narrower; hovering the stack spreads it into a column 8px apart.
 */
export function ToastProvider({
  children,
  ...props
}: Omit<BaseToast.Provider.Props, 'toastManager'>) {
  return (
    <BaseToast.Provider toastManager={toastManager} {...props}>
      {children}
      <BaseToast.Portal>
        <BaseToast.Viewport className={styles.viewport}>
          <ToastList />
        </BaseToast.Viewport>
      </BaseToast.Portal>
    </BaseToast.Provider>
  );
}

function ToastList() {
  const { toasts } = BaseToast.useToastManager();
  // newest first: the first is the front one, even while it leaves
  return toasts.map((item, index) => <ToastItem key={item.id} item={item} front={index === 0} />);
}

type ToastObject = ReturnType<typeof BaseToast.useToastManager>['toasts'][number];

function ToastItem({ item, front }: { item: ToastObject; front: boolean }) {
  const tone = item.type ? TONES[item.type as ToastTone] : undefined;
  const [textRef, multiline] = useMultiline();
  return (
    <BaseToast.Root
      toast={item}
      swipeDirection={['right', 'down']}
      data-front={front ? '' : undefined}
      data-multiline={multiline ? '' : undefined}
      className={styles.toast}
    >
      <BaseToast.Content className={styles.content}>
        {tone}
        <div ref={textRef} className={styles.text}>
          <BaseToast.Title className={styles.title} />
          <BaseToast.Description className={styles.description} />
        </div>
        <BaseToast.Action
          className={styles.action}
          render={<Button size="sm" keys={(item.data as { keys?: string } | undefined)?.keys} />}
        />
        <BaseToast.Close
          className={styles.close}
          render={<IconButton size="sm" icon={Close} label="Dismiss" tooltip={false} />}
        />
      </BaseToast.Content>
    </BaseToast.Root>
  );
}

/**
 * Whether the toast's text runs past one line (a description, or a title that wraps), so it takes
 * the overlay's 12px corners rather than staying a capsule: measured, as a long name can wrap a
 * title that has no description.
 */
function useMultiline(): [RefObject<HTMLDivElement>, boolean] {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(false);
  useLayoutEffect(() => {
    const text = ref.current;
    if (!text) return;
    const measure = () => {
      const title = text.firstElementChild;
      const line = title ? parseFloat(getComputedStyle(title).lineHeight) : NaN;
      setValue(Number.isFinite(line) && line > 0 && text.offsetHeight > line * 1.5);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    return () => observer.disconnect();
  }, []);
  return [ref, value];
}
