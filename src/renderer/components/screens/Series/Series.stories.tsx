import { useRef, useState, type ReactNode } from 'react';
import type { EventId, NoteId } from '@common/ids';
import { TaskStatus, type Mention } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowRight, CalendarDays, Clock, Plus, Repeat, Video } from 'lucide-react';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { DetailRow, DetailRows, ReadOnlyRow } from '../../detail/DetailRow';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill } from '../../entities/EntityPill';
import { LinkedTaskRow, type LinkedTaskRowData } from '../../lists/LinkedTaskRow';
import { MentionsSection } from '../../detail/MentionsSection';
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
import { STORY_NOW, storyAgo, storyDate } from '../../lib/story-dates';

/**
 * Notes and tasks for one meeting of a repeating event (`docs/calendar/meeting-links.md`). Each
 * meeting of a series has its own note and linked tasks; the series has none of its own. The event
 * sheet is the one any event has (`EventSheet`), for the meeting it was opened on, with one
 * addition still to build (step 6): the tasks still open from the meeting before, offered in one
 * line under the tasks ("Move here"), whose day opens that meeting.
 *
 * What carries across every meeting (a standing agenda) is a plain note that mentions the event:
 * it is listed under Mentioned in on each of them.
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

interface Meeting {
  startAt: Date;
  /** the meeting before, whose open tasks a meeting still to come offers */
  previous?: MeetingKey;
  cancelled?: boolean;
}

const MEETINGS: Record<MeetingKey, Meeting> = {
  jun23: { startAt: storyDate(1, 10, 30), previous: 'jun16' },
  jun16: { startAt: storyDate(-6, 10, 30), previous: 'jun9' },
  jun9: { startAt: storyDate(-13, 10, 30), cancelled: true },
};

type Tasks = Record<MeetingKey, LinkedTaskRowData[]>;
type Notes = Record<MeetingKey, string | null>;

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
};

const NOTES: Notes = { jun23: null, jun16: '1:1 · Jun 16', jun9: null };

// the standing agenda: a plain note that mentions the 1:1, so every meeting of it lists it
const AGENDA: Mention[] = [
  {
    source: {
      type: 'note',
      id: 'nte_agenda' as NoteId,
      title: '1:1 agenda',
      linkedEventId: null,
      linkedEventOriginalStart: null,
    },
    updatedAt: storyAgo(60 * 24 * 5),
  },
  {
    source: {
      type: 'note',
      id: 'nte_q3' as NoteId,
      title: 'Q3 planning',
      linkedEventId: 'evt_planning' as EventId,
      linkedEventOriginalStart: null,
    },
    updatedAt: storyAgo(60 * 24 * 12),
  },
];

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

interface MeetingSheetProps {
  /** the meeting the sheet opens on */
  initial: MeetingKey;
  /** a Google Calendar series: its rows are read-only */
  google?: boolean;
}

/**
 * The event sheet over one meeting of the 1:1. "Move here" moves the meeting before's open tasks
 * to this one, and its day shows that meeting; adding a note gives the meeting its own.
 */
function MeetingSheet({ initial, google = false }: MeetingSheetProps) {
  const [shown, setShown] = useState<MeetingKey>(initial);
  const [tasks, setTasks] = useState<Tasks>(TASKS);
  const [notes, setNotes] = useState<Notes>(NOTES);
  const meeting = MEETINGS[shown];
  const linked = tasks[shown];
  const note = notes[shown];
  const color = google ? 'green' : 'indigo';

  // the meeting before, and what is still open from it: offered to a meeting still to come
  const previous = meeting.previous;
  const carried = previous && meeting.startAt > STORY_NOW ? tasks[previous].filter(isOpen) : [];

  const addTask = () =>
    setTasks({
      ...tasks,
      [shown]: [...linked, { title: 'New task', status: TaskStatus.NOT_STARTED, dueDate: null }],
    });
  const addNote = () =>
    setNotes({ ...notes, [shown]: `1:1 · ${shortDay.format(meeting.startAt)}` });
  const moveHere = () => {
    if (!previous) return;
    setTasks({
      ...tasks,
      [previous]: tasks[previous].filter((t) => !isOpen(t)),
      [shown]: [...linked, ...carried],
    });
  };

  return (
    <SheetColumn>
      <SheetItemTitle barColor={color}>Mitchell / Jesse 1:1</SheetItemTitle>
      {google && (
        <SyncedBadge logo={<GoogleCalendarLogo size={16} />}>Google Calendar · Work</SyncedBadge>
      )}
      <DetailRows>
        <Row google={google} label="Date" glyph={CalendarDays}>
          {longDay.format(meeting.startAt)}
        </Row>
        <Row google={google} label="Time" glyph={Clock}>
          10:30 – 11:00 AM (EDT)
        </Row>
        <Row google={google} label="Repeats" glyph={Repeat}>
          Every week on Tuesday
        </Row>
        <JoinRow />
      </DetailRows>
      <SheetDivider />
      {meeting.cancelled ? (
        <Quiet>This meeting was cancelled.</Quiet>
      ) : (
        <>
          <DetailSection title="Event note" style={{ gap: 8 }}>
            {note ? (
              <TaskNoteCard
                title={note}
                updated={shortDay.format(meeting.startAt)}
                tasksSummary={summary(linked)}
                layout="stacked"
                onOpen={() => undefined}
              />
            ) : (
              <AddSlot onClick={addNote}>Add a note</AddSlot>
            )}
          </DetailSection>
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
      )}
      <MentionsSection mentions={AGENDA} />
    </SheetColumn>
  );
}

/**
 * Tomorrow's meeting, opened from the calendar: its own note and tasks (none yet), and last
 * week's open tasks offered in one line. "Jun 16" opens last week's meeting.
 */
export const NextMeeting: Story = {
  name: 'Next meeting',
  render: () => <MeetingSheet initial="jun23" />,
};

/** Last week's meeting: its own note and tasks */
export const PastMeeting: Story = {
  name: 'Past meeting',
  render: () => <MeetingSheet initial="jun16" />,
};

/**
 * A cancelled meeting: a line saying so in place of adding a note or tasks. In the app, a note or
 * tasks linked to it before it was cancelled (sync keeps those links) are still listed under the
 * line, with nothing to add.
 */
export const CancelledMeeting: Story = {
  name: 'Cancelled meeting',
  render: () => <MeetingSheet initial="jun9" />,
};

/** A Google Calendar series: read-only rows, but its meetings take notes and tasks the same way */
export const GoogleMeeting: Story = {
  name: 'Next meeting – Google Calendar',
  render: () => <MeetingSheet initial="jun23" google />,
};
