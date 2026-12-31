import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { DateTime } from 'luxon';
import { Meeting } from '../../ui/icons';
import type { Event } from '@common/types';
import { eventCountdown, eventTimeRange } from '../../event-text';
import { cn } from '../../lib/cn';
import { useFormat } from '../../lib/format';
import { isToday, resolveColor } from '../../types';
import { Button } from '../../ui/Button';
import { ColourBar } from '../../ui/ColourBar';
import styles from './HomeRow.module.css';

export interface HomeRowProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  /** the 16px glyph: a calendar's `ColourBar`, a project's folder */
  icon: ReactNode;
  /** the meeting or project, in `foreground-strong` */
  title: ReactNode;
  /** parts before `meta`: Join, a project's bar and "3/12" */
  children?: ReactNode;
  /** the date at the right, 12px in a 104px column: "Due Jul 1", "Due Dec 31, 2027", "On hold" */
  meta?: ReactNode;
  /** colours `meta`: `today` (`date-today`) or `overdue` (`date-overdue`) */
  metaTone?: 'today' | 'overdue';
  /** dims the row: tomorrow's first meeting */
  muted?: boolean;
  /** opens the item: a click on the row, or Enter on its title (the button that opens it) */
  onOpen?: () => void;
}

/**
 * The row's title: with `onOpen`, the button that opens the item, stretched over the row (its
 * `::after`), so a click anywhere on the row opens it, as does Enter or Space on the title; the
 * row's own buttons (Join) sit above the stretch, beside the title, never inside it.
 */
function RowTitle({ onOpen, children }: { onOpen?: () => void; children: ReactNode }) {
  if (!onOpen) return <span className={styles.title}>{children}</span>;
  return (
    <button type="button" className={cn(styles.title, styles.open)} onClick={onOpen}>
      {children}
    </button>
  );
}

/**
 * One of Home's rows for a project (a meeting is a `HomeMeetingRow`): a list's row, `row-height`
 * tall, 8px in, with a rounded hover; a 16px glyph, the title, then the row's own parts and a
 * quiet date at the right. Home's rows open, and don't select: the title is the button that opens
 * the item (`onOpen`), stretched over the row, so the row reads as that button and its parts.
 */
export const HomeRow = forwardRef<HTMLDivElement, HomeRowProps>(function HomeRow(
  { icon, title, children, meta, metaTone, muted, onOpen, className, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      data-muted={muted ? '' : undefined}
      data-openable={onOpen ? '' : undefined}
      className={cn(styles.row, className)}
      {...props}
    >
      <span className={styles.icon}>{icon}</span>
      <RowTitle onOpen={onOpen}>{title}</RowTitle>
      {children}
      {meta != null && (
        <span className={styles.meta} data-tone={metaTone}>
          {meta}
        </span>
      )}
    </div>
  );
});

export type HomeRowNoteProps = ComponentPropsWithoutRef<'span'>;

/** Quiet 12px text inside a `HomeRow`: a project's "3/12". */
export const HomeRowNote = forwardRef<HTMLSpanElement, HomeRowNoteProps>(function HomeRowNote(
  { className, ...props },
  ref,
) {
  return <span ref={ref} className={cn(styles.note, className)} {...props} />;
});

/** The fields of core's `Event` a meeting row reads; pass the event (or an occurrence) as it is. */
export type HomeMeetingData = Pick<
  Event,
  'title' | 'startAt' | 'endAt' | 'allDay' | 'meetingUrl' | 'color'
>;

export interface HomeMeetingRowProps extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'title' | 'children'
> {
  event: HomeMeetingData;
  /** the calendar's colour, for an event with none of its own */
  calendarColor?: string | null;
  /**
   * in place of the colour bar: the status icon of a task whose scheduled time is drawn among the
   * meetings
   */
  glyph?: ReactNode;
  /**
   * the next or current meeting: when it is counts down ("In 12m", "Now"), in `date-today` (amber)
   * within the hour and while it runs, as the calendar's up-next does, else in the title colour
   */
  current?: boolean;
  /** dims the row: tomorrow's first meeting */
  muted?: boolean;
  /**
   * shows Join (a default button), when the event has a meeting link: pass it on the next meeting
   * only, from 5 minutes before the start until the end
   */
  onJoin?: () => void;
  /** opens the meeting: a click on the row, or Enter on its title (the button that opens it) */
  onOpen?: () => void;
}

/**
 * A meeting in Home's Meetings section, drawn from core's `Event`, in columns that line up from
 * row to row: its start (another day's with its weekday), its calendar's colour as a short bar,
 * the title, and at the row's end when it is (its span; the `current` meeting counts down, amber
 * within the hour), with Join after it on the next one. Time scheduled for a task is drawn as one too, with the task's status
 * icon as its `glyph`.
 */
export const HomeMeetingRow = forwardRef<HTMLDivElement, HomeMeetingRowProps>(
  function HomeMeetingRow(
    { event, calendarColor, glyph, onJoin, current, muted, onOpen, className, ...props },
    ref,
  ) {
    // only the current meeting counts down; the others show a time of day
    const format = useFormat(current ? 'minute' : 'day');
    const color = resolveColor(event.color) ?? resolveColor(calendarColor, 'green');
    const today = isToday(event.startAt, format.now);
    const start = event.allDay ? 'All day' : format.formatTime(event.startAt);
    const time = today
      ? start
      : `${DateTime.fromJSDate(event.startAt).toLocaleString({ weekday: 'short' })} ${start}`;
    const countdown = current ? eventCountdown(event, format) : null;
    const when = countdown ? countdown.text : eventTimeRange(event, format);
    return (
      <div
        ref={ref}
        data-current={current ? '' : undefined}
        data-muted={muted ? '' : undefined}
        data-openable={onOpen ? '' : undefined}
        className={cn(styles.row, styles.meeting, className)}
        {...props}
      >
        <span className={styles.time}>{time}</span>
        <span className={styles.icon}>{glyph ?? <ColourBar color={color} />}</span>
        <RowTitle onOpen={onOpen}>{event.title}</RowTitle>
        <span className={styles.end}>
          <span className={styles.when} data-soon={countdown?.tone === 'soon' ? '' : undefined}>
            {event.allDay && !current ? null : when}
          </span>
          {onJoin && event.meetingUrl && (
            <Button size="sm" icon={Meeting} onClick={onJoin}>
              Join
            </Button>
          )}
        </span>
      </div>
    );
  },
);
