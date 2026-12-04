import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useQueryClient, useSuspenseQuery, type QueryClient } from '@tanstack/react-query';
import { CircleX } from 'lucide-react';
import { DateTime } from 'luxon';
import { isId, type EventId, type TimeBlockId } from '@common/ids';
import type { Event, OriginalStart } from '@common/types';
import { originalStartFromDate } from '@common/original-starts';
import { dateParam, type EventInputProps } from '@renderer/shared/lib/calendar';
import {
  Button,
  CalendarView,
  EmptyState,
  Skeleton,
  type CalendarViewChange,
  useFormat,
  useWorkspaceShell,
  type CalendarViewDrop,
  type CalendarViewEvent,
  CALENDAR_DRAG_MINUTES,
  type CalendarViewSelection,
  Page,
  PageToolbar,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { patchTaskInCaches } from '@renderer/features/tasks/api/queries';
import { useUndoStack } from '@renderer/keyboard';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useSheet } from '@renderer/sheets/use-sheet';
import { originalStartParam } from '@renderer/shared/lib/sheet';
import {
  defaultDurationMinutes,
  SCHEDULED_MINUTES,
  draftForDay,
  draftFromSelection,
} from '../components/create/CreateEventDialog';
import { useCreateEvent } from '../hooks/use-create-event';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import {
  CalendarHeaderEnd,
  CalendarHeaderStart,
  headerLayout,
} from '../components/header/CalendarHeader';
import { CalendarSidePanel } from '../components/panel/CalendarSidePanel';
import {
  gridChangeLabel,
  gridWriteOf,
  undoOf,
  withPendingChanges,
  type GridWrite,
} from '../lib/grid-change';
import { neighbouringRanges, rangeOptionsOf, stepDate, visibleRange } from '../lib/range';
import {
  CALENDAR_SHEET_KINDS,
  openEventSearch,
  showsScheduledTime,
  type CalendarSearch,
} from '../api/search';
import { useCalendarSearch } from '../hooks/use-calendar-search';
import { usePendingChanges } from '../hooks/use-pending-changes';
import { useMoveEvent, type EventMoved } from '../hooks/use-move-event';
import { useSelectedOccurrence } from '../hooks/use-selected-occurrence';
import { useCalendarItems, usePrefetchRanges } from '../hooks/use-calendar-items';
import styles from './CalendarPage.module.css';

/**
 * The calendar (`/app/$workspaceId/calendar`, Figma `7158:13273` week, `7158:13856` day,
 * `7158:18439` month): the header (the month, the calendar filter, the view, ‹ Today ›, New
 * Event) over `CalendarView`, driven by the URL's `view` and `date`, with the tasks due on each
 * day beside the events, and in the week and day views the time scheduled for tasks on the grid
 * (the Filter's "Tasks" shows both), which move on the grid (`gridWriteOf`); the mini calendar and, at the right in wide windows, the tasks
 * to schedule (dragged onto the grid) or the agenda; and the sheet at `?sheet=`: an event (`evt_…`), a task (`tsk_…`,
 * from the grid, the agenda or an event's linked tasks) or an event's note (`nte_…`).
 */
export function CalendarPage() {
  const { search, resolved, setSearch } = useCalendarSearch();
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const calendars = useSuspenseQuery(trpc.calendars.list.queryOptions()).data;
  const { size } = useWorkspaceShell();
  const { now } = useFormat('minute');
  // the toolbar steps down as it narrows (beside the sidebar and the sheet)
  const toolbar = useRef<HTMLDivElement>(null);
  const layout = headerLayout(useWidth(toolbar));

  const options = rangeOptionsOf(settings, resolved.view);
  // the workspace's own setting (the Filter's "Tasks"), on until it is unticked
  const workspace = useSuspenseQuery(trpc.workspaces.current.queryOptions()).data;
  const showTasks = workspace?.settings.calendar.showTasks ?? true;
  // the time scheduled for tasks is drawn on the time grid, which the month has none of
  const showScheduled = showsScheduledTime(showTasks, resolved.view);
  const shown = visibleRange(resolved.view, resolved.date, options);
  const { events, loading, failed, retrying, retry } = useCalendarItems(
    calendars,
    shown,
    showTasks,
    showScheduled,
  );
  usePrefetchRanges(
    calendars,
    neighbouringRanges(resolved.view, resolved.date, options),
    showTasks,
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
        setSearch({ ...openEventSearch(event.id), date: dateParam(event.startAt) }, { push: true }),
      [setSearch],
    ),
  );

  const createTask = useCreateTask();

  // a day: the date param, left out for today
  // another day or view adds a history entry, so Back returns to the week (or view) before
  const goTo = (day: Date, patch: Partial<CalendarSearch> = {}) => {
    const date = DateTime.fromJSDate(day).hasSame(DateTime.fromJSDate(now), 'day')
      ? undefined
      : dateParam(day);
    const moved =
      date !== search.date || (patch.view !== undefined && patch.view !== resolved.view);
    setSearch({ ...patch, date }, { push: moved });
  };

  const showError = useMutationErrorToast();
  const queryClient = useQueryClient();
  // a task dragged from the panel's "To schedule" and let go on the time grid: an hour from there
  const scheduleDropped = (drop: CalendarViewDrop) => {
    // the all-day row and the month's days are for what is due, not for time to work
    if (drop.allDay || !isId('task', drop.id)) return;
    ipc.timeBlocks.create
      .mutate({
        taskId: drop.id,
        startAt: drop.start,
        endAt: new Date(drop.start.getTime() + CALENDAR_DRAG_MINUTES * 60_000),
      })
      .catch((error: unknown) => showError(error, GRID_WRITE_FAILED.schedule));
  };

  // an item moved or resized on the grid: an event (`useMoveEvent`), time scheduled for a task
  // moved, a task's due date moved, or a task due that day dragged onto the hours, which schedules
  // an hour there and leaves its due date as it was. The item stays where it was let go
  // (`usePendingChanges`) until the rows read after its save are drawn, and put back if the save
  // fails. Once saved, ⌘Z takes it back (the undo stack); an undo that fails shows its own toast,
  // as ⌘Z only logs it
  const { pending, track } = usePendingChanges();
  const undoStack = useUndoStack();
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
  const saveChange = (change: CalendarViewChange) => {
    if (isId('event', change.event.id)) {
      void moveEvent(change);
      return;
    }
    const { event, oldEvent, revert } = change;
    const write = gridWriteOf({ event });
    if (!write) return revert();
    // a chip let go on the hours is drawn there as the hour it becomes, until that is drawn
    const settle = track({
      event: write.kind === 'schedule' ? { ...event, end: write.endAt } : event,
      oldEvent,
    });
    saveGridWrite(queryClient, write).then(
      (created) => {
        // a due date is in the cached rows already; time scheduled once its rows are read again
        settle(write.kind === 'due' ? undefined : trpc.timeBlocks.pathKey());
        const undo = undoOf(write, oldEvent, created);
        const label = gridChangeLabel(write, event.title);
        undoStack.push({
          label,
          undo: () =>
            saveGridWrite(queryClient, undo).then(
              () => undefined,
              (error: unknown) => showError(error, 'Couldn’t undo the change'),
            ),
        });
      },
      (error: unknown) => {
        revert();
        settle();
        showError(error, GRID_WRITE_FAILED[write.kind]);
      },
    );
  };
  // an item let go whose save the rows don't show yet stays where it was let go
  const drawn = useMemo(() => withPendingChanges(events, pending), [events, pending]);

  const onEventClick = (event: CalendarViewEvent) => {
    // a task due that day: its sheet
    if (isId('task', event.id)) return sheet.show(event.id);
    // time scheduled for a task: the task's sheet, at that time
    if (isId('timeBlock', event.id)) return sheet.show(event.id);
    const { recurring } = event.props as Partial<EventInputProps>;
    // a series' expanded occurrence is identified by its original start: the time FullCalendar
    // shows it at, or for an all-day series the day it shows it on
    openEvent(
      event.id as EventId,
      recurring ? originalStartFromDate(event.allDay, event.start) : undefined,
    );
  };

  return (
    <Page title="Calendar">
      {/*
       * the month, the filter and the controls are the page's toolbar, in the page under the title
       * bar, where the 24px title and 32px controls have room
       */}
      <PageToolbar
        ref={toolbar}
        start={
          <CalendarHeaderStart
            date={resolved.date}
            calendars={calendars}
            showTasks={showTasks}
            layout={layout}
          />
        }
        end={
          <CalendarHeaderEnd
            view={resolved.view}
            layout={layout}
            onViewChange={(next) => setSearch({ view: next }, { push: next !== resolved.view })}
            onStep={(direction) => goTo(stepDate(resolved.view, resolved.date, direction))}
            onToday={() => setSearch({ date: undefined }, { push: search.date !== undefined })}
            onNewEvent={() => createEvent(draftForDay(resolved.date, now, duration))}
            onNewTask={() => {
              // an hour to work in, on the day shown: New task's own dialog, with it scheduled
              const { start, end } = draftForDay(resolved.date, now, SCHEDULED_MINUTES);
              createTask({ defaults: { scheduled: { start, end } } });
            }}
          />
        }
      />
      <div className={styles.page} data-testid="calendar-page" data-view={resolved.view}>
        <div className={styles.grid}>
          {loading && !failed && (
            <div className={styles.loading} data-testid="calendar-loading" aria-busy>
              <Skeleton height={4} width="100%" />
            </div>
          )}
          {/* over the grid, which stays mounted: what it drew is stale or missing */}
          {failed && (
            <div className={styles.error} role="alert" data-testid="calendar-error">
              <EmptyState
                placement="inline"
                icon={CircleX}
                title="The calendar couldn’t be loaded"
                description="Something went wrong reading this workspace’s events and tasks."
                action={
                  <Button size="sm" disabled={retrying} onClick={retry}>
                    {retrying ? 'Retrying…' : 'Retry'}
                  </Button>
                }
              />
            </div>
          )}
          <div className={styles.view}>
            <CalendarView
              view={resolved.view}
              date={resolved.date}
              events={drawn}
              firstDay={options.firstDay}
              hideWeekends={options.hideWeekends}
              timeFormat={settings.general.timeFormat}
              selectedEventId={selected.id}
              selectedStart={selected.start}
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
        {size === 'wide' && !sheet.open && (
          <CalendarSidePanel
            date={resolved.date}
            firstDay={options.firstDay}
            calendars={calendars}
            onDateChange={(day) => goTo(day)}
            onOpenEvent={openEvent}
            onOpenTask={sheet.show}
            planning={showScheduled ? shown : undefined}
            timeFormat={settings.general.timeFormat}
          />
        )}
      </div>
      {sheet.render()}
    </Page>
  );
}

const GRID_WRITE_FAILED: Record<GridWrite['kind'], string> = {
  retime: 'Couldn’t move the time',
  schedule: 'Couldn’t schedule the time',
  due: 'Couldn’t change the due date',
  unschedule: 'Couldn’t unschedule the time',
};

/**
 * Saves what a change on the grid makes (`gridWriteOf`), or what takes one back (`undoOf`).
 * Resolves to the id of the time a `schedule` created. A due date shows in every cached read of
 * tasks as it is sent (`patchTaskInCaches`, as the tasks pages change one) and is put back if the
 * write fails; the rest is drawn when its rows are read again.
 */
async function saveGridWrite(
  queryClient: QueryClient,
  write: GridWrite,
): Promise<TimeBlockId | undefined> {
  switch (write.kind) {
    case 'retime':
      await ipc.timeBlocks.update.mutate({
        id: write.id,
        startAt: write.startAt,
        endAt: write.endAt,
      });
      return undefined;
    case 'schedule':
      return (
        await ipc.timeBlocks.create.mutate({
          taskId: write.taskId,
          startAt: write.startAt,
          endAt: write.endAt,
        })
      ).id;
    case 'due': {
      const rollback = await patchTaskInCaches(queryClient, [write.taskId], {
        dueDate: write.dueDate,
      });
      try {
        await ipc.tasks.update.mutate({ id: write.taskId, dueDate: write.dueDate });
      } catch (error) {
        rollback();
        throw error;
      }
      return undefined;
    }
    case 'unschedule':
      await ipc.timeBlocks.delete.mutate({ id: write.id });
      return undefined;
  }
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
