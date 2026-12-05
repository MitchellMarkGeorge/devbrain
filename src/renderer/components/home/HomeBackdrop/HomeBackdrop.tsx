import { forwardRef, type ComponentPropsWithoutRef, type CSSProperties } from 'react';
import { cn } from '../../lib/cn';
import { daylightAt, hourOf } from './daylight';
import styles from './HomeBackdrop.module.css';

export interface HomeBackdropProps extends ComponentPropsWithoutRef<'div'> {
  /** the time the light is drawn for: the page's clock, to the minute */
  now: Date;
}

/**
 * Home's background: a soft light behind the page that follows the time of day. A sun crosses the
 * top of the page from 5 AM to 10 PM, amber in the morning, blue in the afternoon and red in the
 * evening, over a wider sky; at night only a dim indigo is left. Both drift and breathe slowly.
 * It wraps Home's `PageContent` and fills the page, so the light stays put while the column
 * scrolls. The lights are the element's two pseudo-elements, so it adds nothing to the page but
 * itself: decoration only, with nothing to point at or read.
 */
export const HomeBackdrop = forwardRef<HTMLDivElement, HomeBackdropProps>(function HomeBackdrop(
  { now, className, style, children, ...props },
  ref,
) {
  const light = daylightAt(hourOf(now));
  const properties = {
    '--day-mix': `${light.mix * 100}%`,
    '--sun-x': `${light.sunX}%`,
    '--sun-width': `${light.sunWidth}%`,
    '--sun-from': `var(--swatch-${light.sunFrom})`,
    '--sun-to': `var(--swatch-${light.sunTo})`,
    '--sun-strength': `${light.sunStrength}%`,
    '--sky-from': `var(--swatch-${light.skyFrom})`,
    '--sky-to': `var(--swatch-${light.skyTo})`,
    '--sky-strength': `${light.skyStrength}%`,
  } as CSSProperties;
  return (
    <div
      ref={ref}
      data-slot="home-backdrop"
      className={cn(styles.backdrop, className)}
      style={{ ...properties, ...style }}
      {...props}
    >
      {children}
    </div>
  );
});
