import { useState, type KeyboardEvent, type ReactNode } from 'react';
import * as chrono from 'chrono-node';
import { Add, ArrowRight, CalendarDate, Weekday, Weekend } from '../icons';
import { cn } from '../../lib/cn';
import { Button } from '../Button';
import { Calendar } from '../Calendar';
import { renderIcon, type IconSource } from '../Icon';
import { SIZE } from '@renderer/styles/tokens';
import styles from './DatePicker.module.css';

export { styles as datePickerStyles };

export interface DatePickerQuickPick {
  label: ReactNode;
  date: Date;
  /** a 16px glyph before the label, in the secondary grey */
  icon?: IconSource;
}

/** Today, Tomorrow and Next week (the same weekday a week on), from `today`. */
export function defaultQuickPicks(today: Date): DatePickerQuickPick[] {
  const day = (offset: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  return [
    { label: 'Today', date: day(0), icon: Weekday },
    { label: 'Tomorrow', date: day(1), icon: ArrowRight },
    { label: 'Next week', date: day(7), icon: CalendarDate },
  ];
}

/**
 * The picker's own quick choices: `defaultQuickPicks` with This weekend (the coming Saturday)
 * before Next week, Monday to Thursday. From Friday to Sunday the weekend is today or tomorrow.
 */
export function pickerQuickPicks(today: Date): DatePickerQuickPick[] {
  const [first, second, ...rest] = defaultQuickPicks(today);
  const weekday = today.getDay();
  if (weekday === 0 || weekday >= 5) return [first, second, ...rest];
  const toSaturday = 6 - weekday;
  const saturday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + toSaturday);
  return [first, second, { label: 'This weekend', date: saturday, icon: Weekend }, ...rest];
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const MONTH_DAY = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

/** The day a quick pick lands on, at its end: the weekday within the week, else "Jun 29". */
export function quickPickDay(date: Date, today: Date): string {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((date.getTime() - start.getTime()) / 86_400_000);
  return days >= 0 && days < 7 ? WEEKDAY.format(date) : MONTH_DAY.format(date);
}

/**
 * Reads a typed date with chrono (https://github.com/wanasit/chrono), as chrono reads it, looking
 * forward from `today`: "tomorrow", "in 3 days", "next friday", "Jun 30" (this year, or next if
 * passed), "2027-01-05", and so on. A time typed with it is dropped: the day only.
 */
export function parseNaturalDate(text: string, today: Date = new Date()): Date | undefined {
  // from the start of today, so "tuesday" on a Tuesday reads the same all day
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const date = chrono.parseDate(text, from, { forwardDate: true });
  return date ? new Date(date.getFullYear(), date.getMonth(), date.getDate()) : undefined;
}

export interface DatePickerProps {
  /** the chosen date */
  value?: Date;
  onChange?: (date: Date | undefined) => void;
  /** the day drawn as today (tests and stories pin it) */
  today?: Date;
  /** the month shown first; the value's month by default */
  defaultMonth?: Date;
  /** the natural-language field's hint */
  placeholder?: string;
  /** reads what was typed when Enter is pressed; `parseNaturalDate` by default */
  parse?: (text: string, today: Date) => Date | undefined;
  /**
   * the quick choices before the month, each with the day it lands on at its end and on a
   * different day (its key); `pickerQuickPicks` (Today, Tomorrow, This weekend, Next week) by
   * default, [] for none
   */
  quickPicks?: DatePickerQuickPick[];
  /** the "Time" row's control (a `Select` of times); left out without it */
  time?: ReactNode;
  /** "+ Add start date" in the footer: turns a due date into a range */
  onAddStart?: () => void;
  /** "Clear" in the footer */
  onClear?: () => void;
  className?: string;
}

/**
 * The date picker for a Start or Due date (`picker-width`): a natural-language field as its first
 * row, with no box; the quick choices, each with the day it lands on; the month (Calendar's
 * `picker` variant); an optional time row; and a footer with "+ Add start date" and "Clear". Put
 * it in a `PopoverContent size="auto"`.
 */
export function DatePicker({
  value,
  onChange,
  today,
  defaultMonth,
  placeholder = 'Tomorrow, next Fri, Jun 30…',
  parse = parseNaturalDate,
  quickPicks,
  time,
  onAddStart,
  onClear,
  className,
}: DatePickerProps) {
  const [text, setText] = useState('');
  const now = today ?? new Date();
  const picks = quickPicks ?? pickerQuickPicks(now);
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    const date = parse(text, now);
    if (!date) return;
    event.preventDefault();
    setText('');
    onChange?.(date);
  }
  const hasFooter = onAddStart != null || onClear != null;
  return (
    <div className={cn(styles.panel, styles.single, className)}>
      <input
        className={styles.search}
        value={text}
        placeholder={placeholder}
        aria-label="Date"
        onChange={(event) => setText(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      {picks.length > 0 && (
        <div className={styles.quickPicks} role="group" aria-label="Quick dates">
          {picks.map((pick) => (
            <button
              key={pick.date.toISOString()}
              type="button"
              className={styles.quickPick}
              onClick={() => onChange?.(pick.date)}
            >
              {renderIcon(pick.icon, SIZE['icon-md'])}
              <span className={styles.quickPickLabel}>{pick.label}</span>
              <span className={styles.quickPickDay} aria-hidden>
                {quickPickDay(pick.date, now)}
              </span>
            </button>
          ))}
        </div>
      )}
      {/* parts the quick picks from the month; with none, the field's own hairline does */}
      {picks.length > 0 && <div className={styles.divider} />}
      <div className={styles.calendar}>
        <Calendar
          variant="picker"
          mode="single"
          today={today}
          defaultMonth={defaultMonth ?? value ?? today}
          selected={value}
          onSelect={(date) => onChange?.(date)}
        />
      </div>
      {time != null && (
        <>
          <div className={styles.divider} />
          <div className={styles.timeRow}>
            <span className={styles.meta}>Time</span>
            {time}
          </div>
        </>
      )}
      {hasFooter && (
        <>
          <div className={styles.divider} />
          <div className={styles.footer}>
            {onAddStart && (
              <Button size="sm" variant="ghost" icon={Add} onClick={onAddStart}>
                Add start date
              </Button>
            )}
            {onClear && (
              <Button size="sm" variant="ghost" className={styles.end} onClick={onClear}>
                Clear
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
