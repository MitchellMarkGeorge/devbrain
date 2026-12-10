import { forwardRef } from 'react';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Radio } from '@base-ui/react/radio';
import type { ThemeSetting } from '@common/types';
import { cn, mergeClassName } from '../../lib/cn';
import styles from './ThemePicker.module.css';

/** The three choices, in the order they're drawn. */
export const THEME_CHOICES: { value: ThemeSetting; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
];

export interface ThemePickerProps extends Omit<
  RadioGroup.Props<ThemeSetting>,
  'value' | 'defaultValue' | 'onValueChange'
> {
  value?: ThemeSetting;
  defaultValue?: ThemeSetting;
  onValueChange?: (value: ThemeSetting, details: RadioGroup.ChangeEventDetails) => void;
}

/** A window in one theme, over its canvas: a sidebar of three lines, and a panel of four. */
function Window({ theme }: { theme: 'dark' | 'light' }) {
  return (
    <span className={cn(styles.window, styles[theme])}>
      <span className={styles.side}>
        <span />
        <span />
        <span />
      </span>
      <span className={styles.panel}>
        <span />
        <span />
        <span />
        <span />
      </span>
    </span>
  );
}

/** The choice's preview: its theme's window, or for System the light one and the dark one, half each. */
function Preview({ theme }: { theme: ThemeSetting }) {
  return (
    <span className={cn(styles.preview, styles[theme])} aria-hidden>
      {theme === 'system' ? (
        <>
          <Window theme="light" />
          <Window theme="dark" />
        </>
      ) : (
        <Window theme={theme} />
      )}
    </span>
  );
}

/**
 * The theme as three small windows, Dark, Light and System, each drawn in that theme's canvas and
 * panel (System the light one on the left and the dark one on the right), its name under it; the current one ringed in the accent. A
 * radio group: the arrow keys move between them.
 */
export const ThemePicker = forwardRef<HTMLDivElement, ThemePickerProps>(function ThemePicker(
  { className, onValueChange, ...props },
  ref,
) {
  return (
    <RadioGroup<ThemeSetting>
      ref={ref}
      data-slot="theme-picker"
      aria-label="Theme"
      onValueChange={(value, details) => onValueChange?.(value, details)}
      className={mergeClassName(styles.group, className)}
      {...props}
    >
      {THEME_CHOICES.map(({ value, label }) => (
        <Radio.Root key={value} value={value} className={styles.choice}>
          <Preview theme={value} />
          {label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
});
