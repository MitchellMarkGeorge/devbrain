import { DateTime } from 'luxon';
import { RRule } from 'rrule';
import {
  dayOf,
  fromWall,
  hasOccurrenceBefore as ruleHasOccurrenceBefore,
  isOccurrenceStart,
  RuleLineError,
  ruleLines as readRuleLines,
  rruleOf,
  localOf,
  localTimeZone,
  nominalOf,
  seriesRule,
  toWall,
  type RuleLine,
  type SeriesTiming,
} from '@common/recurrence';
import { originalStartToDate, isDayStart } from '@common/original-starts';
import type { OriginalStart } from '@common/types';
import { InvalidInputError } from '../shared/errors';
import { fromDateString, toDateString } from '../shared/dates';

export { daysBetween } from '@common/recurrence';

// A series' recurrence rule, for EventService's occurrence edits. A rule is RFC 5545 lines joined
// with \n (see Event.recurrenceRule), without DTSTART: the series' startAt is its start. This
// module does three things with one:
//
// 1. Checks it (checkRule), when an event is created or updated with one, so every stored local
//    rule is one FullCalendar can expand and the functions below can read.
// 2. Recognises its occurrences (isOccurrence, hasOccurrenceBefore), so an occurrence edit only
//    acts on one the calendar shows, and knows when it is at the series' first.
// 3. Splits it at an occurrence, for "this and following" edits and deletes: the part before ends
//    just before it (ruleEndingBefore) and the part after starts there (ruleContinuingFrom).
//    Splitting supports one RRULE with any EXDATE lines. RDATE and EXRULE are refused: an RDATE is
//    not bounded by UNTIL, so the part before would keep any after the split.
//
// Reading and expanding a rule (its values as the instants they name, in local time, across DST)
// is src/common/recurrence.ts, which the renderer's calendar uses too, so core accepts exactly the
// occurrences the calendar draws.

// the lines a local series' rule may have (DTSTART comes from the event's start)
const LINE_NAMES = new Set(['RRULE', 'EXRULE', 'RDATE', 'EXDATE']);
// an RDATE or EXDATE value: a DATE, a floating or TZID DATE-TIME, or a UTC one
const DATE_VALUE = /^\d{8}(T\d{6}Z?)?$/;

/**
 * Refuses, with InvalidInputError, a rule FullCalendar could not expand or occurrence edits could
 * not read, and returns any other as it was, unchanged. EventService calls it on createEvent,
 * updateEvent and a "following" edit's new rule, and again on a stored rule before an occurrence
 * edit reads it (one stored before rules were checked may not pass).
 *
 * 1. Every line must be `NAME…:VALUE` (ruleLines), named RRULE, EXRULE, RDATE or EXDATE. DTSTART is
 *    refused: the adapter writes it from startAt, and a second one would conflict.
 * 2. An RRULE or EXRULE line must be one rrule can expand (checkRRule).
 * 3. An RDATE or EXDATE value must be a comma-separated list of DATEs (YYYYMMDD) or DATE-TIMEs
 *    (YYYYMMDDTHHMMSS, with Z for UTC), the forms seriesRule reads.
 * 4. There must be at least one RRULE line: a series made only of RDATEs is not supported.
 *
 * Splitting has further limits (parseRule), checked only when a split is asked for, since a rule
 * that cannot be split is still a valid series.
 */
export function checkRule(rule: string): string {
  const lines = ruleLines(rule);
  for (const line of lines) {
    if (!LINE_NAMES.has(line.name)) {
      throw new InvalidInputError(`A recurrence rule cannot have a ${line.name} line`);
    }
    if (line.name === 'RRULE' || line.name === 'EXRULE') {
      checkRRule(line);
    } else if (!line.value.split(',').every((value) => DATE_VALUE.test(value))) {
      throw new InvalidInputError(`Not a list of dates: ${line.value}`);
    }
  }
  if (!lines.some((line) => line.name === 'RRULE')) {
    throw new InvalidInputError('A recurrence rule needs an RRULE line');
  }
  return rule;
}

/**
 * Refuses an RRULE or EXRULE line rrule cannot expand. rrule's parser alone is not enough, so
 * there are three steps:
 *
 * 1. Parse it, which throws on an unknown part (FOO=1) or a malformed value (UNTIL=garbage).
 * 2. Expand its first occurrence, which throws on values the parser lets through, such as
 *    BYDAY=XX or a lowercase weekday.
 * 3. Require a FREQ (the parser reads an unknown one, FREQ=SOMETIMES, as none), and refuse COUNT
 *    with UNTIL, which RFC 5545 forbids and ruleContinuingFrom could not lower consistently.
 */
function checkRRule(line: RuleLine): void {
  const invalid = new InvalidInputError(`Not a valid ${line.name}: ${line.value}`);
  let options;
  try {
    // throws on an unknown part or value, but reads an unknown FREQ as none
    options = RRule.parseString(line.value);
    // and some values only fail once it expands
    new RRule(options).all((_, index) => index < 1);
  } catch {
    throw invalid;
  }
  if (options.freq === undefined || options.freq === null) throw invalid;
  // RFC 5545: a rule has one or the other
  if (options.count != null && options.until != null) throw invalid;
}

/**
 * Whether the series' rule has an occurrence starting exactly at `at`, as FullCalendar draws it.
 * EventService.getSeries uses it to refuse an occurrence edit for a time the calendar does not
 * show, which would otherwise make a phantom override, or move an ended series' UNTIL later
 * and bring occurrences back.
 *
 * 1. `at` must be an instant, a whole second, for a timed series, and a day for an all-day series:
 *    an occurrence's original start is one of those (OriginalStart).
 * 2. An RRULE line must make it, or an RDATE line name it.
 * 3. No EXRULE line may make it, and no EXDATE line name it.
 *
 * All read and expanded as @common/recurrence does (isOccurrenceStart), which is how the calendar
 * draws them: across DST, and with a UTC UNTIL as the instant it is.
 *
 * Only the rule is consulted. The series' cancelled occurrences (event_exceptions) and occurrence
 * rows are not: they are slots of the series too, and getSeries accepts those itself, including
 * ones the rule no longer makes since it was edited.
 */
export function isOccurrence(rule: string, series: SeriesTiming, at: OriginalStart): boolean {
  return isOccurrenceStart(seriesRule(series, rule), at);
}

/**
 * Whether a series has a meeting starting at `at`: its rule makes one there (isOccurrence). Used
 * after an edit, to tell which of its overrides, cancellations and links the series still has (an
 * "All events" edit in EventService, a synced series' change in SyncWriter), and whether a link
 * names a meeting it no longer has ("Unscheduled", instanceOf). A series with no rule has none. A
 * rule that can't be read is taken to have the meeting, so nothing is dropped, moved or marked on
 * a guess.
 */
export function seriesHasStart(
  series: SeriesTiming & { recurrenceRule: string | null },
  at: OriginalStart,
): boolean {
  if (series.recurrenceRule === null) return false;
  try {
    return isOccurrence(series.recurrenceRule, series, at);
  } catch {
    return true;
  }
}

/**
 * Whether an RRULE or RDATE line of the series makes an occurrence before `at`: false means `at`
 * is the series' first occurrence. EventService uses it rather than comparing with startAt,
 * because the two differ when the rule skips the start's day (a series created on a Wednesday
 * with BYDAY=MO starts drawing on the Monday after). A "following" edit or delete at the first
 * occurrence then updates or deletes the series itself instead of splitting off an empty part.
 *
 * EXRULE and EXDATE lines, and cancelled occurrences, are not consulted: an earlier occurrence
 * that is excluded or cancelled still counts as one, so the split keeps it in the part before.
 */
export function hasOccurrenceBefore(
  rule: string,
  series: SeriesTiming,
  at: OriginalStart,
): boolean {
  return ruleHasOccurrenceBefore(seriesRule(series, rule), at);
}

// a rule's lines (see @common/recurrence), a line without a `:` refused as invalid input
function ruleLines(rule: string): RuleLine[] {
  try {
    return readRuleLines(rule);
  } catch (error) {
    if (error instanceof RuleLineError) throw new InvalidInputError(error.message);
    throw error;
  }
}

/**
 * How a "following" edit moves the later overrides and cancellations of a timed series,
 * given that it moved the occurrence at `from` to `to`. Each must land on the occurrence of the
 * new series it corresponds to, or a row would be drawn beside the occurrence it replaces, and a
 * cancelled occurrence would come back.
 *
 * The new series repeats `to`'s clock time in `toZone`, its own zone, so the move is made in local
 * time, not by a fixed length:
 *
 * 1. Take the change in local time, from `from`'s in `fromZone` (the old series' zone) to `to`'s
 *    in `toZone`: say 3 days and 0 hours.
 * 2. For each instant moved, add it to the instant's local time in `fromZone`.
 * 3. Turn the result back into an instant in `toZone` (fromWall).
 *
 * Example: a daily 9:00 New York series, moved from Friday 30 October (9:00 EDT) to Monday
 * 2 November (9:00 EST). Its row for Thursday 5 November (9:00 EST) moves to Sunday 8 November
 * at 9:00 EST, where the new series has an occurrence. A fixed length (3 days and 1 hour, across
 * the DST change) would put it at 10:00.
 */
export function shiftByLocalTime(
  from: Date,
  to: Date,
  fromZone: string,
  toZone: string,
): (at: Date) => Date {
  const delta = toWall(to, toZone).getTime() - toWall(from, fromZone).getTime();
  return (at) => fromWall(new Date(toWall(at, fromZone).getTime() + delta), toZone);
}

/**
 * The rule of a series' part before the occurrence at `at`, for a "following" edit or delete: the
 * same rule, ending just before it. Throws for a rule parseRule cannot split.
 *
 * 1. Drop any COUNT: the UNTIL now bounds the series, and RFC 5545 forbids both.
 * 2. Set UNTIL to the last moment before `at`, in the form RFC 5545 requires for the series:
 *    - all-day: the DATE before `at` (a day), since the series' DTSTART is a DATE;
 *    - timed: a UTC DATE-TIME one second before `at`, since its DTSTART has a TZID.
 * 3. Write the RRULE line back with its other parts in their order, and the rest of the rule as
 *    it was.
 */
export function ruleEndingBefore(rule: string, series: SeriesTiming, at: OriginalStart): string {
  const { lines, index, parts } = parseRule(rule);
  parts.delete('COUNT');
  parts.set(
    'UNTIL',
    series.allDay
      ? dayBefore(isDayStart(at) ? at : toDateString(at))
      : utcStamp(originalStartToDate(at).getTime() - 1000 - skippedBy(rule, series, at)),
  );
  lines[index] = formatRRule(parts);
  return lines.join('\n');
}

// How far the occurrence at `at` starts after the local time its rule makes it at: an hour when a
// DST change skips that time (a 02:30 on the day the clocks go forward starts at 03:30), else
// nothing. An UNTIL a second before the instant would, read as the series' local time, be 03:29:59:
// after the rule's 02:30, so the occurrence it was meant to end before stayed. Taken off, the
// UNTIL falls before the rule's time, and still after the occurrence before it.
function skippedBy(rule: string, series: SeriesTiming, at: OriginalStart): number {
  const read = seriesRule(series, rule);
  return localOf(read, at).getTime() - nominalOf(read, at).getTime();
}

/**
 * The rule of the new series a "following" edit starts at the occurrence at `at`: the same rule,
 * with as many occurrences left as the old series had from `at` on. Throws for a rule parseRule
 * cannot split.
 *
 * - With a COUNT, lower it by the occurrences before `at` (occurrencesBefore), and throw when none
 *   are left: `at` is past the series' last occurrence.
 * - With an UNTIL, or neither, return the rule unchanged: the new series starts at `at` and ends
 *   where the old one did.
 *
 * Cancelled and excluded occurrences before `at` count towards the COUNT, as RFC 5545 counts a
 * COUNT before EXDATEs are removed.
 */
export function ruleContinuingFrom(rule: string, series: SeriesTiming, at: OriginalStart): string {
  const { lines, index, parts } = parseRule(rule);
  const count = parts.get('COUNT');
  if (count !== undefined) {
    const remaining = Number(count) - occurrencesBefore(lines[index], series, at);
    if (remaining <= 0) throw new InvalidInputError('The series has ended before this occurrence');
    parts.set('COUNT', String(remaining));
    lines[index] = formatRRule(parts);
  }
  return lines.join('\n');
}

/**
 * A series' rule for the series as it is after it changed between timed and all-day: the same
 * rule, with its UNTIL in the form the new kind reads, ending with the same last occurrence.
 * RFC 5545 has a DATE for an all-day series and a UTC DATE-TIME for a timed one, and read as the
 * other the series gains or loses a day: a timed series ended "a second before Thursday's 09:00"
 * still covers Thursday as a day, and an all-day one ended "Wednesday" ends at Wednesday's
 * midnight, before a 09:00 on it. The last occurrence the series made stays the last:
 *
 * - to all-day: UNTIL is the day of that occurrence, in the series' zone;
 * - to timed: UNTIL is the end of that day in the new zone, whatever time the series now starts at.
 *
 * A rule with no UNTIL, one that can't be taken apart (parseRule), or one that made no occurrence
 * is returned as it is.
 */
export function ruleForKind(rule: string, was: SeriesTiming, now: SeriesTiming): string {
  if (was.allDay === now.allDay) return rule;
  let parsed: ReturnType<typeof parseRule>;
  try {
    parsed = parseRule(rule);
  } catch {
    return rule;
  }
  const { lines, index, parts } = parsed;
  if (!parts.has('UNTIL')) return rule;

  // the last occurrence the series made, as rrule has it: its local time, or its day, as UTC
  const read = seriesRule(was, lines[index]);
  const made = rruleOf(read.rrules[0], read);
  const until = made.options.until;
  const last = until ? made.before(until, true) : null;
  if (last === null) return rule;
  const day = DateTime.fromJSDate(last, { zone: 'utc' }).startOf('day');

  parts.set(
    'UNTIL',
    now.allDay
      ? day.toFormat('yyyyMMdd')
      : utcStamp(fromWall(day.endOf('day').toJSDate(), now.timeZone ?? localTimeZone()).getTime()),
  );
  lines[index] = formatRRule(parts);
  return lines.join('\n');
}

/**
 * A rule taken apart for splitting: its lines, the index of its RRULE line, and that line's parts
 * by name, in their order. Refuses, with InvalidInputError, a rule that cannot be split: any line
 * but RRULE and EXDATE (an RDATE is not bounded by UNTIL, and an EXRULE would need splitting too),
 * or other than one RRULE.
 */
function parseRule(rule: string) {
  const lines = rule
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const names = lines.map((line) => line.split(/[:;]/, 1)[0].toUpperCase());
  const unsupported = names.find((name) => name !== 'RRULE' && name !== 'EXDATE');
  if (unsupported) {
    throw new InvalidInputError(`A series with ${unsupported} cannot be split`);
  }
  const index = names.indexOf('RRULE');
  if (index === -1 || names.lastIndexOf('RRULE') !== index) {
    throw new InvalidInputError('A series must have exactly one RRULE to be split');
  }
  // the parts in their order, so the rest of the rule is written back as it was
  const parts = new Map<string, string>();
  for (const part of lines[index].slice('RRULE:'.length).split(';')) {
    const [key, value] = part.split('=');
    if (key && value !== undefined) parts.set(key.toUpperCase(), value);
  }
  return { lines, index, parts };
}

/**
 * Whether a series' rule changed only in where it ends (its RRULE's UNTIL or COUNT), everything
 * else as it was: true for that, false for any other change, null when either rule can't be read
 * (more than one RRULE, or lines other than RRULE and EXDATE). Google keeps a series' exceptions
 * when only its end changes, and discards them for any other change (SyncWriter).
 */
export function onlyEndChanged(before: string, after: string): boolean | null {
  let a: ReturnType<typeof parseRule>;
  let b: ReturnType<typeof parseRule>;
  try {
    a = parseRule(before);
    b = parseRule(after);
  } catch {
    return null;
  }
  const others = (rule: ReturnType<typeof parseRule>) =>
    rule.lines.filter((_, i) => i !== rule.index).join('\n');
  const kept = (parts: Map<string, string>) =>
    [...parts]
      .filter(([key]) => key !== 'UNTIL' && key !== 'COUNT')
      .sort(([x], [y]) => x.localeCompare(y))
      .map(([key, value]) => `${key}=${value}`)
      .join(';');
  return others(a) === others(b) && kept(a.parts) === kept(b.parts);
}

/**
 * Where a series cut short stopped: its last start (`last`, null when it makes none), the first
 * start its rule would make past its end (its RRULE's UNTIL or COUNT) as if it had none (`at`), and
 * the one after that (`then`). Null when the rule has no end, makes nothing past it, or can't be
 * read (parseRule). SyncWriter matches them with the start of a series made at the same time, to
 * tell a split (followSplits).
 *
 * Example: `FREQ=WEEKLY;UNTIL=20261229T045959Z` from Tuesday 8 December at 10:30 Toronto time last
 * met on Tuesday 22 December, stopped at Tuesday 29 December at 10:30, and would have gone on on
 * Tuesday 5 January.
 */
export function startsAfterEnd(
  rule: string,
  series: SeriesTiming,
): { last: Date | null; at: Date; then: Date | null } | null {
  let parsed: ReturnType<typeof parseRule>;
  try {
    parsed = parseRule(rule);
  } catch {
    return null;
  }
  const { lines, index, parts } = parsed;
  if (!parts.has('UNTIL') && !parts.has('COUNT')) return null;
  const endless = new Map([...parts].filter(([key]) => key !== 'UNTIL' && key !== 'COUNT'));
  try {
    const bounded = seriesRule(series, lines[index]);
    const unbounded = seriesRule(series, formatRRule(endless));
    const instant = (local: Date) =>
      unbounded.allDay ? fromDateString(dayOf(local)) : fromWall(local, unbounded.zone);
    // bounded, so finite; capped all the same, as a rule's end can be far off
    const made = rruleOf(bounded.rrules[0], bounded).all((_, i) => i < MAX_OCCURRENCES);
    const last = made.at(-1);
    const endlessRule = rruleOf(unbounded.rrules[0], unbounded);
    const at = endlessRule.after(last ?? bounded.start, !last);
    if (!at) return null;
    const then = endlessRule.after(at, false);
    return {
      last: last ? instant(last) : null,
      at: instant(at),
      then: then ? instant(then) : null,
    };
  } catch {
    return null;
  }
}

// the most occurrences startsAfterEnd expands to find a rule's last
const MAX_OCCURRENCES = 100_000;

// an RRULE line from its parts, as parseRule read them
function formatRRule(parts: Map<string, string>): string {
  return `RRULE:${[...parts].map(([key, value]) => `${key}=${value}`).join(';')}`;
}

/**
 * How many occurrences an RRULE line makes before `at`, for ruleContinuingFrom's COUNT. Counted
 * in local time (@common/recurrence), so it is the same in every system zone and across
 * a DST change.
 */
function occurrencesBefore(rruleLine: string, series: SeriesTiming, at: OriginalStart): number {
  const rule = seriesRule(series, rruleLine);
  const end = nominalOf(rule, at);
  return rruleOf(rule.rrules[0], rule).all((date) => date < end).length;
}

// the day before a YYYY-MM-DD date, as an RFC 5545 DATE (YYYYMMDD)
function dayBefore(date: string): string {
  return DateTime.fromISO(date, { zone: 'utc' }).minus({ days: 1 }).toFormat('yyyyMMdd');
}

// an instant as an RFC 5545 UTC DATE-TIME (YYYYMMDDTHHMMSSZ)
function utcStamp(ms: number): string {
  return DateTime.fromMillis(ms, { zone: 'utc' }).toFormat("yyyyMMdd'T'HHmmss'Z'");
}
