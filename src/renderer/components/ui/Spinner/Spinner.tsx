import { forwardRef, type ComponentPropsWithoutRef, type CSSProperties } from 'react';
import { cn } from '../../lib/cn';
import styles from './Spinner.module.css';

export interface SpinnerProps extends Omit<ComponentPropsWithoutRef<'span'>, 'children'> {
  /** its width and height, 16px or 20px; 16 by default */
  size?: 16 | 20;
  /**
   * what is being waited for, for screen readers ("Signing in"); leave it out where the words
   * beside the spinner already say it, and it is hidden from them
   */
  label?: string;
}

/**
 * Something is under way and its end can't be told: a faint ring (the text's colour at 20%) with a
 * quarter of it in the text's colour, turning once every `duration-spin`. Under reduced motion it stands
 * still, so say what is being waited for beside it.
 */
export const Spinner = forwardRef<HTMLSpanElement, SpinnerProps>(function Spinner(
  { size = 16, label, className, style, ...props },
  ref,
) {
  return (
    <span
      ref={ref}
      className={cn(styles.spinner, className)}
      style={{ '--spinner-size': `${size}px`, ...style } as CSSProperties}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      {...props}
    />
  );
});
