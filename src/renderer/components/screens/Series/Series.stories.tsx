import { useRef, useState, type ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowRight, CalendarDays, Clock, Plus, Repeat, Video } from 'lucide-react';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { DetailRow, DetailRows, ReadOnlyRow } from '../../detail/DetailRow';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill } from '../../entities/EntityPill';
import { LinkedTaskRow, type LinkedTaskRowData } from '../../lists/LinkedTaskRow';
import { GoogleCalendarLogo } from '../../entities/ProviderLogo';
import { Icon } from '../../ui/Icon';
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
import { SeriesStrip } from '../../calendar/SeriesStrip';
import { storyDate } from '../../lib/story-dates';

/**
 * Notes and tasks for one meeting of a repeating event (a mock to settle the UI; nothing behind
 * it yet). Each meeting of a series has its own note and linked tasks, and so does the series
 * itself, for what carries from one meeting to the next.
 *
 * A meeting's sheet shows that meeting, with a strip for its series where the Repeats row was;
 * the strip opens the series, drawn as any event's sheet is. There is no list of meetings: the
 * calendar is where they are. The tasks still open from the meeting before are offered in one
 * line under the tasks, and its day opens it.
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

// a weekly 1:1, Tuesdays 10:30, around the story's now (Monday 22 June 2026, 9:48 AM)
type MeetingKey = 'jun23' | 'jun16' | 'jun9';
type Shown = MeetingKey | 'series';

interface Meeting {
  startAt: Date;
  /** the meeting before, whose open tasks it offers */
  previous?: MeetingKey;
  cancelled?: boolean;
}

const MEETINGS: Record<MeetingKey, Meeting> = {
  jun23: { startAt: storyDate(1, 10, 30), previous: 'jun16' },
  jun16: { startAt: storyDate(-6, 10, 30), previous: 'jun9' },
  jun9: { startAt: storyDate(-13, 10, 30), cancelled: true },
};

type Tasks = Record<Shown, LinkedTaskRowData[]>;
type Notes = Record<Shown, string | null>;

const TASKS: Tasks = {
  jun23: [],
  jun16: [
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
  jun9: [],
  // the series' own: what stays on the table from one meeting to the next
  series: [{ title: 'Agree Q3 goals', status: TaskStatus.IN_PROGRESS, dueDate: storyDate(30) }],
};

const NOTES: Notes = { jun23: null, jun16: '1:1 · Jun 16', jun9: null, series: '1:1 agenda' };

const isOpen = (task: LinkedTaskRowData) =>
  task.status === TaskStatus.NOT_STARTED || task.status === TaskStatus.IN_PROGRESS;

const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const longDay = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

function summary(tasks: LinkedTaskRowData[]): string | undefined {
  if (tasks.length === 0) return undefined;
  const open = tasks.filter(isOpen).length;
  return `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}${open ? ` · ${open} open` : ''}`;
}

/** muted text standing in for an empty list, as quiet as the heading over it */
function Quiet({ children }: { children: ReactNode }) {
  return (
    <p
      style={{
        margin: 0,
        padding: '6px 0',
        color: 'var(--subtle-foreground)',
        fontSize: 'var(--text-sm)',
      }}
    >
      {children}
    </p>
  );
}

/**
 * "2 still open from Jun 16 · Move here": the tasks the meeting before left open, in one line.
 * The day opens that meeting.
 */
function CarriedLine({
  count,
  from,
  onOpen,
  onMove,
}: {
  count: number;
  from: Date;
  onOpen: () => void;
  onMove: () => void;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        marginTop: 4,
        padding: '6px 8px 6px 10px',
        borderRadius: 'var(--radius-md)',
        background: 'var(--muted)',
        color: 'var(--muted-foreground)',
        fontSize: 'var(--text-xs)',
      }}
    >
      <Icon icon={ArrowRight} size={12} />
      <span style={{ flex: 1 }}>
        {count} still open from{' '}
        <button
          type="button"
          onClick={onOpen}
          style={{
            padding: 0,
            border: 0,
            background: 'none',
            color: 'var(--foreground)',
            font: 'inherit',
            textDecoration: 'underline',
            textDecorationColor: 'var(--border-strong)',
            textUnderlineOffset: 2,
            cursor: 'pointer',
          }}
        >
          {shortDay.format(from)}
        </button>
      </span>
      <Button size="xs" variant="ghost" onClick={onMove}>
        Move here
      </Button>
    </div>
  );
}

function JoinRow() {
  return (
    <DetailRow label="Meeting">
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
    </DetailRow>
  );
}

/** a property row: a pill on a local event, read-only text on a Google one */
function Row({
  google,
  label,
  glyph,
  children,
}: {
  google: boolean;
  label: string;
  glyph: typeof Clock;
  children: ReactNode;
}) {
  return google ? (
    <ReadOnlyRow label={label} glyph={glyph}>
      {children}
    </ReadOnlyRow>
  ) : (
    <DetailRow label={label}>
      <EntityPill glyph={glyph}>{children}</EntityPill>
    </DetailRow>
  );
}

interface SeriesSheetProps {
  /** what the sheet opens on: a meeting, or the series */
  initial: Shown;
  /** a Google Calendar series: its rows are read-only */
  google?: boolean;
  /** the series has no note yet */
  noSeriesNote?: boolean;
}

/**
 * The event sheet over the 1:1. The strip shows the series, the series' Next row its next
 * meeting, and the carried line's day the meeting before. "Move here" moves that meeting's open
 * tasks to the one shown; adding a note gives the meeting (or the series) its own.
 */
function SeriesSheet({ initial, google = false, noSeriesNote = false }: SeriesSheetProps) {
  const [shown, setShown] = useState<Shown>(initial);
  const [tasks, setTasks] = useState<Tasks>(TASKS);
  const [notes, setNotes] = useState<Notes>(noSeriesNote ? { ...NOTES, series: null } : NOTES);
  const color = google ? 'green' : 'indigo';
  const linked = tasks[shown];
  const note = notes[shown];
  const meeting = shown === 'series' ? undefined : MEETINGS[shown];

  const addTask = () =>
    setTasks({
      ...tasks,
      [shown]: [...linked, { title: 'New task', status: TaskStatus.NOT_STARTED, dueDate: null }],
    });
  const addNote = () =>
    setNotes({
      ...notes,
      [shown]: meeting ? `1:1 · ${shortDay.format(meeting.startAt)}` : '1:1 agenda',
    });

  // what was before and what is still open from it: offered only to a meeting still to come
  const previous = meeting?.previous;
  const carried =
    previous && meeting.startAt > storyDate(0, 9, 48) ? tasks[previous].filter(isOpen) : [];
  const moveHere = () => {
    if (!previous) return;
    setTasks({
      ...tasks,
      [previous]: tasks[previous].filter((t) => !isOpen(t)),
      [shown]: [...linked, ...carried],
    });
  };

  const noteAndTasks = (
    <>
      <DetailSection title={meeting ? 'Note' : 'Series note'} style={{ gap: 8 }}>
        {note ? (
          <TaskNoteCard
            title={note}
            updated={meeting ? shortDay.format(meeting.startAt) : 'Mar 3'}
            tasksSummary={summary(linked)}
            layout="stacked"
            onOpen={() => undefined}
          />
        ) : (
          <AddSlot onClick={addNote}>Add a note</AddSlot>
        )}
      </DetailSection>
      <DetailSection
        title="Tasks"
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
          <Quiet>{meeting ? 'No tasks for this meeting' : 'No tasks for the series'}</Quiet>
        )}
        {previous && carried.length > 0 && (
          <CarriedLine
            count={carried.length}
            from={MEETINGS[previous].startAt}
            onOpen={() => setShown(previous)}
            onMove={moveHere}
          />
        )}
      </DetailSection>
    </>
  );

  return (
    <SheetColumn>
      <SheetItemTitle barColor={color}>Mitchell / Jesse 1:1</SheetItemTitle>
      {google && (
        <SyncedBadge logo={<GoogleCalendarLogo size={16} />}>Google Calendar · Work</SyncedBadge>
      )}
      {meeting ? (
        // one meeting: when it is, and the series it belongs to in place of the Repeats row
        <>
          <DetailRows>
            <Row google={google} label="Date" glyph={CalendarDays}>
              {longDay.format(meeting.startAt)}
            </Row>
            <Row google={google} label="Time" glyph={Clock}>
              10:30 – 11:00 AM (EDT)
            </Row>
            <JoinRow />
          </DetailRows>
          <SeriesStrip
            title="Mitchell / Jesse 1:1"
            repeats="Every week on Tuesday"
            times="10:30 – 11:00 AM"
            color={color}
            onClick={() => setShown('series')}
          />
        </>
      ) : (
        // the series, as any event: how it repeats, and its next meeting
        <DetailRows>
          <Row google={google} label="Repeats" glyph={Repeat}>
            Every week on Tuesday
          </Row>
          <Row google={google} label="Time" glyph={Clock}>
            10:30 – 11:00 AM (EDT)
          </Row>
          <DetailRow label="Next">
            <EntityPill glyph={CalendarDays} onClick={() => setShown('jun23')}>
              {longDay.format(MEETINGS.jun23.startAt)} · Tomorrow
            </EntityPill>
          </DetailRow>
          <JoinRow />
        </DetailRows>
      )}
      <SheetDivider />
      {meeting?.cancelled ? <Quiet>This meeting was cancelled.</Quiet> : noteAndTasks}
    </SheetColumn>
  );
}

/**
 * Tomorrow's meeting, opened from the calendar: its own note and tasks, the series' strip, and
 * last week's open tasks offered in one line. The strip opens the series; "Jun 16" opens last
 * week's meeting.
 */
export const NextMeeting: Story = {
  name: 'Next meeting',
  render: () => <SeriesSheet initial="jun23" />,
};

/** Last week's meeting: its own note and tasks */
export const PastMeeting: Story = {
  name: 'Past meeting',
  render: () => <SeriesSheet initial="jun16" />,
};

/** A cancelled meeting: a line saying so, and its series */
export const CancelledMeeting: Story = {
  name: 'Cancelled meeting',
  render: () => <SeriesSheet initial="jun9" />,
};

/**
 * The series, from a meeting's strip, from search or from its note: drawn as any event, with how
 * it repeats, its next meeting, and its own note and tasks
 */
export const Series: Story = {
  render: () => <SeriesSheet initial="series" />,
};

/** The series before it has a note of its own */
export const SeriesNoNote: Story = {
  name: 'Series – no note yet',
  render: () => <SeriesSheet initial="series" noSeriesNote />,
};

/** A Google Calendar series: read-only rows, but its meetings take notes and tasks the same way */
export const GoogleMeeting: Story = {
  name: 'Next meeting – Google Calendar',
  render: () => <SeriesSheet initial="jun23" google />,
};
