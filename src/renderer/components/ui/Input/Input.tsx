import { forwardRef } from 'react';
import { Input as BaseInput } from '@base-ui/react/input';
import { SIZE } from '@renderer/styles/tokens';
import { cn, mergeClassName } from '../../lib/cn';
import { renderIcon, type IconSource } from '../Icon';
import styles from './Input.module.css';

export interface InputProps extends BaseInput.Props {
  /** draws the red edge; inside a `Field`, its `invalid` state does this */
  invalid?: boolean;
  /** a leading 14px icon in the secondary grey, for a search field (`icon={Search}`) */
  icon?: IconSource;
  /**
   * `bare`: a picker's search, part of the popover it is in: no box, 32px with a hairline under it
   * that runs to the popover's edges. `inline`: a value edited in place among a sheet's properties
   * (an event's location): 24px, 12px text, no box until pointed at or focused, then `hover`
   */
  variant?: 'default' | 'bare' | 'inline';
}

/**
 * A field on Base UI: a 28px rectangle, as it holds text. Put it in a `Field` for a label,
 * description and error. Task and note titles are not Inputs: they are plain text that edits in
 * place.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, icon, variant = 'default', ...props },
  ref,
) {
  const input = (
    <BaseInput
      ref={ref}
      data-slot="input"
      aria-invalid={invalid || undefined}
      className={mergeClassName(
        cn(styles.input, variant === 'bare' && styles.bare, variant === 'inline' && styles.inline),
        className,
      )}
      {...props}
    />
  );
  if (icon == null) return input;
  return (
    <span
      className={cn(
        styles.withIcon,
        variant === 'bare' && styles.bareWithIcon,
        variant === 'inline' && styles.inlineWithIcon,
      )}
    >
      {renderIcon(icon, SIZE['icon-button'])}
      {input}
    </span>
  );
});
