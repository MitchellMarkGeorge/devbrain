import { forwardRef, useId } from 'react';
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

/*
 * The preview is drawn at 194 × 84, the size of a window when the three fill Preferences' row, and
 * scales with the column. The canvas has 6px round it; the sidebar takes 26% of what's left, then
 * a 4px gap and the panel.
 */
const W = 194;
const H = 84;
const PAD = 6;
const SIDE = (W - PAD * 2) * 0.26;
const PANEL_X = PAD + SIDE + 4;
const PANEL_W = W - PAD - PANEL_X;
const LINE = 3;

/** A window in one theme: its canvas, a sidebar of three lines, and a panel of four. */
function Window({ theme }: { theme: 'dark' | 'light' }) {
  const sideW = SIDE - 4;
  const panelLineW = PANEL_W - 16;
  return (
    <g className={styles[theme]}>
      <rect className={styles.canvas} width={W} height={H} rx={8} />
      {[1, 0.8, 0.6].map((width, i) => (
        <rect
          key={i}
          className={styles.line}
          x={PAD + 2}
          y={PAD + 5 + i * (LINE + 5)}
          width={sideW * width}
          height={LINE}
          rx={LINE / 2}
        />
      ))}
      <rect
        className={styles.panel}
        x={PANEL_X}
        y={PAD}
        width={PANEL_W}
        height={H - PAD * 2}
        rx={6}
      />
      {[0.45, 1, 1, 0.7].map((width, i) => (
        <rect
          key={i}
          className={cn(styles.line, i === 0 && styles.title)}
          x={PANEL_X + 8}
          y={PAD + 9 + i * (LINE + 6)}
          width={panelLineW * width}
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
    <svg className={styles.preview} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      {theme === 'system' ? (
        <>
          <clipPath id={`${id}-left`}>
            <rect width={W / 2} height={H} />
          </clipPath>
          <clipPath id={`${id}-right`}>
            <rect x={W / 2} width={W / 2} height={H} />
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
      <rect className={styles.edge} x={0.5} y={0.5} width={W - 1} height={H - 1} rx={7.5} />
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
