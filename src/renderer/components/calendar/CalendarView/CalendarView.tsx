import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import FullCalendar, {
  type CalendarRef,
  type DateSelectInfo,
  type DayCellInfo,
  type DayHeaderInfo,
  type DropInfo,
  type EventApi,
  type EventClickInfo,
  type EventDisplayInfo,
  type EventDropInfo,
  type EventInput,
  type EventResizeDoneInfo,
} from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import interactionPlugin, { Draggable } from '@fullcalendar/react/interaction';
import timeGridPlugin from '@fullcalendar/react/timegrid';
// FullCalendar's layout only; everything it looks like comes from the classes below
import '@fullcalendar/react/skeleton.css';
import { animate, useReducedMotionConfig, type DOMKeyframesDefinition } from 'motion/react';
import { DURATION, EASE } from '@renderer/styles/tokens';
import { cn } from '../../lib/cn';
import { ColourBar } from '../../ui/ColourBar';
import { Icon } from '../../ui/Icon';
import { Add, Close } from '../../ui/icons';
import { TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import type { CalendarEvent } from '../../types';
import { AllDayEvent, EventBlock, NowIndicator } from '../EventBlock';
import { calendarEventOrder } from './event-order';
import { formatHour, formatShortTime, formatTimeRange, type TimeFormat } from '../calendar-events';
import styles from './CalendarView.module.css';

export type CalendarViewMode = 'week' | 'day' | 'month';

const FULLCALENDAR_VIEW: Record<CalendarViewMode, string> = {
  week: 'timeGridWeek',
  day: 'timeGridDay',
  month: 'dayGridMonth',
};

const PLUGINS = [timeGridPlugin, dayGridPlugin, interactionPlugin];

/** pixels per hour, and the height under which a block is compact (title only) */
const HOUR_HEIGHT = 48;
const COMPACT_BELOW = 40;
/**
 * A month week's height with `maxEvents` lines in each cell: 6px padding top and bottom, the 24px
 * date, the 20px lines 2px apart, and the "+N more" line. Six such weeks under the 32px weekday row
 * need ~760px; a shorter view (a 640px window) fits fewer lines a cell instead of scrolling.
 */
const monthWeekHeight = (lines: number) => 12 + 24 + lines * 22 + 20;
const MONTH_WEEKS = 6;
const WEEKDAY_ROW = 32;
/** the week and day views open a quarter hour above `scrollToHour`, so its label shows whole */
const SCROLL_MARGIN_MINUTES = 15;

/** "07:45:00": the time a quarter hour before `hour`, as FullCalendar's scrollTime takes it */
function scrollTimeBefore(hour: number): string {
  const minutes = Math.max(0, hour * 60 - SCROLL_MARGIN_MINUTES);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`;
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });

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
   * there to plan around, not the point of the view: dimmed as a declined event is, without
   * saying you declined it (Schedule time draws other tasks' time so)
   */
  muted?: boolean;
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
}

/**
 * Whether a movable item may be let go where a drag is: on the all-day row or a month day
 * (`allDay`), or on the hours. See `dropOn`.
 */
export function dropAllowed(
  item: { allDay: boolean; props: CalendarViewEventProps },
  allDay: boolean,
): boolean {
  const on = item.props.dropOn ?? (item.allDay ? 'days' : 'times');
  return on === 'both' || on === (allDay ? 'days' : 'times');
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
  /** events listed in a month day, or the all-day row's day, before "+N more" (3) */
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

/** Saturday and Sunday, by FullCalendar's day of the week (0 for Sunday). */
const isWeekend = (dow: number) => dow === 0 || dow === 6;

/**
 * DevBrain's FullCalendar theme: a class from the CSS module for each part FullCalendar draws,
 * in place of one of its own themes. `skeleton.css` gives the layout and nothing else.
 */
const THEME = {
  className: styles.calendar,
  viewClass: styles.calendarView,
  tableHeaderClass: styles.tableHeader,
  // the week and day views' headers, and the month's weekday row
  dayHeaderRowClass: styles.headerRow,
  dayHeaderClass: styles.dayHeader,
  dayHeaderInnerClass: styles.dayHeaderInner,
  dayHeaderDividerClass: styles.headerDivider,
  dayHeaderAlign: 'start' as const,
  // the all-day row
  allDayHeaderClass: styles.allDayHeader,
  allDayHeaderInnerClass: styles.allDayHeaderInner,
  allDayDividerClass: styles.divider,
  // the hours
  slotHeaderRowClass: styles.slotRow,
  slotHeaderClass: styles.slotHeader,
  slotHeaderDividerClass: styles.slotHeaderDivider,
  slotLaneClass: styles.slotLane,
  // a day's column: the line at its start; a weekend's a shade quieter
  dayLaneClass: (info: { dow: number }) =>
    cn(styles.dayLane, isWeekend(info.dow) && styles.weekend),
  dayLaneInnerClass: styles.dayLaneInner,
  // the gutter shows the hours alone, as a calendar's does: now is the red line across today
  nowIndicatorHeaderClass: styles.hidden,
  nowIndicatorLineClass: styles.nowLine,
  // the month's weeks and cells, and the all-day row's cells
  dayRowClass: styles.dayRow,
  dayCellClass: (info: { dow: number }) =>
    cn(styles.dayCell, isWeekend(info.dow) && styles.weekend),
  dayCellInnerClass: styles.dayCellInner,
  dayCellTopClass: styles.dayCellTop,
  dayCellBottomClass: styles.dayCellBottom,
  fillerClass: styles.filler,
  // events: FullCalendar's own frame is bare, the content draws the event
  blockEventClass: styles.blockEvent,
  blockEventInnerClass: styles.eventInner,
  rowEventClass: styles.rowEvent,
  rowEventInnerClass: styles.eventInner,
  columnEventClass: styles.columnEvent,
  columnEventInnerClass: styles.eventInner,
  // a timed item that resizes: FullCalendar takes the elements before and after its content as
  // the handles, and draws them only when they have a class
  columnEventBeforeClass: (info: { isStartResizable: boolean }) =>
    info.isStartResizable ? cn(styles.resizer, styles.resizerStart) : '',
  columnEventAfterClass: (info: { isEndResizable: boolean }) =>
    info.isEndResizable ? cn(styles.resizer, styles.resizerEnd) : '',
  // and an all-day one, along its left and right ends
  rowEventBeforeClass: (info: { isStartResizable: boolean }) =>
    info.isStartResizable ? cn(styles.rowResizer, styles.rowResizerStart) : '',
  rowEventAfterClass: (info: { isEndResizable: boolean }) =>
    info.isEndResizable ? cn(styles.rowResizer, styles.rowResizerEnd) : '',
  listItemEventClass: styles.rowEvent,
  listItemEventInnerClass: styles.eventInner,
  moreLinkClass: styles.moreLink,
  rowMoreLinkClass: styles.rowMoreLink,
  navLinkClass: styles.navLink,
  highlightClass: styles.highlight,
  popoverClass: styles.popover,
};

/**
 * The calendar's week, day and month views: FullCalendar, drawn as the design system. Timed events
 * are `EventBlock`s (compact under 40px), all-day ones `AllDayEvent` chips (in the month
 * too, across the days they last), a month's timed events and tasks one line each. Presentational: the page passes the events and drives `view` and `date`.
 */
export function CalendarView({
  view,
  date,
  events,
  firstDay = 1,
  timeFormat = '12',
  hideWeekends = false,
  now,
  startHour = 0,
  endHour = 24,
  scrollToHour = 8,
  maxEvents = 3,
  allDayRows,
  selectedEventId,
  selectedStart,
  allDayLabel = 'All day',
  onEventClick,
  onSuggestionTake,
  onEventRemove,
  removeLabel = 'Remove',
  onSelect,
  onDayClick,
  onDrop,
  onEventChange,
  className,
  style,
}: CalendarViewProps) {
  const calendarRef = useRef<CalendarRef>(null);
  // the first hour's line is the all-day row's, at the top of the scroller: its label would be cut
  const slotHeaderInnerClass = useCallback(
    (info: { isFirst: boolean }) => cn(styles.slotHeaderInner, info.isFirst && styles.hidden),
    [],
  );
  const [viewRef, monthFits] = useMonthFits(maxEvents);

  // `initialView` and `initialDate` are read once: later changes go through the API. Compared
  // with what was last applied rather than skipped on mount, as StrictMode runs the effect twice
  // on mount, and a `changeView` then lands while FullCalendar measures its first layout (a
  // "ResizeObserver loop" error)
  const time = date.getTime();
  // what FullCalendar shows, and what the props ask for: they differ while a move is under way
  const applied = useRef({ view, time });
  const wanted = useRef({ view, time });
  // A step to another range moves: the days slide 12px the way time went as they fade (100ms),
  // then the new range comes in from the other side (150ms, ease-out), the gutter staying where
  // it is (`moveFrames`); a change of view only fades. Under reduced motion only the fades remain.
  // While the old range leaves it keeps its own events, so it never empties first; once it has
  // gone the new events are handed over, then the view lands on the new range (so its first frame
  // has them) and comes in. A step taken meanwhile waits for the move under way to end (150ms at
  // most), then moves from there: a move is never cut short, so no animation is cancelled.
  const stage = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotionConfig() ?? false;
  const [phase, setPhase] = useState<
    { kind: 'idle' } | { kind: 'leaving' } | { kind: 'landing'; move: Move } | { kind: 'arriving' }
  >({ kind: 'idle' });
  const [drawnEvents, setDrawnEvents] = useState(events);
  if (phase.kind !== 'leaving' && drawnEvents !== events) setDrawnEvents(events);
  // FullCalendar to what the props ask for now
  const land = useCallback(() => {
    applied.current = wanted.current;
    const { view: to, time: at } = applied.current;
    calendarRef.current?.getApi().changeView(FULLCALENDAR_VIEW[to], new Date(at));
  }, []);
  useEffect(() => {
    wanted.current = { view, time };
    if (phase.kind !== 'idle') return;
    if (applied.current.view === view && applied.current.time === time) return;
    const api = calendarRef.current?.getApi();
    const element = stage.current;
    if (!api || !element) return land();
    const { activeStart, activeEnd } = api.view;
    const sameView = applied.current.view === view;
    // a date in the range shown (Today on this week): nothing moves
    if (sameView && time >= activeStart.getTime() && time < activeEnd.getTime()) return land();
    // a step moves the days (left as time goes forward); a new view fades whole, its layout new
    const move: Move = sameView
      ? { kind: 'step', shift: reduced ? 0 : time > activeStart.getTime() ? -12 : 12 }
      : { kind: 'view' };
    setPhase({ kind: 'leaving' });
    void animate(element, moveFrames(move, 'out'), {
      duration: DURATION['duration-fast'],
      ease: 'linear',
    }).then(() => setPhase({ kind: 'landing', move }));
  }, [view, time, phase.kind, reduced, land]);
  // the new events are drawn (out of sight): the view moves to the new range and comes in, then
  // is idle, which takes a step that waited
  useLayoutEffect(() => {
    if (phase.kind !== 'landing' || !stage.current) return;
    land();
    setPhase({ kind: 'arriving' });
    void animate(stage.current, moveFrames(phase.move, 'in'), {
      duration: DURATION['duration-normal'],
      ease: EASE['ease-out'],
    }).then(() => setPhase({ kind: 'idle' }));
  }, [phase, land]);

  const removable = onEventRemove != null;
  const eventContent = useCallback(
    (arg: EventDisplayInfo) => {
      const hints = arg.event.extendedProps as CalendarViewEventProps;
      const remove =
        removable &&
        !arg.event.allDay &&
        selectedEventId != null &&
        (itemId(arg.event) === selectedEventId || hints.selectionId === selectedEventId);
      return <EventContent arg={arg} timeFormat={timeFormat} removeLabel={remove && removeLabel} />;
    },
    [timeFormat, removable, removeLabel, selectedEventId],
  );

  // the selected event, or of a series the one occurrence selected
  const selectedTime = selectedStart?.getTime();
  const eventClass = useCallback(
    ({ event }: EventDisplayInfo) => {
      const hints = event.extendedProps as CalendarViewEventProps;
      // an occurrence drawn from a series' rule is the series': `selectedStart` picks one
      const selected =
        selectedEventId != null &&
        ((itemId(event) === selectedEventId &&
          (!hints.occurrenceOf ||
            selectedTime === undefined ||
            event.start?.getTime() === selectedTime)) ||
          hints.selectionId === selectedEventId);
      return cn(
        styles.event,
        (hints.declined || hints.muted) && styles.declined,
        selected && styles.selected,
      );
    },
    [selectedEventId, selectedTime],
  );

  const handleSelect = useCallback(
    (info: DateSelectInfo) => {
      onSelect?.({ start: info.start, end: info.end, allDay: info.allDay });
      info.view.calendar.unselect();
    },
    [onSelect],
  );

  const handleEventClick = useCallback(
    (info: EventClickInfo) => {
      info.jsEvent.preventDefault();
      const clicked = viewEventOf(info.event);
      // FullCalendar hears the click before React does, so the item's × is told apart here
      if ((info.jsEvent.target as Element | null)?.closest?.('[data-event-remove]')) {
        onEventRemove?.(clicked);
        return;
      }
      if (clicked.props.suggested) {
        onSuggestionTake?.(clicked);
        return;
      }
      onEventClick?.(clicked, info);
    },
    [onEventClick, onEventRemove, onSuggestionTake],
  );

  const handleDrop = useCallback(
    (info: DropInfo) => {
      // FullCalendar ends a drag from a timer, with an event that names no element
      const row = (info.draggedEl as HTMLElement | undefined) ?? draggedRow;
      // the drag is over: the row is not kept, nor taken for the next drop's
      draggedRow = undefined;
      const id = row?.dataset.calendarDrag;
      if (id) onDrop?.({ id, start: info.date, allDay: info.allDay });
    },
    [onDrop],
  );

  const handleEventDrop = useCallback(
    (info: EventDropInfo) =>
      onEventChange?.({
        kind: 'move',
        event: viewEventOf(info.event),
        oldEvent: viewEventOf(info.oldEvent),
        revert: info.revert,
      }),
    [onEventChange],
  );
  const handleEventResize = useCallback(
    (info: EventResizeDoneInfo) =>
      onEventChange?.({
        kind: 'resize',
        event: viewEventOf(info.event),
        oldEvent: viewEventOf(info.oldEvent),
        revert: info.revert,
      }),
    [onEventChange],
  );
  // a drag over the grid: only where the item's `dropOn` lets it go (a drag in from a list has
  // no item yet, and goes by `dropAccept`)
  const eventAllow = useCallback(
    (span: { allDay: boolean }, moving: EventApi | null) =>
      moving == null || dropAllowed(viewEventOf(moving), span.allDay),
    [],
  );

  const handleMoreLinkClick = useCallback(
    (arg: { date: Date; view: { type: string } }) => {
      onDayClick?.(arg.date);
      // stay in the view shown (the date is already in it): the page moves to the day
      return arg.view.type;
    },
    [onDayClick],
  );

  return (
    <div
      ref={viewRef}
      className={cn(styles.view, className)}
      style={allDayRows ? ({ ...style, '--all-day-rows': allDayRows } as CSSProperties) : style}
      data-view={view}
      // stepping to another range, until it has come in
      data-moving={phase.kind === 'idle' ? undefined : ''}
    >
      <div ref={stage} className={styles.stage}>
        <FullCalendar
          ref={calendarRef}
          plugins={PLUGINS}
          initialView={FULLCALENDAR_VIEW[view]}
          initialDate={date}
          timeZone="local"
          headerToolbar={false}
          height="100%"
          borderless
          firstDay={firstDay}
          weekends={!hideWeekends}
          now={now}
          nowIndicator
          // one array, and always one: FullCalendar then changes it in place, keeping each event's
          // element by its id (given `eventSources` as well, a change here would drop those)
          events={drawnEvents}
          // with `onEventChange`, every item moves and resizes but those whose input says not
          // (`editable`, `startEditable`, `durationEditable` false); without it, none
          editable={onEventChange != null}
          eventResizableFromStart
          eventAllow={onEventChange ? eventAllow : undefined}
          eventDrop={onEventChange ? handleEventDrop : undefined}
          eventResize={onEventChange ? handleEventResize : undefined}
          // a task's all-day chip dragged onto the hours is drawn as an hour there
          defaultTimedEventDuration={{ minutes: CALENDAR_DRAG_MINUTES }}
          selectable={onSelect != null}
          selectMirror={false}
          select={handleSelect}
          // rows dragged in from outside (`useCalendarDragSource`)
          dropAccept="[data-calendar-drag]"
          drop={onDrop ? handleDrop : undefined}
          eventClick={
            onEventClick || onEventRemove || onSuggestionTake ? handleEventClick : undefined
          }
          eventInteractive={onEventClick != null}
          navLinks={onDayClick != null}
          navLinkDayClick={onDayClick ? (day: Date) => onDayClick(day) : undefined}
          moreLinkClick={onDayClick ? handleMoreLinkClick : 'popover'}
          // the week and day views: one 48px row per hour
          slotDuration="01:00:00"
          snapDuration="00:15:00"
          slotMinHeight={HOUR_HEIGHT}
          slotMinTime={`${String(startHour).padStart(2, '0')}:00:00`}
          slotMaxTime={`${String(endHour).padStart(2, '0')}:00:00`}
          scrollTime={scrollTimeBefore(scrollToHour)}
          scrollTimeReset={false}
          // an event that starts inside another is drawn over its right part, inset, rather than both
          // squeezed side by side, so short overlapping meetings keep a readable title
          slotEventOverlap
          // 16px drawn, inside its 1px margins
          eventMinHeight={18}
          eventShortHeight={COMPACT_BELOW}
          allDayText={typeof allDayLabel === 'string' ? allDayLabel : undefined}
          allDayHeaderContent={allDayLabel}
          slotHeaderContent={(arg: { date: Date }) => formatHour(arg.date.getHours(), timeFormat)}
          eventTimeFormat={{ hour: 'numeric', minute: '2-digit', hour12: timeFormat === '12' }}
          dayHeaderContent={(arg: DayHeaderInfo) => <DayHeader arg={arg} />}
          nowIndicatorLineContent={() => <NowIndicator className={styles.now} />}
          // the month view: five or six weeks that fill the height
          fixedWeekCount={false}
          // `maxEvents` lines a cell where six weeks of them fit; in a shorter view, as many as fit
          dayMaxEvents={monthFits ? maxEvents : true}
          dayCellTopContent={(arg: DayCellInfo) => <DayNumber arg={arg} />}
          moreLinkContent={(arg: { num: number }) => `+${arg.num} more`}
          views={{ dayGridMonth: { expandRows: true } }}
          eventDisplay="block"
          eventOrder={calendarEventOrder}
          eventContent={eventContent}
          eventClass={eventClass}
          {...THEME}
          slotHeaderInnerClass={slotHeaderInnerClass}
        />
      </div>
    </div>
  );
}

/** How the view moves to another range: a step slides the days, a new view fades whole. */
type Move = { kind: 'step'; shift: number } | { kind: 'view' };

/**
 * What a move animates on the element around the calendar. A step sets `--step-x` and
 * `--step-opacity`, which only the days read while the view is `data-moving` (their headers, the
 * columns' contents, all-day items, a month's day numbers): the hour gutter, the all-day label and
 * the grid's lines stay where they are. A new view fades the element whole.
 */
function moveFrames(move: Move, way: 'out' | 'in'): DOMKeyframesDefinition {
  if (move.kind === 'view') return way === 'out' ? { opacity: 0 } : { opacity: [0, 1] };
  return way === 'out'
    ? { '--step-x': `${move.shift}px`, '--step-opacity': 0 }
    : { '--step-x': [`${-move.shift}px`, '0px'], '--step-opacity': [0, 1] };
}

/** The id of the item an event draws: a series' occurrence is the series' (`occurrenceOf`). */
function itemId(event: EventApi): string {
  return (event.extendedProps as CalendarViewEventProps).occurrenceOf ?? event.id;
}

/** FullCalendar's event as the view hands it to a callback: one occurrence, as drawn. */
function viewEventOf(event: EventApi): CalendarViewEvent {
  return {
    id: itemId(event),
    title: event.title,
    start: event.start!,
    end: event.end,
    allDay: event.allDay,
    props: event.extendedProps as CalendarViewEvent['props'],
  };
}

function EventContent({
  arg,
  timeFormat,
  removeLabel,
}: {
  arg: EventDisplayInfo;
  timeFormat: TimeFormat;
  /** the item has a × that removes it, named this */
  removeLabel?: string | false;
}) {
  const { event } = arg;
  const hints = event.extendedProps as CalendarViewEventProps;
  const color = arg.color || undefined;
  const neutral = hints.kind === 'out-of-office' || hints.kind === 'focus';
  const start = event.start!;
  const end = event.end ?? new Date(start.getTime() + 60 * 60 * 1000);

  const task = hints.kind === 'task';
  const closed =
    task && (hints.status === TaskStatus.COMPLETED || hints.status === TaskStatus.CANCELLED);

  // an all-day event in the month: its chip, in its colour, across the days it lasts (a week's
  // part of it each week); a task due that day stays a line
  if (arg.view.type === 'dayGridMonth' && event.allDay && !task) {
    return (
      <AllDayEvent
        title={event.title}
        color={color}
        kind={hints.kind === 'out-of-office' ? 'out-of-office' : 'event'}
        tabIndex={-1}
        className={cn(styles.chip, styles.monthChip)}
      />
    );
  }

  if (arg.view.type === 'dayGridMonth') {
    return (
      <span
        className={cn(
          styles.line,
          hints.tentative && styles.tentative,
          neutral && styles.neutral,
          closed && styles.closed,
        )}
      >
        {task ? (
          <StatusIcon status={hints.status ?? TaskStatus.NOT_STARTED} size={12} />
        ) : (
          <ColourBar color={neutral ? 'var(--muted-foreground)' : color} />
        )}
        {!event.allDay && arg.isStart && (
          <span className={styles.lineTime}>{formatShortTime(start, timeFormat)}</span>
        )}
        {/* a cell is narrow, so most titles are cut: the whole one shows on hover */}
        <span className={styles.lineTitle} title={event.title}>
          {event.title}
        </span>
      </span>
    );
  }

  // a time offered: a dashed outline, "+", what taking it does and its hours
  if (hints.suggested && !event.allDay) {
    return (
      <span className={styles.suggested}>
        <Icon icon={Add} size={12} />
        <span className={styles.suggestedText}>
          <span className={styles.suggestedTitle}>{event.title}</span>
          {!arg.isShort && (
            <span className={styles.suggestedTime}>{formatTimeRange(start, end, timeFormat)}</span>
          )}
        </span>
      </span>
    );
  }

  if (event.allDay && task) {
    return (
      <AllDayEvent
        title={event.title}
        kind="task"
        status={hints.status}
        tabIndex={-1}
        className={styles.chip}
      />
    );
  }

  if (event.allDay) {
    return (
      <AllDayEvent
        title={event.title}
        color={color}
        kind={hints.kind === 'out-of-office' ? 'out-of-office' : 'event'}
        tabIndex={-1}
        className={styles.chip}
      />
    );
  }

  // by the height of what is drawn, which for an event that lasts past midnight is each day's
  // part of it, not the whole event
  const compact = arg.isShort;
  const range = formatTimeRange(start, end, timeFormat);
  const block = (
    <EventBlock
      title={event.title}
      time={compact ? undefined : range}
      color={color}
      kind={hints.kind === 'out-of-office' ? 'focus' : (hints.kind ?? 'event')}
      status={hints.status}
      tentative={hints.tentative}
      meeting={!compact && hints.meeting}
      size={compact ? 'compact' : 'default'}
      tabIndex={-1}
      className={styles.block}
    />
  );
  if (!removeLabel) return block;
  return (
    <>
      {block}
      <button
        type="button"
        className={styles.remove}
        data-event-remove=""
        aria-label={removeLabel}
        title={removeLabel}
      >
        <Icon icon={Close} size={12} />
      </button>
    </>
  );
}

function DayHeader({ arg }: { arg: DayHeaderInfo }) {
  const weekday = <span className={styles.weekday}>{WEEKDAY.format(arg.date)}</span>;
  if (arg.view.type === 'dayGridMonth') return weekday;
  return (
    <span className={styles.dayHead}>
      {weekday}
      <span className={cn(styles.date, arg.isToday && styles.today)}>{arg.date.getDate()}</span>
    </span>
  );
}

function DayNumber({ arg }: { arg: DayCellInfo }) {
  if (arg.view.type !== 'dayGridMonth') return null;
  // `arg.date` is FullCalendar's own marker (the local date written as UTC): use its text
  return (
    <span
      className={cn(styles.dayNumber, arg.isToday && styles.today, arg.isOther && styles.outside)}
    >
      {arg.dayNumberText}
    </span>
  );
}

// the row a drag started on: read when it is let go, as FullCalendar's drop may not name it.
// Shared by the list dragged from (`useCalendarDragSource`) and the view dropped on, which are
// apart in the tree; one pointer drags one row at a time. Cleared when the drop is handled
let draggedRow: HTMLElement | undefined;
/**
 * How far the pointer moves, in pixels, before a press on a row is a drag and not a click: given to
 * FullCalendar's `Draggable` (`minDistance`) and used by the click guard, so the two agree.
 */
const DRAG_DISTANCE = 5;

/** how long a row dragged onto the grid is drawn, and scheduled, for */
export const CALENDAR_DRAG_MINUTES = 60;

/**
 * Makes the rows marked `data-calendar-drag` inside `ref`'s element draggable onto a
 * `CalendarView`, whose `onDrop` is given the row's id and where it was let go. Over the grid the
 * row is previewed as a task's hour (its `data-calendar-drag-title` and `-status`); elsewhere a
 * copy of the row follows the pointer. `enabled` false leaves the rows as they are.
 * `onDragChange` hears a drag start (the press has moved far enough) and end (the row let go,
 * after the view has heard the drop): a list in a popover steps aside meanwhile, so the grid
 * under it can take the row, and comes back after.
 */
export function useCalendarDragSource(
  ref: RefObject<HTMLElement | null>,
  enabled = true,
  onDragChange?: (dragging: boolean) => void,
): void {
  // the latest listener, so a new function each render doesn't set the rows up again
  const dragChange = useRef(onDragChange);
  useEffect(() => {
    dragChange.current = onDragChange;
  });
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    const draggable = new Draggable(element, {
      itemSelector: '[data-calendar-drag]',
      // the same distance the click guard below takes a press to be a drag at
      minDistance: DRAG_DISTANCE,
      eventData: (row) => {
        draggedRow = row;
        const status = Number(row.dataset.calendarDragStatus);
        return {
          title: row.dataset.calendarDragTitle ?? '',
          duration: { minutes: CALENDAR_DRAG_MINUTES },
          // the page adds what was dropped: the preview is not kept as an event
          create: false,
          extendedProps: {
            kind: 'task',
            status: status in TaskStatus ? (status as TaskStatus) : undefined,
          } satisfies CalendarViewEventProps,
        };
      },
    });
    // A press that became a drag is not a click: the click that may follow it, on the row or
    // wherever it was let go, is stopped before anything hears it. The next press starts afresh.
    let press: { x: number; y: number } | undefined;
    let dragged = false;
    const onDown = (event: PointerEvent) => {
      dragged = false;
      const row = (event.target as Element).closest?.('[data-calendar-drag]');
      press = row && element.contains(row) ? { x: event.clientX, y: event.clientY } : undefined;
    };
    const onMove = (event: PointerEvent) => {
      if (!press || dragged) return;
      dragged = Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_DISTANCE;
      if (dragged) dragChange.current?.(true);
    };
    // let go: FullCalendar hears the drop on the same pointerup, from the document, before this
    // runs after it (bubbling, on the window), so the list comes back once the drop is handled
    const onUp = () => {
      if (dragged) dragChange.current?.(false);
    };
    const onClick = (event: MouseEvent) => {
      if (dragged) {
        event.stopPropagation();
        event.preventDefault();
      }
      dragged = false;
      press = undefined;
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      draggable.destroy();
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [ref, enabled]);
}

/**
 * A `CalendarEvent` (the shape the stories and screens describe events in) as FullCalendar input,
 * its colour a swatch name and its kind, status, tentative and meeting in `extendedProps`.
 */
export function calendarEventInput(event: CalendarEvent): EventInput {
  const props: CalendarViewEventProps = {
    kind: event.kind,
    status: event.status,
    tentative: event.tentative,
    meeting: event.meeting,
  };
  // FullCalendar refines every key present, so a missing colour is left out, not undefined
  return {
    id: event.id,
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: event.allDay ?? false,
    ...(event.color && { color: event.color }),
    extendedProps: props,
  };
}

/**
 * Whether six month weeks of `maxEvents` lines each fit the view's height, measured as the view
 * resizes. Assumed to fit until measured (and where there is no ResizeObserver).
 */
function useMonthFits(maxEvents: number) {
  const [height, setHeight] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element || typeof ResizeObserver === 'undefined') return;
    observer.current = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.current.observe(element);
  }, []);
  const fits = height === null || height >= WEEKDAY_ROW + MONTH_WEEKS * monthWeekHeight(maxEvents);
  return [ref, fits] as const;
}
