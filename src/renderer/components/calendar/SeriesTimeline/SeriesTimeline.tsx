import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { cn } from '../../lib/cn';
import { useFormat } from '../../lib/format';
import { resolveColor, type Swatch } from '../../types';
import styles from './SeriesTimeline.module.css';

/**
 * One meeting of a repeating event, as the series timeline lists it: which start it has in the
 * series, where it is now, and what links to it.
 */
export interface SeriesOccurrenceData {
  /** the start it has in the series, which names it (core's `originalStartAt`) */
  originalStartAt: Date;
  /** when it is: a moved meeting's own start, else `originalStartAt` */
  startAt: Date;
  /**
   * `cancelled`: deleted from the series, kept in the list for the note or tasks linked to it.
   * `detached`: the series no longer has a meeting at this start (its time changed since), but
   * something still links to it.
   */
  state?: 'cancelled' | 'detached';
  /** the meeting's own note, or null */
  note: { title: string } | null;
  /** the tasks linked to the meeting, and how many of them are still open */
  tasks: { total: number; open: number };
}

export interface SeriesTimelineProps extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'children' | 'color'
> {
  /** the series' meetings, newest first, as one page of them */
  occurrences: SeriesOccurrenceData[];
  /** the `originalStartAt` of the meeting the sheet shows, marked as current */
  current?: Date;
  /** the event's colour, filling the dot of a meeting that has a note */
  color?: Swatch | string | null;
  /** opens a meeting: a click on its row, or Enter */
  onOpen?: (occurrence: SeriesOccurrenceData) => void;
  /** loads the page before the oldest shown; "Show earlier" is left out without it */
  onShowEarlier?: () => void;
}

const DAY_MS = 86_400_000;
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

// whole local days from `now`'s day to `date`'s
function daysFrom(now: Date, date: Date): number {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((start(date) - start(now)) / DAY_MS);
}

/** "Today", "Tomorrow", "In 8 days", "Last week"…: how far a meeting is from `now`'s day */
export function meetingDistance(now: Date, date: Date): string {
  const days = daysFrom(now, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 1) return days < 14 ? `In ${days} days` : `In ${Math.round(days / 7)} weeks`;
  const ago = -days;
  if (ago < 7) return `${ago} days ago`;
  if (ago < 14) return 'Last week';
  if (ago < 60) return `${Math.round(ago / 7)} weeks ago`;
  return monthDay.format(date);
}

/**
 * A repeating event's meetings, newest first, in the event sheet's Series section: a row each
 * with its day ("TUE / Jun 23"), a dot on a rule (filled in the event's colour when the meeting
 * has a note, dashed while it is to come), the note's title or "No note", how far off it is, and
 * its task counts. The first meeting to come is marked **Next**; the one the sheet shows is
 * selected. A cancelled meeting is struck through and a detached one says so; both stay listed
 * for what links to them.
 */
export const SeriesTimeline = forwardRef<HTMLDivElement, SeriesTimelineProps>(
  function SeriesTimeline(
    { occurrences, current, color, onOpen, onShowEarlier, className, style, ...props },
    ref,
  ) {
    const { now } = useFormat('minute');
    const dot = resolveColor(color, 'indigo');
    // the first meeting from now on that will happen
    const next = [...occurrences]
      .reverse()
      .find((o) => o.state === undefined && o.startAt.getTime() >= now.getTime());
    return (
      <div
        ref={ref}
        className={cn(styles.timeline, className)}
        style={{ ...style, ['--series-dot' as string]: dot }}
        data-testid="series-timeline"
        {...props}
      >
        <ol className={styles.list}>
          {occurrences.map((o) => {
            const future = o.startAt.getTime() >= now.getTime();
            const isCurrent = current?.getTime() === o.originalStartAt.getTime();
            const moved = o.startAt.getTime() !== o.originalStartAt.getTime();
            const title =
              o.state === 'cancelled'
                ? 'Cancelled'
                : (o.note?.title ?? (future ? 'No note yet' : 'No note'));
            const sub = [
              meetingDistance(now, o.startAt),
              moved && `Moved to ${dayLabel.format(o.startAt)}`,
              o.state === 'detached' && 'No longer in the series',
            ].filter(Boolean);
            return (
              <li key={o.originalStartAt.getTime()}>
                <button
                  type="button"
                  className={styles.row}
                  aria-current={isCurrent ? 'true' : undefined}
                  data-note={o.note ? '' : undefined}
                  data-future={future ? '' : undefined}
                  data-state={o.state}
                  onClick={() => onOpen?.(o)}
                >
                  <span className={styles.date}>
                    <span className={styles.weekday}>{weekday.format(o.originalStartAt)}</span>
                    {monthDay.format(o.originalStartAt)}
                  </span>
                  <span className={styles.dot} aria-hidden />
                  <span className={styles.main}>
                    <span className={styles.title}>{title}</span>
                    <span className={styles.sub}>
                      {o === next && <span className={styles.next}>Next</span>}
                      {sub.join(' · ')}
                    </span>
                  </span>
                  {o.tasks.total > 0 && (
                    <span className={styles.counts}>
                      <span className={styles.count}>
                        {o.tasks.total} {o.tasks.total === 1 ? 'task' : 'tasks'}
                      </span>
                      {o.tasks.open > 0 && (
                        <span className={cn(styles.count, styles.open)}>{o.tasks.open} open</span>
                      )}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
        {onShowEarlier && (
          <button type="button" className={styles.earlier} onClick={onShowEarlier}>
            Show earlier
          </button>
        )}
      </div>
    );
  },
);
