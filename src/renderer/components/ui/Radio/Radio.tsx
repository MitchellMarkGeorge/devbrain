import { forwardRef, type ReactNode } from 'react';
import { Radio as BaseRadio } from '@base-ui/react/radio';
import { RadioGroup as BaseRadioGroup } from '@base-ui/react/radio-group';
import { mergeClassName } from '../../lib/cn';
import styles from './Radio.module.css';

export type RadioGroupProps<Value extends string = string> = BaseRadioGroup.Props<Value>;

/**
 * One choice from a few, each a `Radio` with its label. Name the group with `aria-label` or a
 * heading's `aria-labelledby`.
 */
export function RadioGroup<Value extends string = string>({
  className,
  ...props
}: RadioGroupProps<Value>) {
  return (
    <BaseRadioGroup<Value>
      data-slot="radio-group"
      className={mergeClassName(styles.group, className)}
      {...props}
    />
  );
}

export interface RadioProps extends BaseRadio.Root.Props {
  /** a visible label to the right; without one, give the radio an `aria-label` */
  children?: ReactNode;
}

/**
 * A radio: the checkbox's round twin, 16px. Its edge rests subdued and comes up on hover and
 * focus; chosen, it fills with the primary's ink and a 6px dot.
 */
export const Radio = forwardRef<HTMLElement, RadioProps>(function Radio(
  { className, children, ...props },
  ref,
) {
  const radio = (
    <BaseRadio.Root
      ref={ref}
      data-slot="radio"
      className={mergeClassName(styles.radio, className)}
      {...props}
    >
      <BaseRadio.Indicator className={styles.dot} />
    </BaseRadio.Root>
  );
  if (children == null) return radio;
  return (
    <label className={styles.label}>
      {radio}
      {children}
    </label>
  );
});
