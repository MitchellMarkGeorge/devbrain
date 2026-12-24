import { forwardRef, useEffect, useRef, type ComponentPropsWithoutRef } from 'react';
import { Toolbar } from '@base-ui/react/toolbar';
import { Enter, LinkTo, Open, Unlink } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { FormatToolbarButton, FormatToolbarSeparator } from '../FormatToolbar';
import { Icon } from '../../ui/Icon';
import styles from './LinkToolbar.module.css';

export interface LinkToolbarProps extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'onSubmit' | 'defaultValue'
> {
  /** the link's address; empty for a new link */
  value: string;
  onValueChange?: (value: string) => void;
  /** Enter in the field: applies the link */
  onSubmit?: (value: string) => void;
  /** opens the link in the browser (shown once there is a link) */
  onOpenLink?: () => void;
  /** removes the link from the text, keeping the text */
  onRemove?: () => void;
  /** focuses the field when it opens */
  autoFocus?: boolean;
  placeholder?: string;
}

/**
 * The link editor, 340px wide, 4px under the link or the selection. Empty, it is a field
 * ("Paste or type a link…") with ↵ to apply; with a link, the address (cut with "…") then
 * Open link and Remove link.
 */
export const LinkToolbar = forwardRef<HTMLDivElement, LinkToolbarProps>(function LinkToolbar(
  {
    value,
    onValueChange,
    onSubmit,
    onOpenLink,
    onRemove,
    autoFocus,
    placeholder = 'Paste or type a link…',
    className,
    ...props
  },
  ref,
) {
  const filled = value.length > 0;
  // Focused without scrolling to it: the editor places the toolbar after it is drawn, and until
  // then it sits where the page would scroll to (the end of the text), away from the link.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
    // when it opens only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Toolbar.Root
      ref={ref}
      aria-label="Link"
      className={cn(styles.toolbar, className)}
      data-state={filled ? 'filled' : 'empty'}
      {...props}
    >
      <label className={styles.field}>
        <Icon icon={LinkTo} size={16} className={styles.icon} />
        <Toolbar.Input
          className={styles.input}
          value={value}
          placeholder={placeholder}
          aria-label="Link address"
          ref={input}
          onChange={(event) => onValueChange?.(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onSubmit?.(value);
            }
          }}
        />
        {!filled && (
          // a hint beside the field, drawn only: Enter applies the link
          <kbd className={styles.enter} aria-hidden>
            <Icon icon={Enter} size={12} />
          </kbd>
        )}
      </label>
      {filled && (
        <>
          <FormatToolbarSeparator />
          <FormatToolbarButton icon={Open} label="Open link" onClick={onOpenLink} />
          <FormatToolbarButton icon={Unlink} label="Remove link" onClick={onRemove} />
        </>
      )}
    </Toolbar.Root>
  );
});
