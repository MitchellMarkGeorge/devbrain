import { z } from 'zod';
import { isId, type Id } from '@common/ids';
import { dateStringSchema, isDateString } from '@common/dates';
import { isDay } from '@common/instance-starts';
import type { InstanceStart } from '@common/types';

// The sheet beside a page (docs/renderer/routing.md, "Sheets"): one search param, `sheet`, holds
// the id of the task, note or event it shows (or of a time scheduled for a task, which shows the
// task at that time), and the id's prefix says which. Each route's schema
// lists the kinds its page shows (`sheetParam`), so an id of another kind, or a `sheet` on a page
// with no sheet, is dropped like any other bad param.

export const SHEET_KINDS = ['task', 'note', 'event', 'timeBlock'] as const;
export type SheetKind = (typeof SHEET_KINDS)[number];

/** The ids of these kinds: `SheetId<'task' | 'event'>` is `TaskId | EventId`. */
export type SheetId<K extends SheetKind = SheetKind> = K extends SheetKind ? Id<K> : never;

/** The kind of item an id names, or undefined for an id no sheet shows. */
export function sheetKindOf(id: unknown): SheetKind | undefined {
  return SHEET_KINDS.find((kind) => isId(kind, id));
}

/**
 * A route's `sheet` search param: the id of the item in its page's sheet, of one of the kinds the
 * page shows. Anything else leaves the param undefined rather than failing the page. The page
 * gives the same kinds to `useSheet`.
 */
export function sheetParam<K extends SheetKind>(kinds: readonly K[]) {
  return z
    .custom<SheetId<K>>(
      (value) => kinds.some((kind) => isId(kind, value)),
      'Not an id this page opens in its sheet',
    )
    .optional()
    .catch(undefined);
}

/**
 * The `sheet` param's one companion, `originalStart`: which occurrence of a series the sheet shows,
 * by its original start (InstanceStart). An all-day occurrence's is its day, `2026-06-05`; a timed
 * one's an instant in ISO form, `2026-06-16T14:30:00.000Z`. Anything else is dropped.
 */
export const originalStartParamSchema = z.union([
  dateStringSchema,
  z.iso.datetime({ offset: true }),
]);

/** An original start as the `originalStart` param writes it. */
export function originalStartParam(start: InstanceStart): string {
  return isDay(start) ? start : start.toISOString();
}

/** The original start an `originalStart` param names: a day as it is, an instant as a Date. */
export function originalStartOfParam(param: string): InstanceStart {
  return isDateString(param) ? param : new Date(param);
}
