import { forwardRef } from 'react';
import { Input as BaseInput } from '@base-ui/react/input';
import { SIZE } from '@renderer/styles/tokens';
import { mergeClassName } from '../../lib/cn';
import { renderIcon, type IconSource } from '../Icon';
import styles from './Input.module.css';

export interface InputProps extends BaseInput.Props {
  /** draws the red edge; inside a `Field`, its `invalid` state does this */
  invalid?: boolean;
  /** a leading 14px icon in the secondary grey, for a search field (`icon={Search}`) */
  icon?: IconSource;
}

/**
 * A field on Base UI: a 28px rectangle, as it holds text. Put it in a `Field` for a label,
 * description and error. Task and note titles are not Inputs: they are plain text that edits in
 * place.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, icon, ...props },
  ref,
) {
  const input = (
    <BaseInput
      ref={ref}
      data-slot="input"
      aria-invalid={invalid || undefined}
      className={mergeClassName(styles.input, className)}
      {...props}
    />
  );
  if (icon == null) return input;
  return (
    <span className={styles.withIcon}>
      {renderIcon(icon, SIZE['icon-button'])}
      {input}
    </span>
  );
});
