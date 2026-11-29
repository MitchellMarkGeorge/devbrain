import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn';
import { ColourBar } from '../../ui/ColourBar';
import { Icon } from '../../ui/Icon';
import { resolveColor, type Swatch } from '../../types';
import styles from './SeriesStrip.module.css';

export interface SeriesStripProps extends Omit<ComponentPropsWithoutRef<'button'>, 'color'> {
  /** the series' title */
  title: string;
  /** how it repeats, as the sheet's Repeats row words it: "Every week on Tuesday" */
  repeats: string;
  /** when its meetings are: "10:30 – 11:00 AM" */
  times?: string;
  /** the event's colour, or else its calendar's */
  color?: Swatch | string | null;
}

/**
 * The series one meeting of a repeating event belongs to, in that meeting's sheet where the
 * Repeats row would be: the event's colour bar, its title, and how it repeats and when ("Every
 * week on Tuesday · 10:30 – 11:00 AM"), then a chevron. It opens the series in the sheet, where
 * its own note and tasks are: what carries over from one meeting to the next. A button with the
 * `edge` outline, like the note sheet's strip over a meeting.
 */
export const SeriesStrip = forwardRef<HTMLButtonElement, SeriesStripProps>(function SeriesStrip(
  { title, repeats, times, color, className, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(styles.strip, className)}
      data-testid="series-strip"
      {...props}
    >
      <ColourBar color={resolveColor(color, 'blue')!} height={32} />
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        <span className={styles.meta}>{times ? `${repeats} · ${times}` : repeats}</span>
      </span>
      <span className={styles.label}>Series</span>
      <Icon icon={ChevronRight} size={16} className={styles.chevron} />
    </button>
  );
});
