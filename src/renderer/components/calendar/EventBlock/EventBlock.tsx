import { forwardRef, type ComponentPropsWithoutRef, type CSSProperties } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { cva, type VariantProps } from 'class-variance-authority';
import { Meeting } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import { StatusIcon } from '../../entities/StatusIcon';
import { TaskStatus } from '@common/types';
import { cssColor, type Swatch } from '../../types';
import styles from './EventBlock.module.css';

/**
 * What a block on the time grid is: a calendar `event` (the calendar's colour bar), a `task`
 * scheduled on the grid (its status icon), or `focus` time (a neutral bar and a dashed outline).
 */
export type EventBlockKind = 'event' | 'task' | 'focus';

export const eventBlockVariants = cva(styles.block, {
  variants: {
    /** `compact` puts the title and time on one line, for blocks under about 40px (30 minutes) */
    size: { default: undefined, compact: styles.compact },
    kind: { event: undefined, task: styles.task, focus: styles.focus },
    /** you answered "maybe": a dashed outline at 70% */
    tentative: { true: styles.tentative },
  },
  defaultVariants: { size: 'default', kind: 'event' },
});

export interface EventBlockProps
  extends
    Omit<useRender.ComponentProps<'div'>, 'title'>,
    Omit<VariantProps<typeof eventBlockVariants>, 'tentative'> {
  title: string;
  /** "9:00 – 9:30 AM"; a tentative event's ends with "Maybe" after a gap */
  time?: string;
  /** the calendar's colour: a swatch name or a CSS colour (`event` only) */
  color?: Swatch | string;
  /** a scheduled task's status (`task` only): its icon, and a closed one's title in the secondary grey */
  status?: TaskStatus;
  /** shows the video icon: the event has a meeting link */
  meeting?: boolean;
  tentative?: boolean;
  /**
   * draws a state without the pointer: `hover` (the tint deepens), `selected` (its card is open:
   * the hover look, lifted off the grid by `shadow-lift`, no ring). The grid sets `selected` itself
   */
  appearance?: 'hover' | 'selected';
}

/**
 * A block on the day and week grid: an event as its calendar's colour, a soft tint (16% over the
 * panel) with the colour's 3px bar at its start and no outline; a task scheduled on the grid on the
 * control surface with its status; focus time on `muted` with a dashed edge. Then the title and,
 * when there's room, the time and a meeting's camera. The grid positions it
 * (`style={{ top, height }}`): 48px per hour, 2px shorter than its slot.
 */
export const EventBlock = forwardRef<HTMLDivElement, EventBlockProps>(function EventBlock(
  {
    title,
    time,
    color,
    status = TaskStatus.NOT_STARTED,
    meeting,
    size,
    kind,
    tentative,
    appearance,
    render,
    ...props
  },
  ref,
) {
  const k = kind ?? 'event';
  return useRender({
    ref,
    defaultTagName: 'div',
    render,
    props: mergeProps<'div'>(
      {
        className: cn(
          eventBlockVariants({ size, kind: k, tentative: tentative ?? false }),
          // time scheduled for a task that is now completed or cancelled: its title greys
          k === 'task' &&
            (status === TaskStatus.COMPLETED || status === TaskStatus.CANCELLED) &&
            styles.closedTask,
        ),
        // an event's calendar colour: its bar, and the tint of its ground and outline
        style: k === 'event' ? ({ '--event-color': cssColor(color) } as CSSProperties) : undefined,
        tabIndex: 0,
        'data-kind': k,
        'data-state': appearance,
        children: (
          <>
            {k === 'task' ? (
              <StatusIcon status={status} size={12} className={styles.glyph} />
            ) : (
              <span className={styles.bar} />
            )}
            <div className={styles.body}>
              <div className={styles.title}>{title}</div>
              {(time != null || meeting) && (
                <div className={styles.time}>
                  {time != null && <span className={styles.timeText}>{time}</span>}
                  {time != null && tentative && <span className={styles.maybe}>Maybe</span>}
                  {meeting && <Icon icon={Meeting} size={12} label="Has a meeting link" />}
                </div>
              )}
            </div>
          </>
        ),
      } as object,
      props,
    ),
  });
});

export const allDayEventVariants = cva(styles.allDay, {
  variants: {
    /**
     * `out-of-office`: a neutral `muted` chip with a grey bar and `muted-foreground` label; `task`:
     * a task due that day, a pill on the control surface with its status
     */
    kind: { event: undefined, 'out-of-office': styles.outOfOffice, task: styles.allDayTask },
  },
  defaultVariants: { kind: 'event' },
});

export interface AllDayEventProps
  extends Omit<useRender.ComponentProps<'div'>, 'title'>, VariantProps<typeof allDayEventVariants> {
  title: string;
  /** the calendar's colour: a swatch name or any CSS colour (a synced calendar's `#rrggbb`) */
  color?: Swatch | string;
  /** a task's status (`task` only): its icon, and a closed one's title in the secondary grey */
  status?: TaskStatus;
  /** draws a state without the pointer: `selected` (its card is open), as `EventBlock`'s */
  appearance?: 'hover' | 'selected';
}

/**
 * An all-day item in the grid's all-day row, 22px: an event as the calendar's colour, the same soft
 * tint as a block's with its bar, spanning the days it covers; a task due that day as a pill on the
 * control surface with its status. The grid positions it.
 */
export const AllDayEvent = forwardRef<HTMLDivElement, AllDayEventProps>(function AllDayEvent(
  { title, color = 'green', kind, status = TaskStatus.NOT_STARTED, appearance, render, ...props },
  ref,
) {
  const closed = status === TaskStatus.COMPLETED || status === TaskStatus.CANCELLED;
  return useRender({
    ref,
    defaultTagName: 'div',
    render,
    props: mergeProps<'div'>(
      {
        className: cn(allDayEventVariants({ kind }), kind === 'task' && closed && styles.closed),
        tabIndex: 0,
        'data-kind': kind ?? 'event',
        'data-state': appearance,
        style:
          kind === 'task' ? undefined : ({ '--event-color': cssColor(color) } as CSSProperties),
        children: (
          <>
            {kind === 'task' ? (
              <StatusIcon status={status} size={12} />
            ) : (
              <span className={styles.bar} />
            )}
            <span className={styles.chipTitle}>{title}</span>
          </>
        ),
      } as object,
      props,
    ),
  });
});

export const nowIndicatorVariants = cva(styles.now, {
  variants: { dot: { true: styles.withDot } },
  defaultVariants: { dot: true },
});

export interface NowIndicatorProps
  extends ComponentPropsWithoutRef<'div'>, VariantProps<typeof nowIndicatorVariants> {}

/**
 * Now: a 2px red line (`now-indicator`) across today's column, an 8px dot centred on the column's
 * start; the grid positions it.
 */
export function NowIndicator({ dot, className, ...props }: NowIndicatorProps) {
  return (
    <div role="presentation" className={cn(nowIndicatorVariants({ dot }), className)} {...props} />
  );
}
