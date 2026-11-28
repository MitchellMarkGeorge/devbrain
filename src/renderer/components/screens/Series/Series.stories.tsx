import { useRef, useState, type ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowRight, Clock, FileText, Plus, Repeat, Video } from 'lucide-react';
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
import { MeetingStepper } from '../../calendar/MeetingStepper';
import { SeriesTimeline, type SeriesOccurrenceData } from '../../calendar/SeriesTimeline';
import { SAMPLE_SERIES } from '../../calendar/SeriesTimeline/fixtures';
import { STORY_NOW, storyDate } from '../../lib/story-dates';

/**
 * Notes and tasks for one meeting of a repeating event (a mock to settle the UI; nothing behind
 * it yet). Each meeting of a series has its own note and linked tasks. The event sheet shows one
 * meeting: a stepper under the title moves to the one before or after, and its date opens the
 * series' meetings. The tasks still open from the meeting before are offered in one line. A
 * series opened on its own (from search or a note) shows its series note and its meetings.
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

const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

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

/** "2 open from Jun 16 · Move here": the tasks the meeting before left open, in one line */
function CarriedLine({ count, from, onMove }: { count: number; from: Date; onMove: () => void }) {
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
        {count} still open from {shortDay.format(from)}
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

interface SeriesSheetProps {
  /** the meeting the sheet opens on, by its original start; null for the series alone */
  initial: Date | null;
  /** a Google Calendar series: its rows are read-only */
  google?: boolean;
  /** draws the stepper's list of meetings open */
  menuOpen?: boolean;
}

/**
 * The event sheet over the 1:1. The stepper and the list of meetings show another; "Move here"
 * moves the previous meeting's open tasks to the one shown; adding a note gives the meeting its
 * own.
 */
function SeriesSheet({ initial, google = false, menuOpen }: SeriesSheetProps) {
  const [current, setCurrent] = useState<Date | null>(initial);
  const [tasks, setTasks] = useState<Tasks>(TASKS);
  const [series, setSeries] = useState<SeriesOccurrenceData[]>(SAMPLE_SERIES);

  // the counts follow the tasks as they change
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
  const repeats = google ? (
    <ReadOnlyRow label="Repeats" glyph={Repeat}>
      Every week on Tuesday
    </ReadOnlyRow>
  ) : (
    <DetailRow label="Repeats">
      <EntityPill glyph={Repeat}>Every week on Tuesday</EntityPill>
    </DetailRow>
  );
  const time = google ? (
    <ReadOnlyRow label="Time" glyph={Clock}>
      10:30 – 11:00 AM (EDT)
    </ReadOnlyRow>
  ) : (
    <DetailRow label="Time">
      <EntityPill glyph={Clock}>10:30 – 11:00 AM (EDT)</EntityPill>
    </DetailRow>
  );

  // the series alone: how it repeats, its own note, and its meetings
  if (!meeting) {
    return (
      <SheetColumn>
        {title}
        <DetailRows>
          {repeats}
          {time}
          <JoinRow />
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
        <DetailSection title="Meetings">
          <SeriesTimeline
            occurrences={occurrences}
            color={color}
            onOpen={(o) => setCurrent(o.originalStartAt)}
            onShowEarlier={() => undefined}
          />
        </DetailSection>
      </SheetColumn>
    );
  }

  const key = meeting.originalStartAt.getTime();
  const linked = tasks[key] ?? [];
  const index = occurrences.indexOf(meeting);
  // newest first: the meeting after is the one above, the one before is below
  const after = occurrences[index - 1];
  const before = occurrences[index + 1];
  const future = meeting.startAt.getTime() >= STORY_NOW.getTime();
  const next = [...occurrences]
    .reverse()
    .find((o) => o.state === undefined && o.startAt.getTime() >= STORY_NOW.getTime());
  // the meeting before this one that took place, and what is still open from it
  const previous = occurrences.slice(index + 1).find((o) => o.state !== 'cancelled');
  const carried =
    previous && future ? (tasks[previous.originalStartAt.getTime()] ?? []).filter(isOpen) : [];
  const cancelled = meeting.state === 'cancelled';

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

  return (
    <SheetColumn>
      {title}
      <MeetingStepper
        startAt={meeting.startAt}
        next={meeting === next}
        cancelled={cancelled}
        onPrevious={before && (() => setCurrent(before.originalStartAt))}
        onNext={after && (() => setCurrent(after.originalStartAt))}
        defaultMenuOpen={menuOpen}
        menu={
          <>
            <SeriesTimeline
              occurrences={occurrences}
              current={meeting.originalStartAt}
              color={color}
              onOpen={(o) => setCurrent(o.originalStartAt)}
              onShowEarlier={() => undefined}
            />
            <SheetDivider />
            <Button
              size="xs"
              variant="ghost"
              icon={FileText}
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setCurrent(null)}
            >
              Series note and all meetings
            </Button>
          </>
        }
      />
      <DetailRows>
        {time}
        {repeats}
        <JoinRow />
      </DetailRows>
      <SheetDivider />

      {cancelled ? (
        <Quiet>This meeting was cancelled.</Quiet>
      ) : (
        <>
          <DetailSection title="Note" style={{ gap: 8 }}>
            {meeting.note ? (
              <TaskNoteCard
                title={meeting.note.title}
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
              <Quiet>No tasks for this meeting</Quiet>
            )}
            {previous && carried.length > 0 && (
              <CarriedLine
                count={carried.length}
                from={previous.originalStartAt}
                onMove={moveHere}
              />
            )}
          </DetailSection>
        </>
      )}
    </SheetColumn>
  );
}

/**
 * Tomorrow's meeting, opened from the calendar: the stepper, then one line offering last week's
 * open tasks. Step with ‹ ›, or click the date for the series' meetings.
 */
export const NextMeeting: Story = {
  name: 'Next meeting',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[1].originalStartAt} />,
};

/** The stepper's list of meetings, open */
export const MeetingsMenu: Story = {
  name: 'Next meeting – list of meetings',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[1].originalStartAt} menuOpen />,
};

/** Last week's meeting: its own note and tasks, one done */
export const PastMeeting: Story = {
  name: 'Past meeting',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[2].originalStartAt} />,
};

/** A cancelled meeting: a line saying so, and the stepper to move on */
export const CancelledMeeting: Story = {
  name: 'Cancelled meeting',
  render: () => <SeriesSheet initial={SAMPLE_SERIES[5].originalStartAt} />,
};

/**
 * The series opened on its own, from search or from its series note: how it repeats, the series
 * note, and its meetings with none selected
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
