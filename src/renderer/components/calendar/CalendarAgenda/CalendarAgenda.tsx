import { forwardRef, useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Time, DragHandle } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { ColourBar } from '../../ui/ColourBar';
import { Icon } from '../../ui/Icon';
import { StatusIcon } from '../../entities/StatusIcon';
import type { Event, Task } from '@common/types';
import { useFormat } from '../../lib/format';
import { resolveColor } from '../../types';
import styles from './CalendarAgenda.module.css';

export interface CalendarAgendaProps extends Omit<ComponentPropsWithoutRef<'section'>, 'title'> {
  /** the day ("Today", "Wed, Jun 24"), or a group of "To schedule" ("Overdue", "This week") */
  title: ReactNode;
  /** how many it holds, after the title in the regular weight */
  count?: number;
  /** `overdue`: the title in the overdue red ("To schedule"'s Overdue) */
  tone?: 'overdue';
}

/**
 * A list of the calendar's items under a small heading: a day's events and due tasks, or a group
 * of the tasks "To schedule" lists.
 */
export const CalendarAgenda = forwardRef<HTMLElement, CalendarAgendaProps>(function CalendarAgenda(
  { title, count, tone, className, children, ...props },
  ref,
) {
  const id = useId();
  return (
    <section ref={ref} aria-labelledby={id} className={cn(styles.agenda, className)} {...props}>
      <h3 id={id} className={cn(styles.heading, tone === 'overdue' && styles.overdue)}>
        {title}
        {count != null && <span className={styles.count}>{count}</span>}
      </h3>
      <ul className={styles.list}>{children}</ul>
    </section>
  );
});

/** The fields of core's `Event` an agenda line reads. */
export type AgendaEventData = Pick<Event, 'title' | 'startAt' | 'endAt' | 'allDay' | 'color'>;

/** The fields of core's `Task` an agenda line reads: a task due that day. */
export type AgendaTaskData = Pick<Task, 'title' | 'status' | 'dueDate'>;

export type CalendarAgendaItemProps = Omit<ComponentPropsWithoutRef<'li'>, 'title'> &
  (
    | {
        /** an event (or an occurrence of a series) that day: its colour bar and its start */
        event: AgendaEventData;
        /** the calendar's colour, for an event with none of its own */
        calendarColor?: string | null;
        task?: never;
        detail?: never;
        detailKind?: never;
        dragId?: never;
        due?: never;
        pill?: never;
      }
    | {
        /** a task due that day: its status icon and "Due" */
        task: AgendaTaskData;
        event?: never;
        calendarColor?: never;
        /**
         * what the task is waiting on, or when it is scheduled ("Due Jun 30", "Today, 2:00 PM"):
         * drawn under the title, which then has the row's width, in place of "Due"
         */
        detail?: ReactNode;
        /**
         * `overdue` draws the detail (or `due`) in the overdue red; `scheduled` puts a clock by the
         * detail
         */
        detailKind?: 'overdue' | 'scheduled';
        /**
         * one line, as "To schedule" lists a task: when it's due ("Jun 18", "Today", "Thu") at the
         * row's end, in a column of its own; in place of `detail`
         */
        due?: ReactNode;
        /** a pill after the title on the one-line row: the task's `SourcePill size="sm"` with its key */
        pill?: ReactNode;
        /**
         * the row can be dragged onto a `CalendarView` (see `useCalendarDragSource`): a grip on
         * hover, and the id the view's `onDrop` is given
         */
        dragId?: string;
      }
  );

/**
 * One line of the agenda, drawn from core's `Event` or `Task`: the event's colour bar (or the
 * task's status icon), the title, and when the event starts ("9:00 AM", "All day") or "Due". A
 * task given a `detail` is two rows: the title, then the detail under it; one given `due` is one
 * line, as "To schedule" lists it: its status, title, key and due date.
 */
export const CalendarAgendaItem = forwardRef<HTMLLIElement, CalendarAgendaItemProps>(
  function CalendarAgendaItem(
    { event, task, calendarColor, detail, detailKind, dragId, due, pill, className, ...props },
    ref,
  ) {
    const format = useFormat();
    let glyph: ReactNode;
    let time: string;
    if (task) {
      glyph = <StatusIcon status={task.status} size={14} />;
      time = 'Due';
    } else {
      const color = resolveColor(event.color) ?? resolveColor(calendarColor, 'green');
      glyph = <ColourBar color={color} />;
      time = event.allDay ? 'All day' : format.formatTime(event.startAt);
    }
    const title = (task ?? event).title;
    const drag =
      task && dragId != null
        ? {
            'data-calendar-drag': dragId,
            'data-calendar-drag-title': title,
            'data-calendar-drag-status': task.status,
          }
        : undefined;
    const grip = dragId != null && (
      <span className={styles.grip} aria-hidden>
        <Icon icon={DragHandle} size={12} />
      </span>
    );
    if (task && detail == null && (due !== undefined || pill != null)) {
      return (
        <li
          ref={ref}
          tabIndex={0}
          className={cn(styles.item, dragId != null && styles.draggable, className)}
          {...drag}
          {...props}
        >
          <span className={styles.glyph} aria-hidden>
            {glyph}
          </span>
          <span className={styles.title}>{title}</span>
          {pill}
          <span className={cn(styles.due, detailKind === 'overdue' && styles.overdue)}>{due}</span>
          {grip}
        </li>
      );
    }
    if (task && detail != null) {
      return (
        <li
          ref={ref}
          tabIndex={0}
          className={cn(styles.item, styles.tall, dragId != null && styles.draggable, className)}
          {...drag}
          {...props}
        >
          <span className={styles.glyph} aria-hidden>
            {glyph}
          </span>
          <span className={styles.text}>
            <span className={styles.title}>{title}</span>
            <span className={cn(styles.detail, detailKind === 'overdue' && styles.overdue)}>
              {detailKind === 'scheduled' && <Icon icon={Time} size={12} />}
              {detail}
            </span>
          </span>
          {grip}
        </li>
      );
    }
    return (
      <li ref={ref} tabIndex={0} className={cn(styles.item, className)} {...props}>
        <span className={styles.glyph} aria-hidden>
          {glyph}
        </span>
        <span className={styles.title}>{title}</span>
        <span className={styles.time}>{time}</span>
      </li>
    );
  },
);
