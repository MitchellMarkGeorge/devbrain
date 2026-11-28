import { useRef, useState, type ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDays, Clock, FileText, Plus, Repeat, Video } from 'lucide-react';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { DetailRow, DetailRows, ReadOnlyRow } from '../../detail/DetailRow';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill } from '../../entities/EntityPill';
import { LinkedTaskRow, type LinkedTaskRowData } from '../../lists/LinkedTaskRow';
import { GoogleCalendarLogo } from '../../entities/ProviderLogo';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDivider,
  SheetHeader,
  SheetItemTitle,
} from '../../ui/Sheet';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { TaskNoteCard } from '../../detail/TaskNoteCard';
import { TooltipProvider } from '../../ui/Tooltip';
import { SeriesTimeline, type SeriesOccurrenceData } from '../../calendar/SeriesTimeline';
import { SAMPLE_SERIES } from '../../calendar/SeriesTimeline/fixtures';
import { storyDate } from '../../lib/story-dates';

/**
 * Notes and tasks for one meeting of a repeating event (a mock to settle the UI; nothing behind
 * it yet). Each meeting of a series has its own note and linked tasks; the event sheet shows the
 * meeting it was opened on, the tasks still open from the meeting before, and the series'
 * meetings as a timeline that switches the sheet between them. A series opened on its own (from
 * search or a note) shows its series note and the timeline instead.
 */
const meta = {
  title: 'Screens/Meeting series',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The docked sheet alone: the 380px column on the right of a 1024px-tall window. */
function SheetColumn({ children }: { children: ReactNode }) {
  const column = useRef<HTMLDivElement>(null);
  return (
    <TooltipProvider>
      <div style={{ display: 'flex', height: 1024, background: 'var(--background)' }}>
        <div ref={column} style={{ position: 'relative', width: 'var(--sheet-width)' }} />
        <Sheet open>
          <SheetContent container={column}>
            <SheetHeader onOpenAsPage={() => undefined}>Event</SheetHeader>
            <SheetBody>{children}</SheetBody>
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}

type Tasks = Record<number, LinkedTaskRowData[]>;

// the tasks linked to each meeting, by its original start
const TASKS: Tasks = {
  [SAMPLE_SERIES[2].originalStartAt.getTime()]: [
    {
      title: 'Write up the sync retry proposal',
      status: TaskStatus.IN_PROGRESS,
      dueDate: storyDate(3),
    },
    {
      title: 'Send Jesse the calendar perf numbers',
      status: TaskStatus.NOT_STARTED,
      dueDate: storyDate(1),
    },
    { title: 'Book the design review', status: TaskStatus.COMPLETED, dueDate: storyDate(-4) },
  ],
  [SAMPLE_SERIES[3].originalStartAt.getTime()]: [
    { title: 'Draft Q3 goals', status: TaskStatus.COMPLETED, dueDate: storyDate(-8) },
    { title: 'Read the IPC design note', status: TaskStatus.COMPLETED, dueDate: storyDate(-10) },
  ],
  [SAMPLE_SERIES[6].originalStartAt.getTime()]: [
    { title: 'Pick a markdown parser', status: TaskStatus.COMPLETED, dueDate: storyDate(-30) },
  ],
};

const isOpen = (task: LinkedTaskRowData) =>
  task.status === TaskStatus.NOT_STARTED || task.status === TaskStatus.IN_PROGRESS;

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

function summary(tasks: LinkedTaskRowData[]): string | undefined {
  if (tasks.length === 0) return undefined;
  const open = tasks.filter(isOpen).length;
  return `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}${open ? ` · ${open} open` : ''}`;
}

function MeetingValue() {
  return (
    <>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          color: 'var(--muted-foreground)',
          fontSize: 14,
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        meet.google.com/qvx-ptdm-kca
      </span>
      <Button size="xs" icon={Video}>
        Join
      </Button>
    </>
  );
}

interface SeriesSheetProps {
  /** the meeting the sheet opens on, by its original start; null for the series alone */
  initial: Date | null;
  /** a Google Calendar series: its rows are read-only */
  google?: boolean;
}

/**
 * The event sheet over the 1:1. Clicking a meeting in the timeline shows it; "Move here" moves
 * the previous meeting's open tasks to the one shown; adding a note gives the meeting its own.
 */
function SeriesSheet({ initial, google = false }: SeriesSheetProps) {
  const [current, setCurrent] = useState<Date | null>(initial);
  const [tasks, setTasks] = useState<Tasks>(TASKS);
  const [series, setSeries] = useState<SeriesOccurrenceData[]>(SAMPLE_SERIES);

  // the timeline's counts follow the tasks and notes as they change
  const occurrences = series.map((o) => {
    const linked = tasks[o.originalStartAt.getTime()] ?? [];
    return { ...o, tasks: { total: linked.length, open: linked.filter(isOpen).length } };
  });
  const meeting =
    current && occurrences.find((o) => o.originalStartAt.getTime() === current.getTime());
  const color = google ? 'green' : 'indigo';

  const title = (
    <>
      <SheetItemTitle barColor={color}>Mitchell / Jesse 1:1</SheetItemTitle>
      {google && (
        <SyncedBadge logo={<GoogleCalendarLogo size={16} />}>Google Calendar · Work</SyncedBadge>
      )}
    </>
  );

  const timeline = (
    <SeriesTimeline
      occurrences={occurrences}
      current={meeting?.originalStartAt}
      color={color}
      onOpen={(o) => setCurrent(o.originalStartAt)}
      onShowEarlier={() => undefined}
    />
  );

  // the series alone: how it repeats, its own note, and its meetings
  if (!meeting) {
    return (
      <SheetColumn>
        {title}
        <DetailRows>
          <ReadOnlyRow label="Repeats" glyph={Repeat}>
            Every week on Tuesday
          </ReadOnlyRow>
          <ReadOnlyRow label="Time" glyph={Clock}>
            10:30 – 11:00 AM (EDT)
          </ReadOnlyRow>
          <DetailRow label="Meeting">
            <MeetingValue />
          </DetailRow>
        </DetailRows>
        <SheetDivider />
        <DetailSection title="Series note" style={{ gap: 8 }}>
          <TaskNoteCard
            title="1:1 agenda"
            updated="Mar 3"
            layout="stacked"
            onOpen={() => undefined}
          />
        </DetailSection>
        <DetailSection title="Meetings">{timeline}</DetailSection>
      </SheetColumn>
    );
  }

  const key = meeting.originalStartAt.getTime();
  const linked = tasks[key] ?? [];
  const future = meeting.startAt.getTime() >= storyDate(0, 9, 48).getTime();
  // the meeting before this one that took place, and what is still open from it
  const index = occurrences.indexOf(meeting);
  const previous = occurrences.slice(index + 1).find((o) => o.state !== 'cancelled');
  const carried =
    previous && future ? (tasks[previous.originalStartAt.getTime()] ?? []).filter(isOpen) : [];

  const moveHere = () => {
    if (!previous) return;
    const from = previous.originalStartAt.getTime();
    setTasks({
      ...tasks,
      [from]: (tasks[from] ?? []).filter((t) => !isOpen(t)),
      [key]: [...linked, ...carried],
    });
  };
  const addNote = () =>
    setSeries(
      series.map((o) =>
        o.originalStartAt.getTime() === key
          ? { ...o, note: { title: `1:1 · ${shortDay.format(o.originalStartAt)}` } }
          : o,
      ),
    );
  const addTask = () =>
    setTasks({
      ...tasks,
      [key]: [...linked, { title: 'New task', status: TaskStatus.NOT_STARTED, dueDate: null }],
    });

  const day = dayFormat.format(meeting.startAt);
  return (
    <SheetColumn>
      {title}
      <DetailRows>
        {google ? (
          <>
            <ReadOnlyRow label="Date" glyph={CalendarDays}>
              {day}
            </ReadOnlyRow>
            <ReadOnlyRow label="Time" glyph={Clock}>
              10:30 – 11:00 AM (EDT)
            </ReadOnlyRow>
            <ReadOnlyRow label="Repeats" glyph={Repeat}>
              Every week on Tuesday
            </ReadOnlyRow>
          </>
        ) : (
          <>
            <DetailRow label="Date">
              <EntityPill glyph={CalendarDays}>{day}</EntityPill>
            </DetailRow>
            <DetailRow label="Time">
              <EntityPill glyph={Clock}>10:30 – 11:00 AM (EDT)</EntityPill>
            </DetailRow>
            <DetailRow label="Repeats">
              <EntityPill glyph={Repeat}>Every week on Tuesday</EntityPill>
            </DetailRow>
          </>
        )}
        <DetailRow label="Meeting">
          <MeetingValue />
        </DetailRow>
      </DetailRows>
      <SheetDivider />

      <DetailSection title="Meeting note" style={{ gap: 8 }}>
        {meeting.state === 'cancelled' ? (
          <span style={{ color: 'var(--subtle-foreground)', fontSize: 14 }}>
            This meeting was cancelled.
          </span>
        ) : meeting.note ? (
          <TaskNoteCard
            title={meeting.note.title}
            updated={shortDay.format(meeting.startAt)}
            tasksSummary={summary(linked)}
            layout="stacked"
            onOpen={() => undefined}
          />
        ) : (
          <AddSlot onClick={addNote}>
            Add a note for {shortDay.format(meeting.originalStartAt)}
          </AddSlot>
        )}
      </DetailSection>

      {meeting.state !== 'cancelled' && (
        <DetailSection
          title="Linked tasks"
          count={linked.length || undefined}
          action={
            <Button size="xs" icon={Plus} onClick={addTask}>
              Add
            </Button>
          }
        >
          {linked.length > 0 ? (
            <div>
              {linked.map((task) => (
                <LinkedTaskRow key={task.title} task={task} onOpen={() => undefined} />
              ))}
            </div>
          ) : (
            <AddSlot onClick={addTask}>Add a task</AddSlot>
          )}
        </DetailSection>
      )}

      {previous && carried.length > 0 && (
        <DetailSection
          title={`Open from ${shortDay.format(previous.originalStartAt)}`}
          count={carried.length}
          action={
            <Button size="xs" onClick={moveHere}>
              Move here
            </Button>
          }
        >
          <div>
            {carried.map((task) => (
              <LinkedTaskRow key={task.title} task={task} onOpen={() => undefined} />
            ))}
          </div>
        </DetailSection>
      )}

      <SheetDivider />
      <DetailSection
        title="Meetings"
        action={
          <Button size="xs" icon={FileText} onClick={() => setCurrent(null)}>
            Series note
          </Button>
        }
      >
        {timeline}
      </DetailSection>
    </SheetColumn>
  );
}

/**
 * Tomorrow's meeting, opened from the calendar: no note yet, last week's open tasks offered to
 * move here, and the timeline with this meeting selected. Click a meeting to show it.
 */
export const NextMeeting: Story = {
  name: 'Next meeting',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[1].originalStartAt} />,
};

/** Last week's meeting: its own note and tasks, one done */
export const PastMeeting: Story = {
  name: 'Past meeting',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[2].originalStartAt} />,
};

/** A meeting moved a day: the row says so, and the sheet shows its own day */
export const MovedMeeting: Story = {
  name: 'Moved meeting',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[3].originalStartAt} />,
};

/** A cancelled meeting: nothing to add, still in the timeline */
export const CancelledMeeting: Story = {
  name: 'Cancelled meeting',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[5].originalStartAt} />,
};

/**
 * The series opened on its own, from search or from its series note: how it repeats, the series
 * note, and the meetings with none selected
 */
export const SeriesAlone: Story = {
  name: 'Series, no meeting chosen',
  render: () => <SeriesSheet initial={null} />,
};

/** A Google Calendar series: read-only rows, but its meetings take notes and tasks the same way */
export const GoogleSeries: Story = {
  name: 'Next meeting – Google Calendar',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[1].originalStartAt} google />,
};
