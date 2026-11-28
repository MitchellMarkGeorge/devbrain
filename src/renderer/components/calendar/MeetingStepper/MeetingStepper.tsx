import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useFormat } from '../../lib/format';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { meetingDistance } from '../SeriesTimeline';
import styles from './MeetingStepper.module.css';

export interface MeetingStepperProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  /** when the meeting shown is (a moved meeting's own start) */
  startAt: Date;
  /** it is the series' next meeting: "Next" leads the hint */
  next?: boolean;
  /** it was cancelled: the date is struck through */
  cancelled?: boolean;
  /** shows the meeting before; the button is disabled without it */
  onPrevious?: () => void;
  /** shows the meeting after; the button is disabled without it */
  onNext?: () => void;
  /** the popover the date opens: the series' meetings (a `SeriesTimeline`) */
  menu?: ReactNode;
  /** the popover is open, for pictures of it */
  defaultMenuOpen?: boolean;
}

const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

/**
 * Which meeting of a repeating event the event sheet shows, under its title: the previous and
 * next buttons either side of the meeting's day ("Tue, Jun 23") and how far off it is ("Next ·
 * Tomorrow"). The day opens the series' meetings in a popover, to go to any of them.
 */
export const MeetingStepper = forwardRef<HTMLDivElement, MeetingStepperProps>(
  function MeetingStepper(
    { startAt, next, cancelled, onPrevious, onNext, menu, defaultMenuOpen, className, ...props },
    ref,
  ) {
    const { now } = useFormat('minute');
    const label = (
      <>
        <span className={cn(styles.day, cancelled && styles.cancelled)}>
          {dayLabel.format(startAt)}
        </span>
        <span className={styles.hint}>
          {next && <span className={styles.next}>Next</span>}
          {cancelled ? 'Cancelled' : meetingDistance(now, startAt)}
        </span>
      </>
    );
    return (
      <div
        ref={ref}
        className={cn(styles.stepper, className)}
        data-testid="meeting-stepper"
        {...props}
      >
        <IconButton
          size="xs"
          tone="muted"
          icon={ChevronLeft}
          label="Previous meeting"
          disabled={!onPrevious}
          onClick={onPrevious}
        />
        {menu ? (
          <Popover defaultOpen={defaultMenuOpen}>
            <PopoverTrigger
              render={<button type="button" className={cn(styles.label, styles.trigger)} />}
            >
              {label}
              <Icon icon={ChevronDown} size={14} className={styles.chevron} />
            </PopoverTrigger>
            <PopoverContent size="auto" align="center" className={styles.menu}>
              {menu}
            </PopoverContent>
          </Popover>
        ) : (
          <div className={styles.label}>{label}</div>
        )}
        <IconButton
          size="xs"
          tone="muted"
          icon={ChevronRight}
          label="Next meeting"
          disabled={!onNext}
          onClick={onNext}
        />
      </div>
    );
  },
);
