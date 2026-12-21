import type { ReactNode } from 'react';
import type { DateRange as DayRange } from 'react-day-picker';
import { ArrowRight, Check } from '../icons';
import { cn } from '../../lib/cn';
import { Button } from '../Button';
import { Calendar } from '../Calendar';
import { datePickerStyles } from '../DatePicker';
import { Icon } from '../Icon';
import styles from './DateRangePicker.module.css';

export type DateRangeValue = DayRange;
export type DateRangeEnd = 'start' | 'due';

const fmt = (date: Date | undefined) =>
  date?.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export interface DateRangeQuickRange {
  label: string;
  range: { from: Date; to: Date };
}

const sameDay = (a: Date | undefined, b: Date | undefined) =>
  a != null && b != null && a.toDateString() === b.toDateString();

/**
 * Today, This week (to Sunday), Next 7 days, Next 2 weeks, This month (to its last day) and Next
 * month, from `today`.
 */
export function defaultQuickRanges(today: Date): DateRangeQuickRange[] {
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();
  const day = (offset: number) => new Date(y, m, d + offset);
  const toSunday = (7 - today.getDay()) % 7;
  return [
    { label: 'Today', range: { from: day(0), to: day(0) } },
    { label: 'This week', range: { from: day(0), to: day(toSunday) } },
    { label: 'Next 7 days', range: { from: day(0), to: day(6) } },
    { label: 'Next 2 weeks', range: { from: day(0), to: day(13) } },
    { label: 'This month', range: { from: day(0), to: new Date(y, m + 1, 0) } },
    { label: 'Next month', range: { from: new Date(y, m + 1, 1), to: new Date(y, m + 2, 0) } },
  ];
}

/** Days from start to due, both counted: Jun 22 → Jul 1 is 10 days. */
export function rangeLength(range: DayRange | undefined): number | undefined {
  if (!range?.from || !range.to) return undefined;
  const day = 24 * 60 * 60 * 1000;
  const from = Date.UTC(range.from.getFullYear(), range.from.getMonth(), range.from.getDate());
  const to = Date.UTC(range.to.getFullYear(), range.to.getMonth(), range.to.getDate());
  return Math.round((to - from) / day) + 1;
}

export interface DateRangePickerProps {
  /** `from` is the start date, `to` the due date */
  value?: DayRange;
  /**
   * a day or a quick range was picked: the range as the calendar would make it and, for a day,
   * the `day` clicked, for a caller that sets the `active` end with it instead
   */
  onChange?: (range: DayRange | undefined, day?: Date) => void;
  /** the end being picked: its field takes the `ring` outline */
  active?: DateRangeEnd;
  onActiveChange?: (end: DateRangeEnd) => void;
  today?: Date;
  /** the first of the months shown; the start's month by default */
  defaultMonth?: Date;
  /**
   * the months shown, two by default. One is the picker in a single 320px column, for where two
   * months don't fit (a sheet): the quick ranges in two columns above the dates, without Custom
   */
  months?: 1 | 2;
  /**
   * the quick ranges in the column at its start; `defaultQuickRanges` by default, [] for none.
   * Custom follows them, checked while the dates are your own.
   */
  quickRanges?: DateRangeQuickRange[];
  /** "Clear" in the footer */
  onClear?: () => void;
  /** "Cancel" in the footer */
  onCancel?: () => void;
  /** "Apply" (the primary, ↵) in the footer: the range is kept */
  onApply?: () => void;
  /** the footer's summary; "10 days" by default */
  summary?: ReactNode;
  className?: string;
}

/**
 * The start and due range picker: quick ranges in a 160px column at its start (then Custom,
 * checked while the dates are your own), then the two dates as fields (the one being set has the
 * focus ring), two months side by side (no outside days) with the range's ends in the primary's
 * ink and the days between on an `item-hover` band, and a foot with the range's length, then
 * Clear, Cancel and Apply as given. With `months={1}` it is one 320px column: the quick ranges in
 * two columns, then the dates and one month. Put it in a `PopoverContent size="auto"`.
 */
export function DateRangePicker({
  value,
  onChange,
  active = 'start',
  onActiveChange,
  today,
  defaultMonth,
  months = 2,
  quickRanges,
  onClear,
  onCancel,
  onApply,
  summary,
  className,
}: DateRangePickerProps) {
  const length = rangeLength(value);
  const ranges = quickRanges ?? defaultQuickRanges(today ?? new Date());
  const chosen = ranges.find(
    (quick) => sameDay(quick.range.from, value?.from) && sameDay(quick.range.to, value?.to),
  );
  const field = (end: DateRangeEnd, label: string, date: Date | undefined) => (
    <button
      type="button"
      className={styles.field}
      data-active={active === end || undefined}
      aria-pressed={active === end}
      onClick={() => onActiveChange?.(end)}
    >
      <span className={styles.fieldLabel}>{label}</span>
      <span className={styles.fieldValue}>{fmt(date) ?? 'None'}</span>
    </button>
  );
  const main = (
    <div className={cn(datePickerStyles.panel, styles.main)}>
      <div className={styles.fields}>
        {field('start', 'Start', value?.from)}
        <Icon icon={ArrowRight} className={styles.arrow} />
        {field('due', 'Due', value?.to)}
      </div>
      <div className={datePickerStyles.divider} />
      <div className={datePickerStyles.calendar}>
        <Calendar
          variant="picker"
          mode="range"
          numberOfMonths={months}
          showOutsideDays={false}
          today={today}
          defaultMonth={defaultMonth ?? value?.from ?? value?.to ?? today}
          selected={value}
          onSelect={(range, day) => onChange?.(range, day)}
        />
      </div>
      <div className={datePickerStyles.divider} />
      <div className={cn(datePickerStyles.footer, styles.footer)}>
        <span className={datePickerStyles.meta}>
          {summary ?? (length != null && `${length} ${length === 1 ? 'day' : 'days'}`)}
        </span>
        <span className={styles.actions}>
          {onClear && (
            <Button size="sm" variant="ghost" onClick={onClear}>
              Clear
            </Button>
          )}
          {onCancel && (
            <Button size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
          {onApply && (
            <Button size="sm" variant="primary" keys="↵" onClick={onApply}>
              Apply
            </Button>
          )}
        </span>
      </div>
    </div>
  );
  if (ranges.length === 0) {
    return (
      <div className={cn(styles.picker, className)} data-months={months}>
        {main}
      </div>
    );
  }
  return (
    <div className={cn(styles.picker, className)} data-months={months}>
      <div className={styles.ranges} role="group" aria-label="Quick ranges">
        {ranges.map((quick) => (
          <button
            key={quick.label}
            type="button"
            className={styles.range}
            aria-pressed={quick === chosen}
            onClick={() => onChange?.(quick.range)}
          >
            <span className={styles.rangeLabel}>{quick.label}</span>
            {quick === chosen && <Icon icon={Check} className={styles.rangeCheck} />}
          </button>
        ))}
        {/* in one column the ranges are a grid above the dates, which say what is set */}
        {months === 2 && (
          <>
            <div className={styles.rangesSeparator} />
            <span
              className={styles.range}
              data-custom=""
              aria-current={chosen == null || undefined}
            >
              <span className={styles.rangeLabel}>Custom</span>
              {chosen == null && <Icon icon={Check} className={styles.rangeCheck} />}
            </span>
          </>
        )}
      </div>
      {main}
    </div>
  );
}
