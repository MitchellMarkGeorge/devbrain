import type { CSSProperties } from 'react';
import { cn } from '../../lib/cn';
import { cssColor, type Swatch } from '../../types';
import styles from './ProgressRing.module.css';

export interface ProgressRingProps {
  /** how many are done */
  value: number;
  /** out of how many */
  total: number;
  /** 12–14px in rows and pills (14 by default); larger for project progress on an overview */
  size?: number;
  /** the ring's width; defaults to an eighth of the size, at least 1.5px (the icons' stroke) */
  stroke?: number;
  /** the fill: a swatch name or a CSS colour; `status-in-progress` by default, `status-completed` for a project's in its rail */
  color?: Swatch | string;
  /**
   * sweeps up from empty as it is first drawn: for the one large ring of a page, never for the
   * small ones a list repeats
   */
  fillIn?: boolean;
  className?: string;
}

/**
 * Completion as a ring on a `progress-track` track: subtasks done in a row (always beside "3/4") and
 * project progress on the overview. It moves to a new value where it is. Names itself "3 of 4" for screen readers.
 */
export function ProgressRing({
  value,
  total,
  size = 14,
  stroke = Math.max(1.5, size / 8),
  color,
  fillIn = false,
  className,
}: ProgressRingProps) {
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const fraction = total > 0 ? Math.min(Math.max(value / total, 0), 1) : 0;
  const centre = size / 2;
  const style = {
    '--progress-ring-length': circumference,
    ...(color && { '--progress-ring-color': cssColor(color) }),
  } as CSSProperties;
  return (
    <svg
      className={cn(styles.ring, className)}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={`${value} of ${total}`}
      style={style}
    >
      <circle className={styles.track} cx={centre} cy={centre} r={r} strokeWidth={stroke} />
      {/* there at zero too, hidden (its round end would draw a dot), so the first one done moves it */}
      <circle
        className={styles.indicator}
        data-empty={fraction === 0 ? '' : undefined}
        data-fill-in={fillIn ? '' : undefined}
        cx={centre}
        cy={centre}
        r={r}
        strokeWidth={stroke}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - fraction)}
        transform={`rotate(-90 ${centre} ${centre})`}
      />
    </svg>
  );
}
