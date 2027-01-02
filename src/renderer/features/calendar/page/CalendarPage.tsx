import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { DateTime } from 'luxon';
import { isId, type EventId, type TaskId } from '@common/ids';
import type { Event, OriginalStart } from '@common/types';
import { originalStartFromDate } from '@common/original-starts';
import { toDateString } from '@common/dates';
import { type EventInputProps } from '@renderer/shared/lib/calendar';
import {
  CalendarView,
  Skeleton,
  type CalendarViewChange,
  useFormat,
  type CalendarViewDrop,
  type CalendarViewEvent,
  CALENDAR_DRAG_MINUTES,
  type CalendarViewSelection,
  Page,
  PageToolbar,
} from '@renderer/components';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useSheet } from '@renderer/sheets/use-sheet';
import { KeyScope, useCalendarCommands } from '@renderer/keyboard';
import { originalStartParam } from '@renderer/shared/lib/sheet';
import { originalStartOf } from '@common/original-starts';
import {
  defaultDurationMinutes,
  draftForDay,
  draftFromSelection,
} from '../components/create/CreateEventDialog';
import { useCreateEvent } from '../hooks/use-create-event';
import {
  CalendarHeaderEnd,
  CalendarHeaderStart,
  headerLayout,
} from '../components/header/CalendarHeader';
import { ToSchedule } from '../components/schedule/ToSchedule';
import { CalendarItemCard, type CardTarget } from '../components/cards/CalendarItemCard';
import type { ShownTiming } from '../lib/timing';
import { neighbouringRanges, rangeOptionsOf, stepDate, visibleRange } from '../lib/range';
import { allDayRows, rememberAllDayRows, rememberedAllDayRows } from '../lib/all-day';
import {
  CALENDAR_SHEET_KINDS,
  openEventSearch,
  tasksShown,
  type CalendarSearch,
  type CalendarViewParam,
} from '../api/search';
import { useCalendarSearch } from '../hooks/use-calendar-search';
import { usePendingMoves, withPendingMoves } from '../hooks/use-pending-moves';
import { withEventDraft } from '../lib/event-draft';
import { useMoveEvent, type EventMoved } from '../hooks/use-move-event';
import { useMoveTask } from '../hooks/use-move-task';
import { useSelectedOccurrence } from '../hooks/use-selected-occurrence';
import { useCalendarItems, usePrefetchRanges } from '../hooks/use-calendar-items';
import styles from './CalendarPage.module.css';
import { useSettings } from '@renderer/shared/hooks/use-settings';
import { useOpenWorkspace } from '@renderer/shared/hooks/use-open-workspace';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

// events in a month day, or in the all-day row's day, before "+N more"
const CALENDAR_MAX_EVENTS = 3;

/** the calendars while their read is on its way: none, so the grid draws empty */
const NO_CALENDARS: readonly never[] = [];

/** Where an item was let go, as a timing: one with no end lasts a day, or an hour on the hours. */
function droppedTiming({ start, end, allDay }: CalendarViewEvent): ShownTiming {
  const from = DateTime.fromJSDate(start);
  return { start, end: end ?? from.plus(allDay ? { days: 1 } : { hours: 1 }).toJSDate(), allDay };
}

/** The days a range covers, each its midnight. */
function daysOf(range: { start: Date; end: Date }): Date[] {
  const days: Date[] = [];
  for (
    let day = DateTime.fromJSDate(range.start);
    day.toJSDate() < range.end;
    day = day.plus({ days: 1 })
  )
    days.push(day.toJSDate());
  return days;
}

/**
 * The calendar (`/app/$workspaceId/calendar`, pages.md "Calendar (week)"): the header (the month,
 * whose popover is the month; ‹ Today ›; Filter; the view's menu) over `CalendarView`, driven by
 * the URL's `view` and `date`, with the tasks due on each day beside the events, and in the week
 * and day views the time scheduled for tasks on the grid (the Filter's "Tasks" shows both), which
 * move on the grid (`taskMoveOf`); "To schedule n", whose popover lists the tasks waiting for
 * time, dragged onto the grid; and the sheet at `?sheet=`: an event (`evt_…`), a task (`tsk_…`,
 * from the grid, "To schedule" or an event's linked tasks) or an event's note (`nte_…`). The
 * week has the whole page: nothing docks beside it but the sheet.
 */
export function CalendarPage() {
  const { trpc, ipc } = useWorkspaceApi();
  const { search, resolved, setSearch } = useCalendarSearch();
  const settings = useSettings();
  // the calendars, read by the loader for a moment at most: until they arrive the grid is drawn
  // empty, under the loading bar
  const calendarList = useQuery(trpc.calendars.list.queryOptions());
  const calendars = calendarList.data ?? NO_CALENDARS;
  const { now } = useFormat('minute');
  // the toolbar steps down as it narrows (beside the sidebar and the sheet)
  const toolbar = useRef<HTMLDivElement>(null);
  const layout = headerLayout(useWidth(toolbar));

  const options = rangeOptionsOf(settings, resolved.view);
  // the workspace's own setting (the Filter's "Tasks") and every workspace's (Settings ›
  // Calendar's "Only scheduled tasks")
  const workspace = useOpenWorkspace();
  const showTasks = workspace?.settings.calendar.showTasks ?? true;
  const { due: showDue, scheduled: showScheduled } = tasksShown(
    showTasks,
    settings.calendar.onlyScheduledTasks,
    resolved.view,
  );
  const shown = visibleRange(resolved.view, resolved.date, options);
  const items = useCalendarItems(calendars, shown, showDue, showScheduled);
  const { events, retrying } = items;
  const reading = items.reading || calendarList.isPending;
  const loading = items.loading || calendarList.isPending;
  const failed = items.failed || calendarList.isError;
  const retry = () => {
    if (calendarList.isError) void calendarList.refetch();
    items.retry();
  };
  usePrefetchRanges(
    calendars,
    neighbouringRanges(resolved.view, resolved.date, options),
    showDue,
    showScheduled,
  );
  const duration = defaultDurationMinutes(settings);

  // the sheet: each item shown in it is a history entry of its own, and so is closing it
  const sheet = useSheet({
    id: resolved.sheet,
    originalStart: resolved.originalStart,
    kinds: CALENDAR_SHEET_KINDS,
  });
  const showInSheet = sheet.show;
  const selected = useSelectedOccurrence(resolved.sheet, resolved.originalStart, now);
  const openEvent = useCallback(
    (id: EventId, start?: OriginalStart) =>
      showInSheet(id, { originalStart: start && originalStartParam(start) }),
    [showInSheet],
  );
  const createEvent = useCreateEvent(
    useCallback(
      (event: Event) =>
        setSearch(
          {
            // A series opens on its first meeting, the one on the day shown. With none named the
            // sheet takes its next one, which is in another week once the first has passed (a
            // daily event made on a Sunday afternoon): the sheet then showed a meeting the grid
            // didn't, and its changes were drawn nowhere.
            ...openEventSearch(event.id, event.recurrenceRule ? originalStartOf(event) : undefined),
            date: toDateString(event.startAt),
          },
          { push: true },
        ),
      [setSearch],
    ),
  );

  // a day: the date param, left out for today
  // another day or view adds a history entry, so Back returns to the week (or view) before
  const goTo = (day: Date, patch: Partial<CalendarSearch> = {}) => {
    const date = DateTime.fromJSDate(day).hasSame(DateTime.fromJSDate(now), 'day')
      ? undefined
      : toDateString(day);
    const moved =
      date !== search.date || (patch.view !== undefined && patch.view !== resolved.view);
    setSearch({ ...patch, date }, { push: moved });
  };

  const showError = useMutationErrorToast();
  // a task dragged from "To schedule" and let go on the time grid: an hour from there
  const scheduleDropped = (drop: CalendarViewDrop) => {
    // the all-day row and the month's days are for what is due, not for time to work
    if (drop.allDay || !isId('task', drop.id)) return;
    ipc.timeBlocks.create
      .mutate({
        taskId: drop.id,
        startAt: drop.start,
        endAt: new Date(drop.start.getTime() + CALENDAR_DRAG_MINUTES * 60_000),
      })
      .catch((error: unknown) => showError(error, "Couldn't schedule the time"));
  };

  // an item moved or resized on the grid is saved by what it is: an event (`useMoveEvent`), or a
  // task's scheduled time or due-day chip (`useMoveTask`). Each stays where it was let go
  // (`usePendingMoves`) until the rows read after its save are drawn, goes back if the save
  // fails, and once saved is taken back by ⌘Z
  const { pending, track } = usePendingMoves();
  // an event moved: its sheet, when it shows the item moved, follows it to the event that holds
  // it now (an occurrence's own row, or the series at the occurrence's new start)
  const sheetId = resolved.sheet;
  const sheetStart = resolved.originalStart;
  const moveEvent = useMoveEvent(
    track,
    useCallback(
      ({ from, to }: EventMoved) => {
        const param = (start?: OriginalStart) => start && originalStartParam(start);
        const shown =
          sheetId === from.id && (from.start === undefined || sheetStart === param(from.start));
        const same = to.id === from.id && param(to.start) === param(from.start);
        if (shown && !same) openEvent(to.id, to.start);
      },
      [sheetId, sheetStart, openEvent],
    ),
  );
  const moveTask = useMoveTask(track);
  const eventDraft = sheet.eventDraft;
  const saveChange = (change: CalendarViewChange) => {
    const { event, oldEvent } = change;
    if (!isId('event', event.id)) return void moveTask(change);
    // the event being edited in the sheet: its new time waits for Save with its other changes
    if ((oldEvent.props as Partial<EventInputProps>).draft) {
      return eventDraft.change({ timing: droppedTiming(event) });
    }
    void moveEvent(change);
  };
  // an item let go whose save the rows don't show yet stays where it was let go
  // and the event in the sheet is drawn as its unsaved changes have it
  const draftFields = eventDraft.draft?.fields;
  const { id: selectedId, start: selectedStart } = selected;
  const drawn = useMemo(
    () =>
      withEventDraft(
        withPendingMoves(events, pending),
        { id: selectedId, start: selectedStart },
        draftFields,
      ),
    [events, pending, selectedId, selectedStart, draftFields],
  );

  // the all-day row's lines: kept as drawn, and held at the last ones while the first read runs,
  // so the hours don't move down when the week's all-day items arrive
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const firstRead = reading && events.length === 0;
  // the all-day row shows three a day until expanded, by its chevron or a "+N more"
  const [allDayExpanded, setAllDayExpanded] = useState(false);
  const heldRows = useMemo(() => rememberedAllDayRows(workspaceId), [workspaceId]);
  const rows =
    resolved.view === 'month' || firstRead
      ? null
      : allDayRows(drawn, daysOf(shown), allDayExpanded ? Infinity : CALENDAR_MAX_EVENTS);
  // some day has more than the row shows collapsed: it has its toggle
  const allDayOverflows =
    resolved.view !== 'month' && allDayRows(drawn, daysOf(shown), Infinity) > CALENDAR_MAX_EVENTS;
  useEffect(() => {
    if (rows !== null) rememberAllDayRows(workspaceId, rows);
  }, [rows, workspaceId]);

  // what the header's buttons do, and the calendar's keys with them (T, ← →, D W M, E)
  const today = () => setSearch({ date: undefined }, { push: search.date !== undefined });
  const step = (direction: -1 | 1) => goTo(stepDate(resolved.view, resolved.date, direction));
  const setView = (next: CalendarViewParam) =>
    setSearch({ view: next }, { push: next !== resolved.view });
  const newEvent = () => createEvent(draftForDay(resolved.date, now, duration));
  useCalendarCommands({ today, step, setView, newEvent });

  // the card a click opens beside what was clicked: no URL param and no history entry. Its item
  // is ringed while it is open, in place of the sheet's
  const [card, setCard] = useState<CardTarget | null>(null);
  // whether a card was open when the current press began: the card's popover closes on the press's
  // pointerdown (it traps focus, so Base UI dismisses it then), before its mousedown reaches the grid
  const pressedWithCard = useRef(false);
  // the calendar's panel: what a card keeps inside, clear of a docked sheet
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const openCard = (target: CardTarget) => {
    setCard(null);
    if (target.kind === 'event') return openEvent(target.id, target.originalStart);
    sheet.show(target.sheetId ?? target.id);
  };

  const onEventClick = (
    event: CalendarViewEvent,
    info: { el: HTMLElement; jsEvent: MouseEvent },
  ) => {
    // the event being edited in the sheet, drawn as it isn't saved: it is open already
    if ((event.props as Partial<EventInputProps>).draft) return;
    // a second click (a double-click) goes straight to the sheet, as Open does
    const twice = info.jsEvent.detail >= 2;
    // a task due that day, or time scheduled for one: the task's card. Its sheet is the item's own
    // (time scheduled opens the task at that time)
    if (isId('task', event.id) || isId('timeBlock', event.id)) {
      const id = isId('task', event.id) ? event.id : (event.props.selectionId as TaskId);
      const target: CardTarget = { kind: 'task', id, sheetId: event.id, anchor: info.el };
      return twice ? openCard(target) : setCard(target);
    }
    const { recurring } = event.props as Partial<EventInputProps>;
    const target: CardTarget = {
      kind: 'event',
      id: event.id as EventId,
      start: event.start,
      end: event.end ?? event.start,
      allDay: event.allDay,
      // a series' expanded occurrence is identified by its original start: the time FullCalendar
      // shows it at, or for an all-day series the day it shows it on
      originalStart: recurring ? originalStartFromDate(event.allDay, event.start) : undefined,
      anchor: info.el,
    };
    return twice ? openCard(target) : setCard(target);
  };
  // the ring: the card's item while one is open, else the sheet's
  const ringed =
    card === null
      ? { id: selected.id, start: selected.start && (draftFields?.timing?.start ?? selected.start) }
      : { id: card.id, start: card.kind === 'event' ? card.start : undefined };

  return (
    <Page title="Calendar">
      {/*
       * the calendar's keys work in the page, and wherever focus was left outside another key
       * scope (the sidebar link that came here); the sheet is outside it, as its keys are its own
       */}
      <KeyScope name="calendar" ambient>
        {/* the month, ‹ Today ›, Filter and the view: the page's toolbar, under the title bar */}
        <PageToolbar
          ref={toolbar}
          start={
            <CalendarHeaderStart
              date={resolved.date}
              view={resolved.view}
              shown={shown}
              firstDay={options.firstDay}
              layout={layout}
              onDateChange={(day) => goTo(day)}
              onStep={step}
              onToday={today}
            />
          }
          end={
            <CalendarHeaderEnd
              view={resolved.view}
              calendars={calendars}
              showTasks={showTasks}
              layout={layout}
              onViewChange={setView}
              onToday={today}
            >
              {/* the tasks waiting for time, dragged onto the grid, which only the week and day have */}
              {showScheduled && resolved.view !== 'month' && (
                <ToSchedule shown={shown} view={resolved.view} compact={layout === 'compact'} />
              )}
            </CalendarHeaderEnd>
          }
        />
        {/* busy while the range's rows are read: the grid is drawn again when they arrive */}
        <div
          ref={setPanel}
          className={styles.page}
          data-testid="calendar-page"
          data-view={resolved.view}
          data-range-start={toDateString(shown.start)}
          aria-busy={reading}
        >
          <div className={styles.grid}>
            {loading && !failed && (
              <div className={styles.loading} data-testid="calendar-loading" aria-busy>
                <Skeleton height={4} width="100%" />
              </div>
            )}
            {/* over the grid, which stays mounted: what it drew is stale or missing */}
            {failed && (
              <div className={styles.error} data-testid="calendar-error">
                <LoadError
                  placement="inline"
                  title="The calendar couldn't be loaded"
                  description="Something went wrong reading this workspace's events and tasks."
                  onRetry={retry}
                  retrying={retrying}
                />
              </div>
            )}
            <div
              className={styles.view}
              // a press on the grid while a card is open only closes the card, as a click outside
              // a popover does. The popover hears it first (on the document, capturing) and closes
              // on its pointerdown, so whether a card was open is read then; its mousedown (or
              // touchstart) is stopped on its way down, before the grid's own listener (on its
              // element, as it bubbles) makes it a new event or a drag
              onPointerDownCapture={() => {
                pressedWithCard.current = card !== null;
              }}
              onMouseDownCapture={(e) => pressedWithCard.current && e.stopPropagation()}
              onTouchStartCapture={(e) => pressedWithCard.current && e.stopPropagation()}
            >
              <CalendarView
                view={resolved.view}
                date={resolved.date}
                events={drawn}
                firstDay={options.firstDay}
                hideWeekends={options.hideWeekends}
                maxEvents={CALENDAR_MAX_EVENTS}
                allDayExpanded={allDayExpanded}
                allDayOverflows={allDayOverflows}
                onAllDayExpandedChange={setAllDayExpanded}
                allDayRows={firstRead ? (heldRows ?? undefined) : undefined}
                timeFormat={settings.general.timeFormat}
                selectedEventId={ringed.id}
                selectedStart={ringed.start}
                onEventClick={onEventClick}
                onSelect={(selection: CalendarViewSelection) =>
                  createEvent(draftFromSelection(selection, duration))
                }
                onDayClick={(day) => goTo(day, { view: 'day' })}
                onDrop={scheduleDropped}
                onEventChange={saveChange}
              />
            </div>
          </div>
        </div>
      </KeyScope>
      <CalendarItemCard
        target={card}
        boundary={panel}
        onOpen={openCard}
        onClose={() => setCard(null)}
      />
      {sheet.render()}
    </Page>
  );
}

/**
 * The width of the element `ref` holds, followed as it changes; Infinity until it is measured. The
 * element is read once, after the first commit: React sets a child's ref before its parent's
 * layout effects run, so it is there, as long as it is rendered in place and always (not behind a
 * condition or a portal), and stays the same element.
 */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    // it reports the width at once, then as it changes. The toolbar's own layout never changes its
    // width, so this can't feed back on itself
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
