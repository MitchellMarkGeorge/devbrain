import { useId, useState, type CSSProperties } from 'react';
import { DateTime } from 'luxon';
import { CalendarDate, Repeat } from '@renderer/components/ui/icons';
import type { CalendarId } from '@common/ids';
import type { Calendar, CalendarSummary } from '@common/types';
import {
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  durationText,
  endsOnLaterDay,
  EntityPill,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useFormat,
} from '@renderer/components';
import {
  REPEAT_LABELS,
  REPEAT_PRESETS,
  repeatPresetOf,
  repeatRule,
  repeatText,
} from '../lib/repeat';
import { dayText } from '../hooks/use-event-actions';

// The event's properties as pills that open their picker: the day, a time, how it repeats, its
// calendar. The Create event dialog and the event sheet share them.

/** The day as a pill ("Mon, Jun 22"), opening the date picker. */
export function DayPill({
  value,
  onChange,
  disabled,
  withGlyph = false,
}: {
  value: Date;
  onChange: (day: Date) => void;
  disabled?: boolean;
  /** the calendar glyph, as the sheet draws its rows */
  withGlyph?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { now } = useFormat();
  const pill = (
    <EntityPill
      interactive={!disabled}
      glyph={withGlyph ? CalendarDate : undefined}
      // the name says what the pill shows, as the time pills' do ("Date: Mon, Jun 22")
      aria-label={`Date: ${dayText(value)}`}
    >
      {dayText(value)}
    </EntityPill>
  );
  if (disabled) return pill;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={pill} />
      <PopoverContent size="auto" align="start" aria-label="Date">
        <DatePicker
          value={value}
          today={now}
          defaultMonth={value}
          onChange={(day) => {
            if (day) onChange(day);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Every quarter hour of `day`, the times a start time's pill offers. */
export function quarterHours(day: Date): Date[] {
  const start = DateTime.fromJSDate(day).startOf('day');
  return Array.from({ length: 96 }, (_, i) => start.plus({ minutes: 15 * i }).toJSDate());
}

/**
 * The ends an end time's pill offers for something starting at `start`: every quarter hour after
 * it for a day, from 15 minutes to 24 hours long. None is at or before the start, so the menu has
 * no time that can't be chosen, and those past midnight are the next day's.
 */
export function endTimes(start: Date): Date[] {
  const from = DateTime.fromJSDate(start);
  return Array.from({ length: 96 }, (_, i) => from.plus({ minutes: 15 * (i + 1) }).toJSDate());
}

/** A length as a menu's row says it: "45 min", "1 hr", "1 hr 30 min", "2 days 1 hr". */
export function lengthText(start: Date, end: Date): string {
  return durationText(Math.round((end.getTime() - start.getTime()) / 60_000));
}

/**
 * An end time as its pill says it: the time ("1:00 PM"), with its day before it when that is a
 * later day than the start's ("Sat, Dec 5, 7:15 AM"), so a time that runs overnight is never read
 * as one before its start.
 */
export function endTimeText(start: Date, end: Date, formatTime: (date: Date) => string): string {
  return endsOnLaterDay(start, end) ? `${dayText(end)}, ${formatTime(end)}` : formatTime(end);
}

/** A time's menu is short, eight rows: a day of quarter hours is scrolled, not read at once. */
const TIME_MENU_STYLE = { '--menu-max-height': '234px' } as CSSProperties;

/** Scrolls a menu that has just opened to its chosen row, in the middle where there is room. */
function showChosen(menuId: string) {
  // once the menu is in the page and laid out
  requestAnimationFrame(() =>
    document
      .getElementById(menuId)
      ?.querySelector('[aria-checked="true"]')
      ?.scrollIntoView({ block: 'center' }),
  );
}

/**
 * A time as a pill ("1:00 PM"), opening the times it can be: a short menu, scrolled to the time
 * chosen. A start time's are its day's quarter
 * hours. An end time's (`after`, the start) are the quarter hours after the start, each with how
 * long that makes it, the ones past midnight under the next day's name; the pill names its day too
 * when it is not the start's.
 */
export function TimePill({
  value,
  onChange,
  label,
  after,
  disabled,
}: {
  value: Date;
  onChange: (time: Date) => void;
  /** "Start time", "End time" */
  label: string;
  /** for an end time: the start it follows */
  after?: Date;
  disabled?: boolean;
}) {
  const { formatTime } = useFormat();
  const menuId = useId();
  const text = after ? endTimeText(after, value, formatTime) : formatTime(value);
  const pill = (
    <EntityPill interactive={!disabled} aria-label={`${label}: ${text}`}>
      {text}
    </EntityPill>
  );
  if (disabled) return pill;
  const times = after ? endTimes(after) : quarterHours(value);
  // the value itself, when it's off the quarter hours (or, an end, more than a day on)
  if (!times.some((time) => time.getTime() === value.getTime())) times.push(value);
  times.sort((a, b) => a.getTime() - b.getTime());
  const item = (time: Date) => (
    <DropdownMenuRadioItem
      key={time.getTime()}
      value={String(time.getTime())}
      meta={after && time.getTime() > after.getTime() ? lengthText(after, time) : undefined}
    >
      {formatTime(time)}
    </DropdownMenuRadioItem>
  );
  // an end's times by day: the start's own first, then each later day's under its name
  const days: { day: string; times: Date[] }[] = [];
  for (const time of times) {
    // midnight closes the day before it, so it is listed there
    const day = dayText(after && !endsOnLaterDay(after, time) ? after : time);
    if (days.at(-1)?.day === day) days.at(-1)!.times.push(time);
    else days.push({ day, times: [time] });
  }
  return (
    // the menu opens on the time chosen, not at the top of the day
    <DropdownMenu onOpenChange={(open) => open && showChosen(menuId)}>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent id={menuId} align="start" width="sm" style={TIME_MENU_STYLE}>
        <DropdownMenuRadioGroup
          value={String(value.getTime())}
          onValueChange={(next) => onChange(new Date(Number(next)))}
        >
          {days.map((group, index) =>
            index === 0 ? (
              group.times.map(item)
            ) : (
              <DropdownMenuGroup key={group.day}>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{group.day}</DropdownMenuLabel>
                {group.times.map(item)}
              </DropdownMenuGroup>
            ),
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** How it repeats as a pill ("Every weekday"), opening the choices. */
export function RepeatPill({
  rule,
  start,
  onChange,
  disabled,
  withGlyph = false,
}: {
  rule: string | null;
  /** the series' first occurrence: a weekly rule repeats on its weekday */
  start: Date;
  onChange: (rule: string | null) => void;
  disabled?: boolean;
  withGlyph?: boolean;
}) {
  const preset = repeatPresetOf(rule, start);
  const pill = (
    <EntityPill
      interactive={!disabled}
      glyph={withGlyph ? Repeat : undefined}
      aria-label={`Repeat: ${repeatText(rule, start)}`}
    >
      {repeatText(rule, start)}
    </EntityPill>
  );
  if (disabled) return pill;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start" width="sm">
        <DropdownMenuRadioGroup
          value={preset}
          onValueChange={(next) => {
            if (next !== preset)
              onChange(repeatRule(next as (typeof REPEAT_PRESETS)[number], start));
          }}
        >
          {REPEAT_PRESETS.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {REPEAT_LABELS[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The calendar as a pill (its colour bar and name), opening the calendars it can move to. It draws
 * `value`, as the event carries it, so it shows the calendar before the list of them has loaded.
 */
export function CalendarPill({
  value,
  calendars,
  onChange,
  disabled,
}: {
  value: CalendarSummary;
  /** the calendars it can move to, of which the local ones are offered */
  calendars: readonly Calendar[];
  onChange: (id: CalendarId) => void;
  disabled?: boolean;
}) {
  // events are written to local calendars only: a synced one's come from its provider
  const options = calendars.filter((c) => c.sourceId === null);
  const pill = (
    <EntityPill
      interactive={!disabled}
      aria-label={`Calendar: ${value.name}`}
      entity={{ type: 'event', title: value.name, color: value.color }}
    />
  );
  if (disabled || options.length < 2) return pill;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start" width="sm">
        <DropdownMenuRadioGroup
          value={value.id}
          onValueChange={(next) => onChange(next as CalendarId)}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.id} value={option.id}>
              {option.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
