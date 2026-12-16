import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Add } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import styles from './AccountRow.module.css';

export interface AccountRowProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  /** the account's name: "Acme", "mitchell@surveymonkey.com"; its initial is drawn in the circle */
  name: string;
  /** who and how it signs in: "Mitchell George · API key · 38 tasks, 4 projects" */
  description?: ReactNode;
  /** how it's doing, a `Status` */
  status?: ReactNode;
  /** a button for what it needs (Reconnect), before the menu */
  action?: ReactNode;
  /** the "…" menu (Sync now, Update key…, Turn off, Disconnect…): a ghost `IconButton` trigger */
  menu?: ReactNode;
  /** the account is turned off: its initial in the secondary grey */
  off?: boolean;
}

/**
 * An account on an integration's page, 60px: its initial in a circle, its name and how it signs
 * in, its status, a button when it needs you, and its "…" menu. Sits in a `SettingsGroup`, with
 * `AddAccountRow` last.
 */
export const AccountRow = forwardRef<HTMLDivElement, AccountRowProps>(function AccountRow(
  { name, description, status, action, menu, off, className, ...props },
  ref,
) {
  return (
    <div ref={ref} className={cn(styles.row, className)} {...props}>
      <span className={cn(styles.avatar, off && styles.off)} aria-hidden>
        {name.slice(0, 1)}
      </span>
      <span className={styles.text}>
        <span className={styles.name}>{name}</span>
        {description != null && <span className={styles.description}>{description}</span>}
      </span>
      {status}
      {action}
      {menu}
    </div>
  );
});

export interface AddAccountRowProps extends ComponentPropsWithoutRef<'button'> {
  /** "Add another account" by default */
  children?: ReactNode;
}

/** "+ Add another account": the accounts' last row, a quiet button the width of the card. */
export const AddAccountRow = forwardRef<HTMLButtonElement, AddAccountRowProps>(
  function AddAccountRow({ className, children = 'Add another account', ...props }, ref) {
    return (
      <button ref={ref} type="button" className={cn(styles.add, className)} {...props}>
        <span className={styles.addIcon}>
          <Icon icon={Add} size={14} />
        </span>
        {children}
      </button>
    );
  },
);
