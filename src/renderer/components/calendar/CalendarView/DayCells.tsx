import { type DayCellInfo, type DayHeaderInfo } from '@fullcalendar/react';
// FullCalendar's layout only; everything it looks like comes from the classes below
import { cn } from '../../lib/cn';
import styles from './CalendarView.module.css';

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });

export function DayHeader({ arg }: { arg: DayHeaderInfo }) {
  const weekday = <span className={styles.weekday}>{WEEKDAY.format(arg.date)}</span>;
  if (arg.view.type === 'dayGridMonth') return weekday;
  return (
    <span className={styles.dayHead}>
      {weekday}
      <span className={cn(styles.date, arg.isToday && styles.today)}>{arg.date.getDate()}</span>
    </span>
  );
}

export function DayNumber({ arg }: { arg: DayCellInfo }) {
  if (arg.view.type !== 'dayGridMonth') return null;
  // `arg.date` is FullCalendar's own marker (the local date written as UTC): use its text
  return (
    <span
      className={cn(styles.dayNumber, arg.isToday && styles.today, arg.isOther && styles.outside)}
    >
      {arg.dayNumberText}
    </span>
  );
}
