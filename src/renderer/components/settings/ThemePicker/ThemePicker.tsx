import { forwardRef, useId, type CSSProperties } from 'react';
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

/** A line's length, as a share of the column it sits in (`--f` in the stylesheet). */
const share = (f: number) => ({ '--f': f }) as CSSProperties;

/*
 * The preview is 84px high and as wide as its column. Its lines and gaps keep their size; the
 * sidebar and the panel take their share of the width (the geometry that depends on it is set in
 * the stylesheet), so a wider column draws longer lines, not bigger ones.
 */
const PAD = 6;
const LINE = 3;

/** A window in one theme: its canvas, a sidebar of three lines, and a panel of four. */
function Window({ theme }: { theme: 'dark' | 'light' }) {
  return (
    <g className={styles[theme]}>
      <rect className={styles.canvas} width="100%" height="100%" rx={8} />
      {[1, 0.8, 0.6].map((f, i) => (
        <rect
          key={i}
          className={cn(styles.line, styles.sideLine)}
          style={share(f)}
          x={PAD + 2}
          y={PAD + 5 + i * (LINE + 5)}
          height={LINE}
          rx={LINE / 2}
        />
      ))}
      <rect className={styles.panel} y={PAD} rx={6} />
      {[0.45, 1, 1, 0.7].map((f, i) => (
        <rect
          key={i}
          className={cn(styles.line, styles.panelLine, i === 0 && styles.title)}
          style={share(f)}
          y={PAD + 9 + i * (LINE + 6)}
          height={LINE}
          rx={LINE / 2}
        />
      ))}
    </g>
  );
}

/**
 * The choice's preview: its theme's window, or for System the Light window's left half beside the
 * Dark one's right half. Its edge is drawn last, over the window.
 */
function Preview({ theme }: { theme: ThemeSetting }) {
  const id = useId();
  return (
    <svg className={styles.preview} aria-hidden>
      {theme === 'system' ? (
        <>
          <clipPath id={`${id}-left`}>
            <rect width="50%" height="100%" />
          </clipPath>
          <clipPath id={`${id}-right`}>
            <rect x="50%" width="50%" height="100%" />
          </clipPath>
          <g clipPath={`url(#${id}-left)`}>
            <Window theme="light" />
          </g>
          <g clipPath={`url(#${id}-right)`}>
            <Window theme="dark" />
          </g>
        </>
      ) : (
        <Window theme={theme} />
      )}
      <rect className={styles.edge} x={0.5} y={0.5} rx={7.5} />
    </svg>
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
