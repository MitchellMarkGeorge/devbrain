/**
 * A proposal, not the design system: Home in the "Quiet" direction, built from the Tasks page's
 * rows and the building blocks. One column, left-aligned like every other page: the day, the
 * greeting and the summary; the capture field; Home's one section (what comes up soonest); the
 * footer. The time of day's light stays, at half its strength, behind the greeting only.
 *
 * Compare with Screens/Home/Home, which shows the same mornings today.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import type { TaskId } from '@common/ids';
import {
  ArrowRight,
  CalendarDate,
  Tasks as TasksIcon,
  Notes,
  Flag,
  Projects,
  Reload,
  Meeting,
} from '../../ui/Icon/icons';
import { Logomark } from '../../ui/Logomark';
import { HomeBackdrop } from '../../home/HomeBackdrop';
import { ProviderTile } from '../../entities/ProviderTile';
import { resolveColor } from '../../types';
import { STORY_NOW, storyDay } from '../../lib/story-dates';
import {
  sampleEventLink,
  sampleLinear,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import base from './QuietBase.module.css';
import blocks from './QuietComponents.module.css';
import rows from './QuietTasks.module.css';
import styles from './QuietPages.module.css';
import { cx, QButton } from './QuietComponents';
import { QuietWindow } from './QuietFrame';
import { NoteCard } from './QuietEntities';
import { QuietRow } from './QuietRows';
import { NOTES } from '../Notes/data';

const meta = {
  title: 'Proposals/Quiet/Home',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const AUTH = sampleProject('Auth Overhaul', 'blue');

const TODAY = [
  sampleTask({
    id: 'tsk_refresh' as TaskId,
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(-4),
    external: sampleLinear('ENG-131'),
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_audit' as TaskId,
    title: 'Audit token storage',
    priority: TaskPriority.HIGH,
    dueDate: storyDay(-3),
    external: sampleLinear('ENG-118'),
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_pkce' as TaskId,
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(0),
    external: sampleLinear('ENG-124'),
    subtaskProgress: { completed: 3, total: 4 },
    project: AUTH,
    link: sampleEventLink('Mitchell / Jesse 1:1', 'green'),
  }),
  sampleTask({
    id: 'tsk_guide' as TaskId,
    title: 'Write PKCE migration guide',
    dueDate: storyDay(0),
    project: AUTH,
  }),
];

const MEETINGS = [
  { time: '10:00 AM', title: 'Sprint Planning', color: 'green', when: 'in 12 min', join: true },
  { time: '10:30 AM', title: 'Mitchell / Jesse 1:1', color: 'green', when: '10:30 – 11:00' },
  { time: '1:00 PM', title: 'Design Review', color: 'blue', when: '1:00 – 1:30' },
];

/** A section: its name and count, a ghost link to its page at the end, then its rows. */
function Section({
  title,
  count,
  link,
  more,
  children,
}: {
  title: string;
  count?: number;
  link?: string;
  more?: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.section} aria-label={title}>
      <div className={styles.sectionHead}>
        {title}
        {count != null && <span className={styles.count}>{count}</span>}
        <span className={styles.spacer} />
        {link && (
          <QButton variant="ghost" size="sm">
            {link}
            <ArrowRight size={12} strokeWidth={1.75} />
          </QButton>
        )}
      </div>
      {children}
      {more && <div className={styles.more}>{more}</div>}
    </section>
  );
}

/** Today's meetings: its time, its calendar's colour, the title and when; Join on the next. */
function Meetings() {
  return (
    <Section title="Meetings" count={4} link="Calendar" more="1 more meeting today">
      <div className={styles.rows}>
        {MEETINGS.map((m) => (
          <div key={m.title} className={cx(styles.meeting, m.join && styles.meetingSoon)}>
            <span className={styles.meetingTime}>{m.time}</span>
            <span className={styles.meetingBar} style={{ background: resolveColor(m.color) }} />
            <span className={styles.meetingTitle}>{m.title}</span>
            <span className={styles.meetingWhen}>{m.when}</span>
            {m.join ? (
              <QButton size="sm" icon={Meeting}>
                Join
              </QButton>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
    </Section>
  );
}

/** Today's tasks: the Tasks page's rows, overdue first. */
function Tasks() {
  return (
    <Section title="Tasks" count={6} link="All tasks" more="2 more tasks today">
      <div className={styles.rows} role="list">
        {TODAY.map((task) => (
          <QuietRow key={task.id} task={task} compact />
        ))}
      </div>
    </Section>
  );
}

/** The notes opened last, as cards. */
function RecentNotes() {
  return (
    <Section title="Recent notes" link="All notes">
      <div className={styles.cards}>
        {NOTES.slice(0, 3).map((note) => (
          <NoteCard key={note.title} note={note} />
        ))}
      </div>
    </Section>
  );
}

const STEPS = [
  {
    tile: <ProviderTile provider="google-calendar" />,
    title: 'Connect Google Calendar',
    text: 'Your meetings show up here, and move to the top just before they start.',
    action: 'Connect',
  },
  {
    tile: <ProviderTile provider="linear" />,
    title: 'Connect Linear',
    text: 'Issues assigned to you show up as tasks, and stay in sync.',
    action: 'Connect',
  },
  {
    tile: (
      <span className={cx(base.control, styles.setupTile)}>
        <Projects size={16} strokeWidth={1.75} />
      </span>
    ),
    title: 'Start a project',
    text: 'Group tasks and notes toward a goal, and see its progress here.',
    action: 'Create',
  },
];

function GetStarted() {
  return (
    <Section title="Get started">
      <div className={styles.rows}>
        {STEPS.map((step) => (
          <div key={step.title} className={styles.setup}>
            {step.tile}
            <span className={styles.setupText}>
              <b>{step.title}</b>
              {step.text}
            </span>
            <QButton size="sm">{step.action}</QButton>
          </div>
        ))}
      </div>
    </Section>
  );
}

/**
 * Home: the logomark, the greeting and the summary, centred; the composer and its tip; the one
 * section; the footer; over the time of day's light, at its full strength.
 */
function QuietHome({
  greeting = 'Good morning',
  summary,
  tip = 'Type “tomorrow” or “#Auth Overhaul” and the details fill in. Press Enter to add.',
  paused = true,
  width,
  height,
  children,
}: {
  greeting?: string;
  summary: ReactNode;
  tip?: string;
  /** Google Calendar needs signing in again: the footer says so, with Reconnect */
  paused?: boolean;
  width?: number;
  height?: number;
  children: ReactNode;
}) {
  return (
    <QuietWindow page="Home" title="Home" width={width} height={height}>
      <HomeBackdrop now={STORY_NOW} className={styles.homeBackdrop}>
        <div className={styles.home}>
          <div className={styles.homeColumn}>
            <header className={styles.homeHead}>
              <Logomark size="md" className={styles.logomark} />
              <h1 className={styles.greeting}>{greeting}</h1>
              <p className={styles.summary}>{summary}</p>
            </header>
            <div>
              <Composer />
              <p className={styles.tip}>{tip}</p>
            </div>
            {children}
            <footer className={styles.footer}>
              <span>
                Press <span className={styles.key}>⌘K</span> to search.
              </span>
              {paused && (
                <span>
                  Google Calendar paused
                  <QButton variant="ghost" size="sm" icon={Reload}>
                    Reconnect
                  </QButton>
                </span>
              )}
            </footer>
          </div>
        </div>
      </HomeBackdrop>
    </QuietWindow>
  );
}

const KINDS = [
  { label: 'Task', icon: TasksIcon },
  { label: 'Note', icon: Notes },
  { label: 'Event', icon: CalendarDate },
];

/**
 * The composer: what to add (Task, Note, Event, as views), the text, the new item's properties as
 * pills that open their pickers, and Add task, the page's one primary button. A panel of glass over
 * the light, a rectangle (it holds what you type), 14px corners.
 */
function Composer() {
  return (
    <div className={styles.composer}>
      <div className={rows.tabs} role="group" aria-label="Add">
        {KINDS.map(({ label, icon: Icon }, i) => (
          <button
            key={label}
            type="button"
            className={cx(rows.tab, styles.kind, i === 0 && base.control)}
            aria-pressed={i === 0}
          >
            <Icon size={14} strokeWidth={1.75} />
            {label}
          </button>
        ))}
      </div>
      <input className={styles.composerInput} placeholder="What needs doing?" />
      <div className={styles.composerFoot}>
        {[
          { icon: Projects, label: 'No project' },
          { icon: CalendarDate, label: 'Today' },
          { icon: Flag, label: 'Priority' },
        ].map(({ icon: Icon, label }) => (
          <button
            key={label}
            type="button"
            aria-haspopup="dialog"
            className={cx(base.control, blocks.propPill, label !== 'Today' && blocks.propPillEmpty)}
          >
            <Icon size={12} strokeWidth={1.75} />
            {label}
          </button>
        ))}
        <span className={styles.spacer} />
        <QButton variant="primary" keys="↵">
          Add task
        </QButton>
      </div>
    </div>
  );
}

const MEETING_SOON = (
  <>
    <b>Sprint Planning</b> starts in 12 minutes. You have <b>6 tasks</b> today, and{' '}
    <span className={styles.overdue}>2 are overdue</span>.
  </>
);

/** A meeting in 12 minutes is the soonest thing, so Meetings is the section. */
export const Default: Story = {
  name: 'Home (dark)',
  render: () => <QuietHome summary={MEETING_SOON}>{<Meetings />}</QuietHome>,
  globals: { theme: 'dark' },
};

/** The same morning in the light theme. */
export const Light: Story = {
  name: 'Home (light)',
  render: () => <QuietHome summary={MEETING_SOON}>{<Meetings />}</QuietHome>,
  globals: { theme: 'light' },
};

/** No meetings today: today's tasks, as the Tasks page draws them. */
export const TasksToday: Story = {
  name: 'Home, no meetings: today’s tasks',
  render: () => (
    <QuietHome
      summary={
        <>
          You have <b>6 tasks</b> today, and <span className={styles.overdue}>2 are overdue</span>.
          There are no meetings today.
        </>
      }
    >
      <Tasks />
    </QuietHome>
  ),
  globals: { theme: 'dark' },
};

/** Nothing due and no meetings: the notes opened last, as cards. */
export const FreeDay: Story = {
  name: 'Home, a free day: recent notes (light)',
  render: () => (
    <QuietHome
      paused={false}
      summary={
        <>
          <span className={styles.good}>Your day is clear</span>: nothing due and no meetings. Your
          next meeting is tomorrow at 9:30.
        </>
      }
    >
      <RecentNotes />
    </QuietHome>
  ),
  globals: { theme: 'light' },
};

/** A new workspace: Get started is the section. */
export const FirstRun: Story = {
  name: 'Home, first run',
  render: () => (
    <QuietHome
      greeting="Welcome to SurveyMonkey"
      paused={false}
      tip="Try “Draft Q3 roadmap tomorrow”."
      summary="This is your Home. As you add tasks, notes and meetings, the ones that matter most right now show up here."
    >
      <GetStarted />
    </QuietHome>
  ),
  globals: { theme: 'dark' },
};

/** The compact window, 960 × 640. */
export const Compact: Story = {
  name: 'Home, a compact window',
  render: () => (
    <QuietHome summary={MEETING_SOON} width={960} height={640}>
      <Meetings />
    </QuietHome>
  ),
  globals: { theme: 'dark' },
};
