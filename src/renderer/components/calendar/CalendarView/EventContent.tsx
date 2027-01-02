import { type EventDisplayInfo } from '@fullcalendar/react';
import { cn } from '../../lib/cn';
import { ColourBar } from '../../ui/ColourBar';
import { Icon } from '../../ui/Icon';
import { Add, Close } from '../../ui/icons';
import { TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import { AllDayEvent, EventBlock } from '../EventBlock';
import {
  formatBriefTime,
  formatShortTime,
  formatTimeRange,
  type TimeFormat,
} from '../calendar-events';
import styles from './CalendarView.module.css';
import { CalendarViewEventProps } from './types';

export function EventContent({
  arg,
  timeFormat,
  removeLabel,
}: {
  arg: EventDisplayInfo;
  timeFormat: TimeFormat;
  /** the item has a × that removes it, named this */
  removeLabel?: string | false;
}) {
  const { event } = arg;
  const hints = event.extendedProps as CalendarViewEventProps;
  const color = arg.color || undefined;
  const neutral = hints.kind === 'out-of-office' || hints.kind === 'focus';
  const start = event.start!;
  const end = event.end ?? new Date(start.getTime() + 60 * 60 * 1000);

  const task = hints.kind === 'task';
  const closed =
    task && (hints.status === TaskStatus.COMPLETED || hints.status === TaskStatus.CANCELLED);

  // A timed item drawn across its days says when it starts, after its title, where its first day
  // is drawn ("DE - Boxing Day, 6 PM"), as Google Calendar does: it is not the whole of that day.
  // A part of it that began before the days shown has no start to name
  const chipTitle =
    hints.timed && arg.isStart
      ? `${event.title}, ${formatBriefTime(hints.timed.start, timeFormat)}`
      : event.title;

  // an all-day event in the month: its chip, in its colour, across the days it lasts (a week's
  // part of it each week); a task due that day stays a line
  if (arg.view.type === 'dayGridMonth' && event.allDay && !task) {
    return (
      <AllDayEvent
        title={chipTitle}
        color={color}
        kind={hints.kind === 'out-of-office' ? 'out-of-office' : 'event'}
        tabIndex={-1}
        className={cn(styles.chip, styles.monthChip)}
      />
    );
  }

  if (arg.view.type === 'dayGridMonth') {
    return (
      <span
        className={cn(
          styles.line,
          hints.tentative && styles.tentative,
          neutral && styles.neutral,
          closed && styles.closed,
        )}
      >
        {task ? (
          <StatusIcon status={hints.status ?? TaskStatus.NOT_STARTED} size={12} />
        ) : (
          <ColourBar color={neutral ? 'var(--muted-foreground)' : color} />
        )}
        {!event.allDay && arg.isStart && (
          <span className={styles.lineTime}>{formatShortTime(start, timeFormat)}</span>
        )}
        {/* a cell is narrow, so most titles are cut: the whole one shows on hover */}
        <span className={styles.lineTitle} title={event.title}>
          {event.title}
        </span>
      </span>
    );
  }

  // a time offered: a dashed outline, "+", what taking it does and its hours
  if (hints.suggested && !event.allDay) {
    return (
      <span className={styles.suggested}>
        <Icon icon={Add} size={12} />
        <span className={styles.suggestedText}>
          <span className={styles.suggestedTitle}>{event.title}</span>
          {!arg.isShort && (
            <span className={styles.suggestedTime}>{formatTimeRange(start, end, timeFormat)}</span>
          )}
        </span>
      </span>
    );
  }

  if (event.allDay && task) {
    return (
      <AllDayEvent
        title={event.title}
        kind="task"
        status={hints.status}
        tabIndex={-1}
        className={styles.chip}
      />
    );
  }

  if (event.allDay) {
    return (
      <AllDayEvent
        title={chipTitle}
        color={color}
        kind={hints.kind === 'out-of-office' ? 'out-of-office' : 'event'}
        tabIndex={-1}
        className={styles.chip}
      />
    );
  }

  // by the height of what is drawn, which for an event that lasts past midnight is each day's
  // part of it, not the whole event
  const compact = arg.isShort;
  const range = formatTimeRange(start, end, timeFormat);
  const block = (
    <EventBlock
      title={event.title}
      time={compact ? undefined : range}
      color={color}
      kind={hints.kind === 'out-of-office' ? 'focus' : (hints.kind ?? 'event')}
      status={hints.status}
      tentative={hints.tentative}
      meeting={!compact && hints.meeting}
      size={compact ? 'compact' : 'default'}
      tabIndex={-1}
      className={styles.block}
    />
  );
  if (!removeLabel) return block;
  return (
    <>
      {block}
      <button
        type="button"
        className={styles.remove}
        data-event-remove=""
        aria-label={removeLabel}
        title={removeLabel}
      >
        <Icon icon={Close} size={12} />
      </button>
    </>
  );
}
