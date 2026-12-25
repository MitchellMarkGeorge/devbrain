import { TaskPriority, TaskStatus } from '@common/types';
/** The Home screens, as components the stories (and other screens' stories) render. */
import type { ReactNode } from 'react';
import { Projects as ProjectsIcon, Reload } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { CaptureBox } from '../../home/CaptureBox';
import { HomeBackdrop } from '../../home/HomeBackdrop';
import { useFormat } from '../../lib/format';
import { HomeRow, HomeRowNote } from '../../home/HomeRow';
import { Icon } from '../../ui/Icon';
import { Progress } from '../../ui/Progress';
import { Heading } from '../../layout/Heading';
import { HomeCards, HomeSection } from '../../home/HomeSection';
import { Kbd } from '../../ui/Kbd';
import { Logomark } from '../../ui/Logomark';
import { NoteCard } from '../../notes/NoteCard';
import { PageContent } from '../../shell/Page';
import { ProviderTile } from '../../entities/ProviderTile';
import { SetupRow } from '../../home/SetupRow';
import { TaskRow } from '../../lists/TaskRow';
import type { TaskRowData } from '../../lists/TaskRow';
import { Text } from '../../layout/Text';
import { ScreenFrame, type ScreenFrameProps } from '../Shell/AppFrame';
import {
  sampleEventLink,
  sampleLinear,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { storyAgo, storyDay } from '../../lib/story-dates';
import type { TaskId } from '@common/ids';
import { sampleNote } from '../../notes/NoteCard/fixtures';
import { HomeMeetingRow } from '../../home/HomeRow';
import { SAMPLE_MEETINGS } from '../../home/HomeRow/fixtures';

const TIP = 'Type a day, like "tomorrow", and the date fills in. Press Enter to add.';

const TASKS: TaskRowData[] = [
  sampleTask({
    id: 'tsk_refresh' as TaskId,
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(0),
    external: sampleLinear('ENG-131'),
    project: sampleProject('Auth Overhaul', 'blue'),
  }),
  sampleTask({
    id: 'tsk_audit' as TaskId,
    title: 'Audit token storage',
    priority: TaskPriority.HIGH,
    dueDate: storyDay(0),
    external: sampleLinear('ENG-118'),
    project: sampleProject('Auth Overhaul', 'blue'),
  }),
  sampleTask({
    id: 'tsk_pkce' as TaskId,
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(0),
    external: sampleLinear('ENG-124'),
    subtaskProgress: { completed: 3, total: 4 },
    project: sampleProject('Auth Overhaul', 'blue'),
    link: sampleEventLink('Mitchell / Jesse 1:1', 'green'),
  }),
];

// the summary's words that stand out take its 15px
const INHERIT = { fontSize: 'inherit', lineHeight: 'inherit' };

/** The words of the summary sentence that stand out. */
function Strong({ children }: { children: ReactNode }) {
  return (
    <Text tone="strong" weight="medium" style={INHERIT}>
      {children}
    </Text>
  );
}

/** Logomark, greeting, summary, the capture box and its tip, the sections and the footer, over the backdrop. */
function HomePage({
  greeting = 'Good morning',
  summary,
  tip = TIP,
  paused = true,
  at,
  children,
}: {
  greeting?: string;
  summary: ReactNode;
  tip?: string;
  /** Google Calendar is paused: the footer offers Reconnect */
  paused?: boolean;
  /** the time the backdrop's light is drawn for, when not the story's `now` */
  at?: Date;
  children: ReactNode;
}) {
  const { now } = useFormat('minute');
  return (
    <HomeBackdrop now={at ?? now}>
      <PageContent layout="home">
        {/* the header, the composer, the section and the footer, 32px apart */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
            }}
          >
            <Logomark size="md" style={{ width: 44, marginBottom: 20 }} />
            <Heading level={1} variant="greeting">
              {greeting}
            </Heading>
            <Text
              tone="muted"
              align="center"
              style={{ marginTop: 12, maxWidth: 600, fontSize: 15, lineHeight: '24px' }}
            >
              {summary}
            </Text>
          </div>
          <CaptureBox tip={tip} />
          {/* one section: what comes up soonest, or else what you just did */}
          <div>{children}</div>
          <Text
            size="xs"
            tone="muted"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Press <Kbd>⌘K</Kbd> to search.
            </span>
            {paused && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Google Calendar paused
                <Button variant="ghost" size="sm" icon={Reload}>
                  Reconnect
                </Button>
              </span>
            )}
          </Text>
        </div>
      </PageContent>
    </HomeBackdrop>
  );
}

function Meetings() {
  return (
    <HomeSection title="Meetings" count={4} link="Calendar" more="1 more meeting today">
      {SAMPLE_MEETINGS.map((meeting, i) => (
        <HomeMeetingRow
          key={meeting.title}
          event={meeting}
          current={i === 0}
          onJoin={i === 0 ? () => {} : undefined}
        />
      ))}
    </HomeSection>
  );
}

/** What is due today, with every overdue task counted under the rows in the overdue red. */
function Tasks({ count = 4, overdue = 2 }: { count?: number; overdue?: number }) {
  const more = count - TASKS.length;
  return (
    <HomeSection
      title="Due today"
      count={count}
      link="Focus"
      more={
        <>
          {more > 0 && `${more} more due today`}
          {more > 0 && overdue > 0 && ' · '}
          {overdue > 0 && (
            <Text size="xs" tone="overdue">
              {overdue} {overdue === 1 ? 'task' : 'tasks'} overdue
            </Text>
          )}
        </>
      }
    >
      <div role="grid" aria-label="Due today">
        {TASKS.map((task) => (
          <TaskRow key={task.id} task={task} compact />
        ))}
      </div>
    </HomeSection>
  );
}

function NotesCards() {
  return (
    <HomeSection title="Recent notes" link="All notes">
      <HomeCards>
        <NoteCard
          note={sampleNote({
            title: 'PKCE design notes',
            updatedAt: storyAgo(60 * 24),
            preview:
              'S256 challenge, 96-char verifier and a 10-minute code TTL, behind a feature flag.',
          })}
        />
        <NoteCard
          note={sampleNote({
            title: 'Sprint 15 planning',
            updatedAt: storyAgo(60 * 24),
            preview: 'Ship PKCE behind a flag, finish the token audit, start the rate-limit spike.',
          })}
        />
        <NoteCard
          note={sampleNote({
            title: 'Architecture ADR #4 — PKCE',
            updatedAt: storyAgo(60 * 24 * 3),
            preview: 'Adopt PKCE for every public client and retire the implicit flow.',
          })}
        />
      </HomeCards>
    </HomeSection>
  );
}

function ProjectRow({
  name,
  color,
  done,
  total,
  meta,
}: {
  name: string;
  color: string;
  done: number;
  total: number;
  meta: string;
}) {
  return (
    <HomeRow
      icon={<Icon icon={ProjectsIcon} style={{ color: `var(--swatch-${color})` }} />}
      title={name}
      meta={meta}
    >
      <Progress
        value={total ? Math.round((done / total) * 100) : 0}
        aria-label={`${name}: ${done} of ${total} tasks done`}
        style={{ width: 96 }}
      />
      <HomeRowNote style={{ width: 36 }}>
        {done}/{total}
      </HomeRowNote>
    </HomeRow>
  );
}

function Projects({ empty = false }: { empty?: boolean }) {
  const count = (done: number, total: number) => (empty ? { done: 0, total: 0 } : { done, total });
  return (
    <HomeSection title="Projects due soon" link="All projects">
      <ProjectRow name="Auth Overhaul" color="blue" {...count(3, 12)} meta="Due Jul 1" />
      <ProjectRow name="API Gateway v2" color="amber" {...count(4, 10)} meta="Due Jun 30" />
      <ProjectRow
        name="ML Platform"
        color="pink"
        {...count(6, 10)}
        meta={empty ? 'Not started' : 'On hold'}
      />
    </HomeSection>
  );
}

const SETUP = {
  calendar: (
    <SetupRow
      key="calendar"
      icon={<ProviderTile provider="google-calendar" />}
      title="Connect Google Calendar"
      description="Your meetings show up here, and move to the top just before they start."
      action={<Button size="sm">Connect</Button>}
    />
  ),
  linear: (
    <SetupRow
      key="linear"
      icon={<ProviderTile provider="linear" />}
      title="Connect Linear"
      description="Issues assigned to you show up as tasks, and stay in sync."
      action={<Button size="sm">Connect</Button>}
    />
  ),
  project: (
    <SetupRow
      key="project"
      icon={ProjectsIcon}
      title="Start a project"
      description="Group tasks and notes toward a goal, and see its progress here."
      action={<Button size="sm">Create</Button>}
    />
  ),
};

function GetStarted({ steps }: { steps: (keyof typeof SETUP)[] }) {
  return <HomeSection title="Get started">{steps.map((step) => SETUP[step])}</HomeSection>;
}

/**
 * Figma "Home" (7254:8102) without its frame: a meeting soon, so Meetings is the section. The
 * app's test bench shows it inside its own shell.
 */
export function HomeContent({ at, greeting }: { at?: Date; greeting?: string }) {
  return (
    <HomePage
      at={at}
      greeting={greeting}
      summary={
        <>
          <Strong>Sprint Planning</Strong> starts in 12 minutes. You have <Strong>4 tasks</Strong>{' '}
          due today, and{' '}
          <Text tone="overdue" style={INHERIT}>
            2 tasks are overdue
          </Text>
          .
        </>
      }
    >
      <Meetings />
    </HomePage>
  );
}

/** Figma "Home" (7254:8102): a meeting in 12 minutes is the soonest thing, so Meetings shows. */
export function HomeScreen({
  at,
  greeting,
  ...frame
}: Partial<ScreenFrameProps> & {
  /** another time of day: the backdrop's light, with the greeting to match */
  at?: Date;
  greeting?: string;
}) {
  return (
    <ScreenFrame page="Home" title="Home" {...frame}>
      <HomeContent at={at} greeting={greeting} />
    </ScreenFrame>
  );
}

/** Figma "All caught up" (7257:8792): nothing due; a meeting soon. */
export function AllCaughtUpScreen(frame: Partial<ScreenFrameProps>) {
  return (
    <ScreenFrame page="Home" title="Home" {...frame}>
      <HomePage
        summary={
          <>
            <Text tone="onTrack" style={INHERIT}>
              Nothing's due today
            </Text>
            . <Strong>Sprint Planning</Strong> starts in 12 minutes, and you closed 3 tasks today.
          </>
        }
      >
        <Meetings />
      </HomePage>
    </ScreenFrame>
  );
}

/** Figma "Free day" (7261:11556): nothing due and no meetings; recent notes as cards. */
export function FreeDayScreen(frame: Partial<ScreenFrameProps>) {
  return (
    <ScreenFrame page="Home" title="Home" {...frame}>
      <HomePage
        paused={false}
        summary={
          <>
            <Text tone="onTrack" style={INHERIT}>
              Your day is clear
            </Text>
            : nothing due and no meetings. Your next meeting is tomorrow at 9:30.
          </>
        }
      >
        <NotesCards />
      </HomePage>
    </ScreenFrame>
  );
}

/** Figma "No events" (7259:11058): today's tasks. */
export function NoEventsScreen(frame: Partial<ScreenFrameProps>) {
  return (
    <ScreenFrame page="Home" title="Home" {...frame}>
      <HomePage
        summary={
          <>
            You have <Strong>4 tasks</Strong> due today, and{' '}
            <Text tone="overdue" style={INHERIT}>
              2 tasks are overdue
            </Text>
            . There are no meetings today.
          </>
        }
      >
        <Tasks />
      </HomePage>
    </ScreenFrame>
  );
}

/** Figma "No tasks yet" (7257:9513): a meeting soon; the summary says there are no tasks. */
export function NoTasksYetScreen(frame: Partial<ScreenFrameProps>) {
  return (
    <ScreenFrame page="Home" title="Home" {...frame}>
      <HomePage
        summary={
          <>
            <Strong>Sprint Planning</Strong> starts in 12 minutes. You don't have any tasks yet; add
            one in the box above.
          </>
        }
      >
        <Meetings />
      </HomePage>
    </ScreenFrame>
  );
}

/** Figma "No tasks or events" (7262:12053): recent projects. */
export function NoTasksOrEventsScreen(frame: Partial<ScreenFrameProps>) {
  return (
    <ScreenFrame page="Home" title="Home" {...frame}>
      <HomePage
        paused={false}
        summary="Nothing on today yet. Add a task above, or connect your calendar and Linear to bring in your work."
      >
        <Projects empty />
      </HomePage>
    </ScreenFrame>
  );
}

/** Figma "First run" (7257:10066): a new workspace; "Get started" fills the section. */
export function FirstRunScreen(frame: Partial<ScreenFrameProps>) {
  return (
    <ScreenFrame page="Home" title="Home" emptySidebar {...frame}>
      <HomePage
        greeting="Welcome to SurveyMonkey"
        paused={false}
        tip={'Try "Draft Q3 roadmap tomorrow". Press Enter to add it.'}
        summary="This is your Home. As you add tasks, notes and meetings, the ones that matter most right now show up here."
      >
        <GetStarted steps={['calendar', 'linear', 'project']} />
      </HomePage>
    </ScreenFrame>
  );
}
