import * as chrono from 'chrono-node';
import { DateTime } from 'luxon';

// Reads the composer's text (README, "Home") for a date ("tomorrow", "next friday", "in 3 days")
// and, for an event, a time ("3pm", "at 10:30"), as chrono reads them
// (https://github.com/wanasit/chrono). What it reads fills the pickers and leaves the title; the
// rest is the title.

export interface ParsedCapture {
  /** the text without the date and time read, spaces collapsed */
  title: string;
  /** the day named, at its start */
  date?: Date;
  /** the time of day named, in minutes after midnight (events only) */
  time?: number;
}

export interface ParseCaptureOptions {
  today: Date;
  /** the current time, which a span is counted from ("in 2 hours"); the start of `today` without it */
  now?: Date;
  /** read a time of day too (the Event mode) */
  times?: boolean;
}

/** A weekday's short name alone ("sun", "wed"): too often a word of a title to read as a date. */
const SHORT_WEEKDAY = /^(?:on\s+)?(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)\.?$/i;

/** A match naming one of these is a date; one naming only an hour is a time. */
const DATE_PARTS: chrono.Component[] = ['day', 'weekday', 'month'];

/** "on", "by" or "due" just before a date goes with it. */
const LEAD = /(?:^|\s)((?:on|by|due)\s+)$/i;

/**
 * Reads `text` for a date, and a time with `times`. When either is named twice, the last one
 * counts ("tomorrow, no, friday").
 */
export function parseCapture(text: string, options: ParseCaptureOptions): ParsedCapture {
  const result: ParsedCapture = { title: '' };
  const found = chrono
    .parse(text, DateTime.fromJSDate(options.today).startOf('day').toJSDate(), {
      forwardDate: true,
    })
    .filter((match) => !SHORT_WEEKDAY.test(match.text))
    .map((found) => {
      // A span of hours or minutes is counted from now, not from the start of the day the rest is
      // read against ("in 2 hours" is not 2 AM). It is the one thing whose time of day moves with
      // the time it is read at, so that is how it is told from a time named ("at 3pm").
      let match = found;
      if (options.now && found.start.isCertain('hour')) {
        const fromNow = chrono.parse(found.text, options.now, { forwardDate: true })[0];
        const timeOf = (at: Date) => at.getHours() * 60 + at.getMinutes();
        if (
          fromNow?.text === found.text &&
          timeOf(fromNow.start.date()) !== timeOf(found.start.date())
        ) {
          match = Object.assign(fromNow, { index: found.index });
        }
      }
      const { start } = match;
      const isDate = DATE_PARTS.some((part) => start.isCertain(part));
      const isTime = options.times === true && start.isCertain('hour');
      return { match, isDate, isTime };
    })
    .filter(({ isDate, isTime }) => isDate || isTime);
  // the day and the time each from the last match naming one ("tomorrow, no, friday"); one
  // match can name both ("tomorrow at 3pm")
  const dated = [...found].reverse().find((f) => f.isDate);
  const timed = [...found].reverse().find((f) => f.isTime);
  const taken = [...new Set([dated, timed].filter((f) => f !== undefined))]
    .map(({ match }) => {
      const lead = LEAD.exec(text.slice(0, match.index))?.[1] ?? '';
      return { start: match.index - lead.length, end: match.index + match.text.length };
    })
    .sort((a, b) => a.start - b.start);
  if (dated) result.date = DateTime.fromJSDate(dated.match.start.date()).startOf('day').toJSDate();
  if (timed) {
    const time = DateTime.fromJSDate(timed.match.start.date());
    result.time = time.hour * 60 + time.minute;
  }

  let title = '';
  let at = 0;
  for (const range of taken) {
    title += `${text.slice(at, range.start)} `;
    at = range.end;
  }
  title += text.slice(at);
  result.title = title
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    .trim();
  return result;
}

/**
 * When a new event starts: the day and time named, else today at the next half hour (or 9 AM on
 * another day).
 */
export function eventStart(parsed: Pick<ParsedCapture, 'date' | 'time'>, now: Date): Date {
  const today = DateTime.fromJSDate(now).startOf('day');
  const day = parsed.date ? DateTime.fromJSDate(parsed.date).startOf('day') : today;
  if (parsed.time !== undefined) return day.plus({ minutes: parsed.time }).toJSDate();
  if (+day !== +today) return day.set({ hour: 9 }).toJSDate();
  const current = DateTime.fromJSDate(now);
  const next = current.startOf('hour').plus({ minutes: current.minute < 30 ? 30 : 60 });
  return next.toJSDate();
}

/** The settings' default event length, in minutes. */
export function eventMinutes(setting: '15m' | '30m' | '1h' | undefined): number {
  return setting === '15m' ? 15 : setting === '1h' ? 60 : 30;
}
