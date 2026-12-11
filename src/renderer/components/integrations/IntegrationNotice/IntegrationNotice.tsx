import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Info, Warning } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import styles from './IntegrationNotice.module.css';

export interface IntegrationNoticeProps extends ComponentPropsWithoutRef<'div'> {
  /** the fix at its end: Reconnect (the page's primary), Update key */
  action?: ReactNode;
  /**
   * `warning` (the default): something stopped and needs you, on amber. `info`: an offer that can
   * wait (reattach the tasks a disconnect kept, sign in instead of a key): neutral.
   */
  tone?: 'warning' | 'info';
}

/**
 * What needs you on an integration's page, above its accounts: amber's tint and edge, the warning
 * glyph, what happened and what stays ("**Google signed DevBrain out.** Nothing is syncing until
 * you sign in again; events already here stay."), and the fix. A `<b>` in it is the headline.
 * An offer that can wait is `tone="info"`: neutral, a card's fill with the info glyph in grey.
 */
export const IntegrationNotice = forwardRef<HTMLDivElement, IntegrationNoticeProps>(
  function IntegrationNotice({ action, tone = 'warning', className, children, ...props }, ref) {
    return (
      <div
        ref={ref}
        role="status"
        data-tone={tone}
        className={cn(styles.notice, className)}
        {...props}
      >
        <Icon icon={tone === 'info' ? Info : Warning} size={16} className={styles.icon} />
        <div className={styles.text}>{children}</div>
        {action}
      </div>
    );
  },
);
