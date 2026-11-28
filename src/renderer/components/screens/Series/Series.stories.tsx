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
import { Tabs, TabsList, TabsPanel, TabsTab } from '../../ui/Tabs';
import { TaskNoteCard } from '../../detail/TaskNoteCard';
import { TooltipProvider } from '../../ui/Tooltip';
import { SeriesTimeline, type SeriesOccurrenceData } from '../../calendar/SeriesTimeline';
import { SAMPLE_SERIES } from '../../calendar/SeriesTimeline/fixtures';
import { STORY_NOW, storyDate } from '../../lib/story-dates';

/**
 * Notes and tasks for one meeting of a repeating event (a mock to settle the UI; nothing behind
 * it yet). Each meeting of a series has its own note and linked tasks. Two ways to reach the
 * others from the event sheet, to compare:
 *
 * - **A. Tabs**: "This meeting" and "All meetings". The series (its note and every meeting) is a
 *   tab of its own, so a meeting's tab holds only that meeting.
 * - **B. Earlier meetings**: the meeting, then the three before it at the end of the sheet, and
 *   "All meetings" for the rest.
 *
 * In both, the tasks still open from the meeting before are offered in one line under the tasks.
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

/** "2 still open from Jun 16 · Move here": the tasks the meeting before left open, in one line */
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
  /** A: tabs for this meeting and all of them; B: the meetings before this one at the end */
  layout: 'tabs' | 'earlier';
  /** the meeting the sheet opens on, by its original start; null for the series alone */
  initial: Date | null;
  /** A: opens on the All meetings tab */
  allMeetings?: boolean;
  /** a Google Calendar series: its rows are read-only */
  google?: boolean;
}

/**
 * The event sheet over the 1:1. A meeting in a list shows it; "Move here" moves the previous
 * meeting's open tasks to the one shown; adding a note gives the meeting its own.
 */
function SeriesSheet({ layout, initial, allMeetings = false, google = false }: SeriesSheetProps) {
  const [current, setCurrent] = useState<Date | null>(initial);
  const [tab, setTab] = useState<'meeting' | 'all'>(allMeetings ? 'all' : 'meeting');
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
  const show = (o: SeriesOccurrenceData) => {
    setCurrent(o.originalStartAt);
    setTab('meeting');
  };

  const title = (
    <>
      <SheetItemTitle barColor={color}>Mitchell / Jesse 1:1</SheetItemTitle>
      {google && (
        <SyncedBadge logo={<GoogleCalendarLogo size={16} />}>Google Calendar · Work</SyncedBadge>
      )}
    </>
  );
  const repeats = (
    <Row google={google} label="Repeats" glyph={Repeat}>
      Every week on Tuesday
    </Row>
  );
  const time = (
    <Row google={google} label="Time" glyph={Clock}>
      10:30 – 11:00 AM (EDT)
    </Row>
  );

  // the series: its own note and every meeting
  const seriesContent = (
    <>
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
          current={layout === 'tabs' ? meeting?.originalStartAt : undefined}
          color={color}
          onOpen={show}
          onShowEarlier={() => undefined}
        />
      </DetailSection>
    </>
  );

  // the series alone (B's "All meetings", or opened from search): how it repeats, then the series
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
        {seriesContent}
      </SheetColumn>
    );
  }

  const key = meeting.originalStartAt.getTime();
  const linked = tasks[key] ?? [];
  const index = occurrences.indexOf(meeting);
  const future = meeting.startAt.getTime() >= STORY_NOW.getTime();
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

  // the meeting shown: when it is, its note and its tasks
  const meetingContent = (
    <>
      <DetailRows>
        <Row google={google} label="Date" glyph={CalendarDays}>
          {longDay.format(meeting.startAt)}
        </Row>
        {time}
        {layout === 'earlier' && repeats}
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
    </>
  );

  if (layout === 'tabs') {
    return (
      <SheetColumn>
        {title}
        <Tabs variant="line" value={tab} onValueChange={(value) => setTab(value)}>
          <TabsList>
            <TabsTab value="meeting">{shortDay.format(meeting.startAt)}</TabsTab>
            <TabsTab value="all">All meetings</TabsTab>
          </TabsList>
          <TabsPanel
            value="meeting"
            style={{ display: 'grid', gap: 'var(--space-4)', paddingTop: 16 }}
          >
            {meetingContent}
          </TabsPanel>
          <TabsPanel value="all" style={{ display: 'grid', gap: 'var(--space-4)', paddingTop: 16 }}>
            <DetailRows>
              {repeats}
              {time}
            </DetailRows>
            <SheetDivider />
            {seriesContent}
          </TabsPanel>
        </Tabs>
      </SheetColumn>
    );
  }

  // B: the three meetings before this one, newest first
  const earlier = occurrences.slice(index + 1, index + 4);
  return (
    <SheetColumn>
      {title}
      {meetingContent}
      {earlier.length > 0 && (
        <>
          <SheetDivider />
          <DetailSection
            title="Earlier meetings"
            action={
              <Button size="xs" variant="ghost" onClick={() => setCurrent(null)}>
                All meetings
              </Button>
            }
          >
            <SeriesTimeline occurrences={earlier} color={color} onOpen={show} />
          </DetailSection>
        </>
      )}
    </SheetColumn>
  );
}

const NEXT = SAMPLE_SERIES[1].originalStartAt;
const LAST = SAMPLE_SERIES[2].originalStartAt;

/**
 * A. Tomorrow's meeting, opened from the calendar. Its tab is named by its day; last week's open
 * tasks are offered under its tasks.
 */
export const TabsNextMeeting: Story = {
  name: 'A. Tabs – next meeting',
  render: () => <SeriesSheet layout="tabs" initial={NEXT} />,
};

/** A. The All meetings tab: how the series repeats, its note, and every meeting */
export const TabsAllMeetings: Story = {
  name: 'A. Tabs – all meetings',
  render: () => <SeriesSheet layout="tabs" initial={NEXT} allMeetings />,
};

/** A. Last week's meeting: its own note and tasks */
export const TabsPastMeeting: Story = {
  name: 'A. Tabs – past meeting',
  render: () => <SeriesSheet layout="tabs" initial={LAST} />,
};

/** B. Tomorrow's meeting, and the three before it at the end of the sheet */
export const EarlierNextMeeting: Story = {
  name: 'B. Earlier meetings – next meeting',
  render: () => <SeriesSheet layout="earlier" initial={NEXT} />,
};

/** B. Last week's meeting, its note and tasks, then the meetings before it */
export const EarlierPastMeeting: Story = {
  name: 'B. Earlier meetings – past meeting',
  render: () => <SeriesSheet layout="earlier" initial={LAST} />,
};

/**
 * The series opened on its own, from search or from its series note (and B's "All meetings"):
 * how it repeats, the series note, and its meetings with none selected
 */
export const SeriesAlone: Story = {
  name: 'Series, no meeting chosen',
  render: () => <SeriesSheet layout="earlier" initial={null} />,
};

/** A Google Calendar series, as A: read-only rows, but its meetings take notes and tasks the same */
export const GoogleSeries: Story = {
  name: 'A. Tabs – Google Calendar',
  render: () => <SeriesSheet layout="tabs" initial={NEXT} google />,
};
