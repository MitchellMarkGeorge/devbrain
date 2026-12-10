import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import styles from './Status.module.css';

/**
 * How an integration or one of its accounts is doing: `ok` (syncing, green), `attention` (it needs
 * you: signed out, a key rejected; amber), `error` (it is failing; red), `off` (turned off; grey).
 */
export type StatusTone = 'ok' | 'attention' | 'error' | 'off';

export const statusVariants = cva(styles.status, {
  variants: {
    tone: {
      ok: styles.ok,
      attention: styles.attention,
      error: styles.error,
      off: styles.off,
    },
  },
  defaultVariants: { tone: 'ok' },
});

export interface StatusProps extends ComponentPropsWithoutRef<'span'> {
  tone?: StatusTone;
}

/**
 * A status at a row's end: a 6px dot in its tone's colour and a few words ("Synced 3 min ago",
 * "Signed out", "Off"), 12px, the words in the secondary grey (in the tone's colour when it
 * needs you or is failing).
 */
export const Status = forwardRef<HTMLSpanElement, StatusProps>(function Status(
  { tone, className, ...props },
  ref,
) {
  return (
    <span
      ref={ref}
      data-tone={tone ?? 'ok'}
      className={cn(statusVariants({ tone }), className)}
      {...props}
    />
  );
});
