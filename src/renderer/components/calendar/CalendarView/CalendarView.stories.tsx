import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { EventInput } from '@fullcalendar/react';
import type { CalendarId, EventId } from '@common/ids';
import {
  EventKind,
  EventStatus,
  TaskStatus,
  type AllDayDates,
  type Calendar,
  type Event,
} from '@common/types';
import { toEventInputs } from '@renderer/shared/lib/calendar';
import type { CalendarEvent } from '../../types';
import { MONTH_EVENTS, NOW, WEEK_EVENTS, WEEK_EVENTS_MORE } from '../../screens/Calendar/data';
import { CALENDAR_DRAG_MINUTES, CalendarView } from './CalendarView';
import { calendarEventInput } from './CalendarView';
import { type CalendarViewChange, type CalendarViewProps } from './types';

/** The events as FullCalendar input, coloured by their own swatch names */
const inputs = (events: CalendarEvent[]): EventInput[] => events.map(calendarEventInput);

const at = (day: number, h: number, m = 0) => new Date(2026, 5, day, h, m);

/** A scheduled task and side-by-side events */
const OVERLAPS: CalendarEvent[] = [
  {
    id: 'task',
    title: 'Write PKCE migration guide',
    start: at(24, 15),
    end: at(24, 16),
    kind: 'task',
    status: TaskStatus.NOT_STARTED,
  },
  { id: 'interview', title: 'Interview', start: at(25, 15), end: at(25, 16, 30), color: 'pink' },
  { id: 'debrief', title: 'Debrief', start: at(25, 15, 30), end: at(25, 16), color: 'indigo' },
];

const meta = {
  title: 'Calendar/CalendarView',
  component: CalendarView,
  parameters: { layout: 'fullscreen' },
  args: {
    view: 'week',
    date: NOW,
    now: NOW,
    events: inputs(WEEK_EVENTS),
    startHour: 8,
    endHour: 24,
  },
  decorators: [
    (Story) => (
      <div style={{ height: 720 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CalendarView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The week of 22 June 2026: an all-day chip across three days, the now line on Monday */
export const Week: Story = {};

/** The day view: the same grid with one column */
export const Day: Story = { args: { view: 'day' } };

/** June 2026: all-day events first, "+2 more" on the 22nd, other months' days dimmed */
export const Month: Story = {
  args: { view: 'month', events: inputs(MONTH_EVENTS), onDayClick: () => {} },
  decorators: [
    (Story) => (
      <div style={{ height: 760 }}>
        <Story />
      </div>
    ),
  ],
};

/**
 * The month in a short view (a 640px window, under the page header): too short for six weeks of
 * three lines, each cell shows as many as it fits and "+N more", and the month doesn't scroll.
 */
export const MonthShort: Story = {
  args: { view: 'month', events: inputs(MONTH_EVENTS), onDayClick: () => {} },
  decorators: [
    (Story) => (
      <div style={{ height: 540 }}>
        <Story />
      </div>
    ),
  ],
};

/** Focus time (dashed, neutral), a tentative "Maybe" and a day out of office */
export const FocusTentativeOutOfOffice: Story = {
  name: 'Focus time, tentative, out of office',
  args: { events: inputs(WEEK_EVENTS_MORE) },
};

/** A task on the grid, and overlapping events side by side */
export const TaskAndOverlaps: Story = {
  args: { events: inputs([...WEEK_EVENTS, ...OVERLAPS]) },
};

/** An event and a task's time that last past midnight */
const OVERNIGHT: CalendarEvent[] = [
  { id: 'deploy', title: 'Overnight deploy', start: at(23, 23, 30), end: at(24, 7, 15) },
  {
    id: 'oncall',
    title: 'On-call handover notes',
    start: at(25, 22),
    end: at(26, 1, 30),
    kind: 'task',
    status: TaskStatus.IN_PROGRESS,
  },
];

/**
 * Lasting past midnight: a block on each day, each sized on its own, so the last half hour of a
 * day is a compact block whatever the whole item's length
 */
export const AcrossMidnight: Story = {
  name: 'Across midnight',
  args: { events: inputs(OVERNIGHT), startHour: 0, scrollToHour: 20, selectedEventId: 'deploy' },
};

/**
 * Timed events a day or longer (holidays kept as a day in each country's zone): drawn across
 * their days on the all-day row, as an all-day event is, their instants in `timed`; on the hours
 * each was a full-height column on every day it touched. A click hands on the timed event
 */
export const DayLongTimed: Story = {
  name: 'Timed, a day or longer',
  args: {
    events: [
      ...inputs(WEEK_EVENTS),
      ...[
        { id: 'de', title: 'DE – Boxing Day', from: at(22, 18), to: at(23, 18) },
        { id: 'jp', title: 'JP – Year end pause', from: at(22, 10), to: at(26, 10) },
      ].map(({ id, title, from, to }) => ({
        id,
        title,
        color: 'purple',
        allDay: true,
        start: new Date(from.getFullYear(), from.getMonth(), from.getDate()),
        end: new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1),
        editable: false,
        extendedProps: { timed: { start: from, end: to } },
      })),
    ],
    onEventClick: () => {},
  },
};

const MANY_ALL_DAY: EventInput[] = ['JP', 'DE', 'FR', 'NL', 'GB', 'IE', 'CA'].map((country) => ({
  id: `pause-${country}`,
  title: `${country} – Year end pause`,
  color: 'purple',
  allDay: true,
  start: at(22, 0),
  end: at(25, 0),
}));

/**
 * More all-day items than `maxEvents`: each day's end in "+N more", and the chevron under "All
 * day" (or a "+N more") expands the row to list them all
 */
export const AllDayCollapsed: Story = {
  name: 'All-day row, collapsed',
  args: { events: MANY_ALL_DAY, allDayOverflows: true, onAllDayExpandedChange: () => {} },
};

/** Expanded: every item, and the chevron collapses it */
export const AllDayExpanded: Story = {
  name: 'All-day row, expanded',
  args: {
    events: MANY_ALL_DAY,
    allDayOverflows: true,
    allDayExpanded: true,
    onAllDayExpandedChange: () => {},
  },
};

/** The event whose sheet is open */
export const Selected: Story = {
  args: { selectedEventId: 'design', onEventClick: () => {} },
};

/** Weeks starting on Sunday, on the 24-hour clock */
/**
 * Times offered (`suggested`): a dashed outline with a "+", among the week's events. A click, or ↵
 * with one focused, calls `onSuggestionTake`; Schedule time draws the next free hours so.
 */
export const Suggested: Story = {
  args: {
    events: [
      ...inputs(WEEK_EVENTS),
      ...[at(22, 11), at(23, 12)].map((start, index) => ({
        id: `suggested-${index}`,
        title: 'Add time',
        start,
        end: new Date(start.getTime() + 60 * 60_000),
        editable: false,
        interactive: true,
        extendedProps: { suggested: true },
      })),
    ],
    onSuggestionTake: () => {},
  },
};

export const SundayFirst24Hour: Story = {
  name: 'Sunday first, 24-hour clock',
  args: { firstDay: 0, timeFormat: '24' },
};

/** The working week alone */
export const HideWeekends: Story = { args: { hideWeekends: true } };

// A recurring series as core returns it, mapped with the adapter's toEventInputs: the standup at
// 9:30 every weekday, Wednesday's moved to 11:30 (an occurrence row) and Friday's cancelled.

const WORK = {
  id: 'cal_work' as CalendarId,
  sourceId: null,
  externalId: null,
  name: 'Work',
  color: '#22c55e',
  timeZone: null,
  isPrimary: true,
  selected: true,
  visible: true,
  historyLoadedFrom: null,
  createdAt: NOW,
  updatedAt: NOW,
} satisfies Calendar;

// an event's fields, its days given whole (an all-day event) or left out (a timed one)
type EventFields = Partial<Omit<Event, keyof AllDayDates>> &
  (Partial<Record<keyof AllDayDates, never>> | AllDayDates);

const event = (fields: EventFields & Pick<Event, 'id' | 'title' | 'startAt' | 'endAt'>) =>
  ({
    calendarId: WORK.id,
    calendar: { id: WORK.id, name: WORK.name, color: WORK.color },
    description: null,
    allDay: false,
    startDate: null,
    endDate: null,
    timeZone: null,
    location: null,
    recurrenceRule: null,
    seriesId: null,
    originalStartAt: null,
    overrideStarts: [],
    status: EventStatus.CONFIRMED,
    response: null,
    kind: EventKind.DEFAULT,
    meetingUrl: null,
    color: null,
    exdates: [],
    external: null,
    createdAt: NOW,
    updatedAt: NOW,
    favoritedAt: null,
    viewedAt: null,
    ...fields,
  }) satisfies Event;

const STANDUP = event({
  id: 'evt_standup' as EventId,
  title: 'Daily Standup',
  startAt: at(22, 9, 30),
  endAt: at(22, 9, 45),
  recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  // Wednesday's slot (moved) and Friday's (cancelled)
  exdates: [at(24, 9, 30), at(26, 9, 30)],
});

const STANDUP_MOVED = event({
  id: 'evt_standup_jun24' as EventId,
  title: 'Daily Standup (moved)',
  startAt: at(24, 11, 30),
  endAt: at(24, 11, 45),
  seriesId: STANDUP.id,
  originalStartAt: at(24, 9, 30),
});

/** the days the week and month stories show, over which the series is expanded */
const SHOWN = { start: new Date(2026, 4, 25), end: new Date(2026, 6, 6) };

const SERIES_EVENTS: EventInput[] = [
  ...[STANDUP, STANDUP_MOVED].flatMap((e) => toEventInputs(e, WORK, SHOWN)),
  ...WEEK_EVENTS.filter((e) => !e.id.startsWith('standup')).map(calendarEventInput),
];

/**
 * A series from `toEventInputs`: Monday, Tuesday and Thursday at 9:30 from the rule, Wednesday's
 * moved to 11:30, nothing on Friday
 */
export const RecurringSeries: Story = { args: { events: SERIES_EVENTS } };

/**
 * What not to do: the same series with a `groupId` on every input, as the adapter once gave a
 * series and its moved occurrences. FullCalendar drags and resizes items that share one together,
 * so dragging Thursday's standup takes Monday's, Tuesday's and the moved Wednesday's with it, before
 * anything could ask "This event" or "All events". `toEventInputs` sets none, and each occurrence
 * moves alone (the `Recurring series` story with `onEventChange`)
 */
export const SeriesSharingGroupId: Story = {
  name: 'Recurring series sharing a groupId (moves as one)',
  args: {
    events: [
      ...[STANDUP, STANDUP_MOVED]
        .flatMap((e) => toEventInputs(e, WORK, SHOWN))
        .map((input) => ({ ...input, groupId: STANDUP.id })),
      ...WEEK_EVENTS.filter((e) => !e.id.startsWith('standup')).map((e) => ({
        ...calendarEventInput(e),
        editable: false,
      })),
    ],
    // leaves each item where FullCalendar drew it
    onEventChange: () => {},
  },
};

/**
 * One occurrence of the series selected (its sheet is open): Tuesday's alone is marked, not the
 * series' other occurrences (`selectedStart`)
 */
export const RecurringSeriesSelected: Story = {
  name: 'Recurring series, one occurrence selected',
  args: {
    events: SERIES_EVENTS,
    selectedEventId: STANDUP.id,
    selectedStart: at(23, 9, 30),
    onEventClick: () => {},
  },
};

/** The same series across the month */
export const RecurringSeriesMonth: Story = {
  args: { view: 'month', events: SERIES_EVENTS },
  decorators: Month.decorators,
};

/**
 * What the Moving story starts with: an event that stays, an all-day event, a task's time, a task
 * due
 */
const MOVABLE: EventInput[] = [
  { ...calendarEventInput(OVERLAPS[1]), editable: false },
  {
    id: 'evt_offsite',
    title: 'Team offsite',
    start: '2026-06-25',
    end: '2026-06-27',
    allDay: true,
  },
  {
    ...calendarEventInput({ ...OVERLAPS[0], id: 'tbk_guide' }),
    extendedProps: { kind: 'task', status: TaskStatus.NOT_STARTED },
  },
  {
    id: 'tsk_review',
    title: 'Review the auth PR',
    start: '2026-06-23',
    allDay: true,
    durationEditable: false,
    extendedProps: { kind: 'task', status: TaskStatus.IN_PROGRESS, dropOn: 'both' },
  },
];

function MovingItems(args: CalendarViewProps) {
  const [events, setEvents] = useState(MOVABLE);
  const onEventChange = ({ event, revert }: CalendarViewChange) => {
    // the page's rule: a task due on a day let go on the hours gets an hour there, and stays due
    if (event.id.startsWith('tsk_') && !event.allDay) {
      revert();
      const end = new Date(event.start.getTime() + CALENDAR_DRAG_MINUTES * 60_000);
      setEvents((all) => [
        ...all,
        {
          id: `tbk_${all.length}`,
          title: event.title,
          start: event.start,
          end,
          extendedProps: { kind: 'task', status: event.props.status },
        },
      ]);
      return;
    }
    setEvents((all) =>
      all.map((input) =>
        input.id === event.id
          ? { ...input, start: event.start, end: event.end ?? undefined, allDay: event.allDay }
          : input,
      ),
    );
  };
  return <CalendarView {...args} events={events} onEventChange={onEventChange} />;
}

/**
 * With `onEventChange`: the task's time (Wed 3 PM) moves and resizes on the hours; the task due on
 * Tuesday moves to another day, or onto the hours, where it gets an hour and stays due; the
 * offsite moves and resizes by days on the all-day row only; the Interview (`editable: false`)
 * stays put
 */
export const Moving: Story = {
  args: { events: MOVABLE },
  render: (args) => <MovingItems {...args} />,
};

const STEP_DAYS = { day: 1, week: 7, month: 30 } as const;

function SteppingView(args: CalendarViewProps) {
  const [date, setDate] = useState(args.date);
  const [view, setView] = useState(args.view ?? 'week');
  const step = (by: number) =>
    setDate((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + by * STEP_DAYS[view]));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={() => step(-1)}>
          Previous
        </button>
        <button type="button" onClick={() => setDate(args.date)}>
          Today
        </button>
        <button type="button" onClick={() => step(1)}>
          Next
        </button>
        {(['day', 'week', 'month'] as const).map((v) => (
          <button key={v} type="button" aria-pressed={v === view} onClick={() => setView(v)}>
            {v}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <CalendarView {...args} date={date} view={view} />
      </div>
    </div>
  );
}

/**
 * Stepping: the days slide 12px the way time went as they fade (100ms), and the next range comes
 * from the other side (150ms, ease-out); Today within the range shown moves nothing. Changing the
 * view only fades.
 */
export const Stepping: Story = {
  render: (args) => <SteppingView {...args} />,
};

/** Reduced motion (the `motion: reduce` toolbar global): a step only fades */
export const SteppingReducedMotion: Story = {
  name: 'Stepping (reduced motion)',
  render: (args) => <SteppingView {...args} />,
  globals: { motion: 'reduce' },
};
