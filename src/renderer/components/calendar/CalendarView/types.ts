import { type CSSProperties, type ReactNode } from 'react';
import { type EventClickInfo, type EventInput } from '@fullcalendar/react';
import { TaskStatus } from '@common/types';
import { type TimeFormat } from '../calendar-events';

export type CalendarViewMode = 'week' | 'day' | 'month';

/**
 * The display hints CalendarView reads from an event's `extendedProps` (the adapter's
 * `toEventInputs` sets them from core's event).
 */
export interface CalendarViewEventProps {
  /**
   * `event` (default), a `task` (its status icon in place of the colour bar: all-day on the day
   * it is due, or scheduled on the grid), `focus` time (neutral, dashed) or `out-of-office` (a
   * neutral all-day chip; a timed one is drawn as focus time)
   */
  kind?: 'event' | 'task' | 'focus' | 'out-of-office';
  /** a task's status: its icon, and a completed or cancelled one is struck through */
  status?: TaskStatus;
  /** the event is tentative, or you answered "maybe": dashed at 70% */
  tentative?: boolean;
  /** you declined: dimmed */
  declined?: boolean;
  /**
   * a time offered, nobody's yet: a dashed outline with a "+" (Schedule time draws the next free
   * hours so). Give its input `interactive: true` and `editable: false`: a click, or ↵ with it
   * focused, calls `onSuggestionTake` in place of `onEventClick`
   */
  suggested?: boolean;
  /** the event has a meeting link: the video icon */
  meeting?: boolean;
  /**
   * what `selectedEventId` is matched against besides the item's own id: the task a scheduled
   * stretch is for, so each of them is selected while that task's sheet is open
   */
  selectionId?: string;
  /**
   * an occurrence drawn from a repeating event's rule: the series' id. The view hands it on as the
   * item's `id` and matches `selectedEventId` against it, with `selectedStart` saying which
   * occurrence is selected. The input's own `id` must still be its own (FullCalendar keys what it
   * draws by `id`, so inputs sharing one are drawn as one, and drags them together)
   */
  occurrenceOf?: string;
  /**
   * Where a drag may let a movable item go (`startEditable`): `'days'`, the all-day row and the
   * month's days; `'times'`, the hours; `'both'`. By default it stays where it is drawn: an all-day
   * item on days, a timed one on the hours. A task due on a day takes `'both'` (dropped on the
   * hours it is scheduled there), or `'times'` when its due date is its provider's
   */
  dropOn?: 'days' | 'times' | 'both';
  /**
   * a timed item a day or longer, which its input draws across its days (`allDay: true`, on the
   * all-day row and as a chip in the month, as Google Calendar draws one): the instants it starts
   * and ends. The view hands these on as the item's `start` and `end`, with `allDay: false`, and
   * compares `selectedStart` with its start
   */
  timed?: { start: Date; end: Date };
}

/** An event as CalendarView hands it to a callback: one occurrence, as drawn. */
export interface CalendarViewEvent {
  id: string;
  title: string;
  /** where this occurrence starts: for an expanded series, its start in the series */
  start: Date;
  end: Date | null;
  allDay: boolean;
  /** the event's `extendedProps`: the display hints and whatever the adapter put beside them */
  props: CalendarViewEventProps & Record<string, unknown>;
}

export interface CalendarViewSelection {
  start: Date;
  /** exclusive; a click selects one 15-minute slot, or one day in the month and all-day row */
  end: Date;
  allDay: boolean;
}

/**
 * An item on the view moved (dragged) or resized: where it is drawn now, and where it was. The view
 * draws it at once where it was let go; the page saves the change, or calls `revert` to put it back
 * (the change was refused, failed or became something else, such as time scheduled for a task).
 */
export interface CalendarViewChange {
  kind: 'move' | 'resize';
  event: CalendarViewEvent;
  oldEvent: CalendarViewEvent;
  revert: () => void;
}

/** A row dragged from outside the view (a `useCalendarDragSource` item) and let go on it. */
export interface CalendarViewDrop {
  /** the row's `data-calendar-drag` */
  id: string;
  /** where it was let go, snapped to 15 minutes; a day's midnight on the all-day row or a month day */
  start: Date;
  allDay: boolean;
}

export interface CalendarViewProps {
  view: CalendarViewMode;
  /** a day in the range shown: the week, the day or the month */
  date: Date;
  /**
   * What is drawn, as FullCalendar event input: every event (and task) that may occur in the
   * range shown, each with its own `color`; a series as one input per occurrence, with no
   * `groupId` (FullCalendar drags items that share one together). Pass the same objects for
   * events that did not change: it compares the array item by item, takes the same items as no change, and otherwise keeps an event's element by its `id`.
   */
  events: EventInput[];
  /** the first column: 1 for Monday (default), 0 for Sunday */
  firstDay?: 0 | 1;
  timeFormat?: TimeFormat;
  /** leaves Saturday and Sunday out */
  hideWeekends?: boolean;
  /** the current time (the red line, today's disc); defaults to the clock */
  now?: Date;
  /** the first and last hour drawn by the week and day views (0 and 24) */
  startHour?: number;
  endHour?: number;
  /** the hour the week and day views scroll to (8) */
  scrollToHour?: number;
  /**
   * events listed in a month day, or a day of the all-day row, before "+N more" (3). In the month
   * it opens that day; on the all-day row it expands the row (`onAllDayExpandedChange`), or
   * without that opens the day, whose own row then lists them all
   */
  maxEvents?: number;
  /**
   * the week's and day's all-day row held at least this many lines tall (each 22px chip and its
   * 4px), while what fills it is still being read: the lines it had when it was last drawn, so
   * the hours under it don't move when the events arrive. One line by default
   */
  allDayRows?: number;
  /** the event or task shown as selected (its sheet is open): an item's id, or its `selectionId` */
  selectedEventId?: string;
  /**
   * with `selectedEventId` of a repeating event: the start of the one occurrence selected, so the
   * series' other occurrences are not marked with it. It narrows only occurrences drawn from the
   * series' rule; an event drawn from a row of its own (a one-off, or a moved occurrence) is
   * selected by its id whatever this says
   */
  selectedStart?: Date;
  /** the label of the all-day row's gutter */
  allDayLabel?: ReactNode;
  /** the all-day row lists every item, not `maxEvents` a day and "+N more" */
  allDayExpanded?: boolean;
  /**
   * some day has more all-day items than `maxEvents`: the gutter then has the row's toggle (it
   * has it while expanded too, to collapse by)
   */
  allDayOverflows?: boolean;
  /**
   * given, the all-day row collapses and expands: by the chevron under its label ("Show all",
   * "Show fewer"), and "+N more" expands it
   */
  onAllDayExpandedChange?: (expanded: boolean) => void;
  onEventClick?: (event: CalendarViewEvent, info: EventClickInfo) => void;
  /**
   * given, each selected timed item (`selectedEventId`) has a × in its corner, on hover or focus,
   * which calls this in place of `onEventClick`: `removeLabel` names it ("Unschedule")
   */
  onEventRemove?: (event: CalendarViewEvent) => void;
  removeLabel?: string;
  /** a `suggested` item clicked (or ↵ on it): take the time it offers */
  onSuggestionTake?: (event: CalendarViewEvent) => void;
  /** a range dragged (or a slot clicked) on empty grid */
  onSelect?: (selection: CalendarViewSelection) => void;
  /** a month date or "+N more": opens that day */
  onDayClick?: (day: Date) => void;
  /** a row dragged in from a `useCalendarDragSource` list was let go on the view */
  onDrop?: (drop: CalendarViewDrop) => void;
  /**
   * given, items move (dragged where their `dropOn` allows) and resize (by either end), except
   * those whose input turns it off: `editable: false` for both, `startEditable: false` or
   * `durationEditable: false` for one. Without it nothing on the view moves.
   */
  onEventChange?: (change: CalendarViewChange) => void;
  className?: string;
  style?: CSSProperties;
}
