import { repeatLabel } from '@renderer/components/event-text';

// The repeat choices the Create event dialog and the event sheet offer, as the rule each writes.
// A rule from a provider, or one written elsewhere, that is none of these shows as its own words
// and stays as it is until another choice replaces it.

export const REPEAT_PRESETS = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const;
export type RepeatPreset = (typeof REPEAT_PRESETS)[number];

export const REPEAT_LABELS: Record<RepeatPreset, string> = {
  none: 'Does not repeat',
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
  yearly: 'Every year',
};

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** The rule a choice writes, or null for none. */
export function repeatRule(preset: RepeatPreset): string | null {
  switch (preset) {
    case 'none':
      return null;
    case 'daily':
      return 'RRULE:FREQ=DAILY';
    case 'weekdays':
      return 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    case 'weekly':
      // On the weekday it starts on, which a rule naming no day means. Naming the day here went
      // wrong whenever the start moved after the choice (another day picked in the same dialog or
      // draft, "This and following" from another weekday's occurrence): the series kept the old
      // day, and the event left the day it was put on.
      return 'RRULE:FREQ=WEEKLY';
    case 'monthly':
      return 'RRULE:FREQ=MONTHLY';
    case 'yearly':
      return 'RRULE:FREQ=YEARLY';
  }
}

/** The choice a rule is, or `custom` for one none of them writes. */
// `start` is no longer read, now that no choice's rule names the start's weekday; it stays so the
// callers needn't change
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function repeatPresetOf(rule: string | null, start: Date): RepeatPreset | 'custom' {
  if (!rule) return 'none';
  const normalized = rule.trim();
  for (const preset of REPEAT_PRESETS) {
    if (preset !== 'none' && repeatRule(preset) === normalized) return preset;
  }
  // a weekly rule on another single day is still "every week"
  if (/^RRULE:FREQ=WEEKLY(;BYDAY=(MO|TU|WE|TH|FR|SA|SU))?$/.test(normalized)) return 'weekly';
  return 'custom';
}

/** How a series repeats, in the sheet's words: "Every week", "Every 2 weeks". */
export function repeatText(rule: string | null, start: Date): string {
  const preset = repeatPresetOf(rule, start);
  if (preset !== 'custom') return REPEAT_LABELS[preset];
  return repeatLabel(rule, 'long') ?? 'Custom';
}

/**
 * How a series repeats, inside a sentence: "every week on Tuesday and Thursday". Only the first
 * letter is lowered; day and month names keep their capitals.
 */
export function repeatPhrase(rule: string | null, start: Date): string {
  const text = repeatText(rule, start);
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * Whether "This and following" can split the series: core refuses a rule with `RDATE`, `EXRULE`
 * or more than one `RRULE` (docs/calendar/fullcalendar-adapter.md).
 */
export function canSplit(rule: string | null): boolean {
  if (!rule) return false;
  const lines = rule
    .split(/\r?\n/)
    .map((line) => line.trim().toUpperCase())
    .filter(Boolean);
  return (
    lines.filter((line) => /^RRULE[;:]/.test(line)).length === 1 &&
    !lines.some((line) => /^(RDATE|EXRULE)[;:]/.test(line))
  );
}

/**
 * A rule's weekdays moved by `days` (local days, either way): each day in the `BYDAY` of its RRULE
 * and EXRULE lines, keeping a day's position (`2TU`). So a weekly series moved from Monday to
 * Tuesday repeats on Tuesdays, and one on weekdays moved a day later on Tuesday to Saturday. A
 * rule with no `BYDAY` (daily, monthly on a date) repeats from its start and is returned as it is,
 * as are its other lines and parts.
 */
export function shiftWeekdays(rule: string, days: number): string {
  const by = (((Math.round(days) % 7) + 7) % 7) as number;
  if (by === 0) return rule;
  const shift = (code: string) => {
    const match = /^([+-]?\d*)(MO|TU|WE|TH|FR|SA|SU)$/i.exec(code.trim());
    if (!match) return code;
    return match[1] + BYDAY[(BYDAY.indexOf(match[2].toUpperCase()) + by) % 7];
  };
  return rule
    .split('\n')
    .map((line) =>
      /^(RRULE|EXRULE):/i.test(line)
        ? line.replace(
            /(BYDAY=)([^;\s]*)/i,
            (_, key: string, list: string) => key + list.split(',').map(shift).join(','),
          )
        : line,
    )
    .join('\n');
}
