import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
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
import { TaskStatus } from '@common/types';
import { NowIndicator } from '../EventBlock';
import { IconButton } from '../../ui/IconButton';
import { ChevronDown, ChevronUp } from '../../ui/icons';
import { calendarEventOrder } from './event-order';
import { formatHour } from '../calendar-events';
import styles from './CalendarView.module.css';
import {
  CalendarViewEvent,
  CalendarViewEventProps,
  CalendarViewMode,
  CalendarViewProps,
} from './types';
import { THEME } from './theme';
import { EventContent } from './EventContent';
import type { CalendarEvent } from '../../types';

const FULLCALENDAR_VIEW: Record<CalendarViewMode, string> = {
  week: 'timeGridWeek',
  day: 'timeGridDay',
  month: 'dayGridMonth',
};

const PLUGINS = [timeGridPlugin, dayGridPlugin, interactionPlugin];

/** pixels per hour, and the height under which a block is compact (title only) */
const HOUR_HEIGHT = 48;
const COMPACT_BELOW = 40;
/** the week and day views open a quarter hour above `scrollToHour`, so its label shows whole */
const SCROLL_MARGIN_MINUTES = 15;

/** "07:45:00": the time a quarter hour before `hour`, as FullCalendar's scrollTime takes it */
function scrollTimeBefore(hour: number): string {
  const minutes = Math.max(0, hour * 60 - SCROLL_MARGIN_MINUTES);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`;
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
  allDayExpanded = false,
  allDayOverflows = false,
  onAllDayExpandedChange,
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
            (hints.timed?.start ?? event.start)?.getTime() === selectedTime)) ||
          hints.selectionId === selectedEventId);
      return cn(styles.event, hints.declined && styles.declined, selected && styles.selected);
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

  const collapsible = onAllDayExpandedChange != null;
  const handleMoreLinkClick = useCallback(
    (arg: { date: Date; view: { type: string } }) => {
      // the all-day row's, where it expands: the rest are shown where they are
      if (collapsible && arg.view.type !== 'dayGridMonth') onAllDayExpandedChange(true);
      else onDayClick?.(arg.date);
      // stay in the view shown (the date is already in it): the page moves to the day
      return arg.view.type;
    },
    [onDayClick, collapsible, onAllDayExpandedChange],
  );
  // the gutter's label, and under it the row's toggle while it holds more than it shows collapsed
  const allDayHeader = (
    <>
      {allDayLabel}
      {collapsible && (allDayOverflows || allDayExpanded) && (
        <IconButton
          size="sm"
          tone="muted"
          className={styles.allDayToggle}
          icon={allDayExpanded ? ChevronUp : ChevronDown}
          label={allDayExpanded ? 'Show fewer' : 'Show all'}
          aria-expanded={allDayExpanded}
          onClick={() => onAllDayExpandedChange(!allDayExpanded)}
        />
      )}
    </>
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
          moreLinkClick={onDayClick || collapsible ? handleMoreLinkClick : 'popover'}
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
          allDayHeaderContent={allDayHeader}
          slotHeaderContent={(arg: { date: Date }) => formatHour(arg.date.getHours(), timeFormat)}
          eventTimeFormat={{ hour: 'numeric', minute: '2-digit', hour12: timeFormat === '12' }}
          dayHeaderContent={(arg: DayHeaderInfo) => <DayHeader arg={arg} />}
          nowIndicatorLineContent={() => <NowIndicator className={styles.now} />}
          // the month view: five or six weeks that fill the height
          fixedWeekCount={false}
          // The month: `maxEvents` lines a cell where six weeks of them fit; in a shorter view, as
          // many as fit. The all-day row: `maxEvents` a day, or every item once expanded; a day
          // view that can't be expanded lists them all, as it is where "+N more" leads
          dayMaxEvents={
            view === 'month'
              ? monthFits
                ? maxEvents
                : true
              : allDayExpanded || (view === 'day' && !collapsible)
                ? false
                : maxEvents
          }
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
  const props = event.extendedProps as CalendarViewEvent['props'];
  // a timed item drawn across its days is handed on as the timed item it is
  const { timed } = props;
  return {
    id: itemId(event),
    title: event.title,
    start: timed?.start ?? event.start!,
    end: timed ? timed.end : event.end,
    allDay: timed ? false : event.allDay,
    props,
  };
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

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });

export function DayHeader({ arg }: { arg: DayHeaderInfo }) {
  const weekday = <span className={styles.weekday}>{WEEKDAY.format(arg.date)}</span>;
  if (arg.view.type === 'dayGridMonth') return weekday;
  return (
    <span className={styles.dayHead}>
      {weekday}
      <span className={cn(styles.date, arg.isToday && styles.today)}>{arg.date.getDate()}</span>
    </span>
  );
}

export function DayNumber({ arg }: { arg: DayCellInfo }) {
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
 * A month week's height with `maxEvents` lines in each cell: 6px padding top and bottom, the 24px
 * date, the 20px lines 2px apart, and the "+N more" line. Six such weeks under the 32px weekday row
 * need ~760px; a shorter view (a 640px window) fits fewer lines a cell instead of scrolling.
 */
const monthWeekHeight = (lines: number) => 12 + 24 + lines * 22 + 20;

const MONTH_WEEKS = 6;

const WEEKDAY_ROW = 32;

/**
 * Whether six month weeks of `maxEvents` lines each fit the view's height, measured as the view
 * resizes. Assumed to fit until measured (and where there is no ResizeObserver).
 */
export function useMonthFits(maxEvents: number) {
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
