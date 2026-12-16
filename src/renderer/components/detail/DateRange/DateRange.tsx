import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ArrowRight, Calendar, Add } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { EntityPill } from '../../entities/EntityPill';
import { Icon } from '../../ui/Icon';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import styles from './DateRange.module.css';

export interface DateRangeProps extends ComponentPropsWithoutRef<'span'> {
  /** the start date ("Jun 24"); leave it out to show the due date with a "+ Start date" pill */
  start?: ReactNode;
  /** the due date ("Jul 1") */
  due: ReactNode;
  /** the due date's tone (`dueTone`): its pill's label and glyph in `date-today` or `date-overdue` */
  dueTone?: 'today' | 'overdue';
  /** the due date picker (a `DatePicker`): the due pill opens it in a popover */
  duePicker?: ReactNode;
  /**
   * the start and due range picker (a `DateRangePicker`): the start pill (or "+ Start date") opens
   * it, anchored under the start pill
   */
  startPicker?: ReactNode;
  /** "+ Start date" without a picker: called on click */
  onAddStart?: () => void;
  /**
   * `false` leaves out "+ Start date" while there is no start date: a page that offers it in its
   * "+ Add" menu instead. True by default
   */
  startPrompt?: boolean;
}

/** "Due date, Jul 1" for a string date; otherwise the pill's own text names it */
function labelled(name: string, value: ReactNode): string | undefined {
  return typeof value === 'string' ? `${name}, ${value}` : undefined;
}

/** A date pill that opens its picker when it has one. */
function DatePill({
  picker,
  pill,
  label,
}: {
  picker: ReactNode | undefined;
  pill: ReactElement;
  /** the picker's name ("Due date"), as its popup is a dialog */
  label: string;
}) {
  if (picker == null) return pill;
  return (
    <Popover>
      <PopoverTrigger render={pill} />
      <PopoverContent size="auto" className={styles.picker} aria-label={label}>
        {picker}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The dates property: one value until a start date exists (the due date and a muted
 * "+ Start date" pill), then two pills, start → due, each opening its own picker.
 */
export const DateRange = forwardRef<HTMLSpanElement, DateRangeProps>(function DateRange(
  {
    start,
    due,
    dueTone,
    duePicker,
    startPicker,
    onAddStart,
    startPrompt = true,
    className,
    ...props
  },
  ref,
) {
  return (
    <span ref={ref} className={cn(styles.range, className)} {...props}>
      {start != null && (
        <>
          <DatePill
            picker={startPicker}
            label="Start date"
            pill={
              <EntityPill glyph={Calendar} aria-label={labelled('Start date', start)}>
                {start}
              </EntityPill>
            }
          />
          <Icon icon={ArrowRight} size={14} className={styles.arrow} />
        </>
      )}
      <DatePill
        picker={duePicker}
        label="Due date"
        pill={
          <EntityPill glyph={Calendar} tone={dueTone} aria-label={labelled('Due date', due)}>
            {due}
          </EntityPill>
        }
      />
      {start == null && startPrompt && (
        <DatePill
          picker={startPicker}
          label="Start date"
          pill={
            <EntityPill glyph={Add} onClick={onAddStart}>
              Start date
            </EntityPill>
          }
        />
      )}
    </span>
  );
});
